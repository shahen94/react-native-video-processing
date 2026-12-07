import AVFoundation
import UIKit

/// Plays one clip through `PreviewCompositor`. Times given to and reported by this class count from
/// the start of the trimmed clip; the player itself runs on the source's timeline.
@objc(VideoPreviewPlayer)
public final class VideoPreviewPlayer: UIView {
  private static let progressInterval = CMTime(value: 1, timescale: 10)

  @objc public var onLoad: ((Double, Int, Int) -> Void)?
  @objc public var onProgress: ((Double, Double) -> Void)?
  @objc public var onEnd: (() -> Void)?
  @objc public var onError: ((String, String) -> Void)?

  @objc public var isPaused = false {
    didSet { updatePlayback() }
  }
  @objc public var isMuted = false {
    didSet { player.isMuted = isMuted }
  }
  @objc public var isLooping = false

  private let player = AVPlayer()
  private let sourceResolver = SourceResolver.shared
  private var loaded: Loaded?
  private var luts: [String: FrameEffect] = [:]
  private var loadTask: Task<Void, Never>?
  private var requestedSource: String?
  private var progressObserver: Any?
  private var endObserver: NSObjectProtocol?
  private var statusObserver: NSKeyValueObservation?
  private var hasEnded = false
  private var isSeeking = false
  private var pendingSeek: CMTime?

  private struct Loaded {
    let source: String
    let item: AVPlayerItem
    var segment: PlannedSegment
    var frames: PreviewFrames
  }

  override public class var layerClass: AnyClass { AVPlayerLayer.self }

  override public init(frame: CGRect) {
    super.init(frame: frame)
    backgroundColor = .black
    let playerLayer = layer as? AVPlayerLayer
    playerLayer?.player = player
    playerLayer?.videoGravity = .resizeAspect
    progressObserver = player.addPeriodicTimeObserver(forInterval: Self.progressInterval, queue: .main) { [weak self] time in
      self?.reportProgress(at: time)
    }
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  deinit {
    loadTask?.cancel()
    player.pause()
    progressObserver.map(player.removeTimeObserver)
    endObserver.map(NotificationCenter.default.removeObserver)
  }

  @objc public func show(clip: NSDictionary, output: NSDictionary) {
    let previous = loadTask
    let source = clip["source"] as? String
    // Changing a filter while the same clip is still downloading mustn't start the download again.
    if source != requestedSource {
      previous?.cancel()
    }
    requestedSource = source
    loadTask = Task { @MainActor [weak self] in
      // Waiting keeps calls in order, and lets one of them store a LUT for the next.
      await previous?.value
      do {
        try await self?.load(clip: clip, output: output)
      } catch {
        if !Task.isCancelled {
          self?.report(error)
        }
      }
    }
  }

  @objc public func seek(to seconds: Double) {
    guard let segment = loaded?.segment else {
      return
    }
    hasEnded = false
    let time = segment.timeRange.start + CMTime(seconds: max(0, seconds), preferredTimescale: 600)
    move(to: min(time, segment.timeRange.lastFrameTime(segment.metadata.frameRate)))
    updatePlayback()
  }

  @MainActor
  private func load(clip: NSDictionary, output: NSDictionary) async throws {
    let request = try SegmentRequest(clip, index: 0)
    let outputRequest = try await loadLuts(OutputRequest(output))
    let metadata: VideoMetadata
    if let loaded, loaded.source == request.source {
      metadata = loaded.segment.metadata
    } else {
      metadata = try await MediaProbe.read(try await sourceResolver.resolve(request.source))
    }
    try Task.checkCancellation()
    let plan = try ProcessPlanner.plan([(request, metadata)], output: outputRequest)
    show(plan, source: request.source)
  }

  private func show(_ plan: ProcessPlan, source: String) {
    let segment = plan.segments[0]
    if let loaded, loaded.source == source, loaded.segment.hasSameFraming(as: segment) {
      loaded.frames.setEffects(plan.effects)
      redrawIfPaused()
      return
    }

    let frames = PreviewFrames(width: plan.width, height: plan.height, effects: plan.effects)
    let item: AVPlayerItem
    if let loaded, loaded.source == source {
      item = loaded.item
    } else {
      item = AVPlayerItem(asset: segment.metadata.asset)
    }
    item.videoComposition = Self.composition(plan, segment, frames)
    item.forwardPlaybackEndTime = segment.timeRange.end
    let position = item === loaded?.item ? player.currentTime() : .invalid
    loaded = Loaded(source: source, item: item, segment: segment, frames: frames)
    if player.currentItem !== item {
      observe(item)
      player.replaceCurrentItem(with: item)
    }
    onLoad?(segment.timeRange.duration.seconds, plan.width, plan.height)
    if !(position.isValid && segment.timeRange.containsTime(position)) {
      hasEnded = false
      move(to: segment.timeRange.start)
    }
    updatePlayback()
  }

  private static func composition(_ plan: ProcessPlan, _ segment: PlannedSegment, _ frames: PreviewFrames) -> AVVideoComposition {
    let composition = AVMutableVideoComposition()
    composition.customVideoCompositorClass = PreviewCompositor.self
    composition.instructions = [PreviewInstruction(segment: segment, frames: frames)]
    composition.renderSize = CGSize(width: plan.width, height: plan.height)
    composition.frameDuration = CMTime(seconds: 1 / Double(plan.frameRate), preferredTimescale: 60_000)
    composition.sourceTrackIDForFrameTiming = segment.metadata.videoTrack.trackID
    composition.colorPrimaries = AVVideoColorPrimaries_ITU_R_709_2
    composition.colorTransferFunction = AVVideoTransferFunction_ITU_R_709_2
    composition.colorYCbCrMatrix = AVVideoYCbCrMatrix_ITU_R_709_2
    return composition
  }

  /// Parsing a .cube file takes long enough to hold up a slider that changes another filter.
  @MainActor
  private func loadLuts(_ output: OutputRequest) async throws -> OutputRequest {
    var result = output
    for (index, effect) in output.effects.enumerated() {
      guard case .lut(let source, _) = effect else {
        continue
      }
      let lut: FrameEffect
      if let cached = luts[source] {
        lut = cached
      } else {
        lut = try await [effect].withLutsLoaded(using: sourceResolver)[0]
        luts[source] = lut
      }
      result.effects[index] = lut
    }
    return result
  }

  private func observe(_ item: AVPlayerItem) {
    endObserver.map(NotificationCenter.default.removeObserver)
    endObserver = NotificationCenter.default.addObserver(
      forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main
    ) { [weak self] _ in
      self?.didReachEnd()
    }
    statusObserver = item.observe(\.status) { [weak self] item, _ in
      guard item.status == .failed else {
        return
      }
      let error = VideoProcessingError.processing(
        "Playback failed: \(item.error?.localizedDescription ?? "unknown error")", item.error
      )
      DispatchQueue.main.async { self?.report(error) }
    }
  }

  private func didReachEnd() {
    guard let segment = loaded?.segment else {
      return
    }
    if isLooping {
      move(to: segment.timeRange.start)
      updatePlayback()
      return
    }
    hasEnded = true
    onEnd?()
  }

  private func updatePlayback() {
    guard let segment = loaded?.segment else {
      return
    }
    if isPaused {
      player.pause()
      return
    }
    if hasEnded {
      hasEnded = false
      move(to: segment.timeRange.start)
    }
    player.play()
  }

  /// A new seek cancels the one in progress, so a drag would never show a frame. Only the latest waits.
  private func move(to time: CMTime) {
    if isSeeking {
      pendingSeek = time
      return
    }
    isSeeking = true
    player.seek(to: time, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
      DispatchQueue.main.async { self?.didSeek(to: time) }
    }
  }

  private func didSeek(to time: CMTime) {
    isSeeking = false
    if let next = pendingSeek {
      pendingSeek = nil
      move(to: next)
      return
    }
    reportProgress(at: time)
  }

  /// A paused player keeps its last frame until it's given a composition again.
  private func redrawIfPaused() {
    guard player.rate == 0, let item = loaded?.item else {
      return
    }
    item.videoComposition = item.videoComposition?.mutableCopy() as? AVVideoComposition
  }

  private func reportProgress(at time: CMTime) {
    guard let segment = loaded?.segment, !isSeeking else {
      return
    }
    let duration = segment.timeRange.duration.seconds
    onProgress?(min(max(0, (time - segment.timeRange.start).seconds), duration), duration)
  }

  private func report(_ error: Error) {
    let known = error as? VideoProcessingError ?? .processing(error.localizedDescription, error)
    onError?(known.code, known.message)
  }
}

private extension PlannedSegment {
  func hasSameFraming(as other: PlannedSegment) -> Bool {
    timeRange == other.timeRange && request.crop == other.request.crop
  }
}

private extension CMTimeRange {
  /// Seeking to the exact end shows no frame.
  func lastFrameTime(_ frameRate: Float) -> CMTime {
    let frame = CMTime(seconds: 1 / Double(frameRate > 0 ? frameRate : 30), preferredTimescale: 60_000)
    return max(start, end - frame)
  }
}
