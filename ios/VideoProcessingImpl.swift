import Foundation

/// Swift side of the Turbo Module. `VideoProcessing.mm` forwards every spec method here.
@objc(VideoProcessingImpl)
public final class VideoProcessingImpl: NSObject {
  public typealias Resolve = (Any?) -> Void
  public typealias Reject = (String?, String?, Error?) -> Void

  @objc public var onProgress: ((String, Double) -> Void)?

  private let sourceResolver = SourceResolver.shared
  private let lock = NSLock()
  private var jobs: [String: Task<Void, Never>] = [:]

  @objc public func getVideoInfo(_ source: String, resolve: @escaping Resolve, reject: @escaping Reject) {
    settle(resolve, reject) { [sourceResolver] in
      let metadata = try await MediaProbe.read(try await sourceResolver.resolve(source))
      return [
        "uri": source,
        "duration": metadata.duration.seconds,
        "width": metadata.width,
        "height": metadata.height,
        "rotation": metadata.rotation,
        "frameRate": metadata.frameRate,
        "bitrate": metadata.totalBitrate,
        "fileSize": metadata.fileSize,
        "hasAudio": metadata.hasAudio,
        "videoCodec": metadata.videoCodec,
      ]
    }
  }

  @objc public func getThumbnails(
    _ source: String,
    times: [NSNumber],
    options: NSDictionary,
    resolve: @escaping Resolve,
    reject: @escaping Reject
  ) {
    settle(resolve, reject) { [sourceResolver] in
      let metadata = try await MediaProbe.read(try await sourceResolver.resolve(source))
      var thumbnailOptions = try ThumbnailOptions(options)
      thumbnailOptions.effects = try await thumbnailOptions.effects.withLutsLoaded(using: sourceResolver)
      return try await ThumbnailGenerator.generate(
        metadata,
        times: times.map(\.doubleValue),
        options: thumbnailOptions
      )
    }
  }

  @objc public func process(
    _ jobId: String,
    segments: [NSDictionary],
    output: NSDictionary,
    resolve: @escaping Resolve,
    reject: @escaping Reject
  ) {
    let task = Task { [weak self, sourceResolver] in
      do {
        let requests = try segments.enumerated().map { try SegmentRequest($1, index: $0) }
        var probed: [(SegmentRequest, VideoMetadata)] = []
        for request in requests {
          probed.append((request, try await MediaProbe.read(try await sourceResolver.resolve(request.source))))
        }
        try Task.checkCancellation()

        var outputRequest = try OutputRequest(output)
        outputRequest.effects = try await outputRequest.effects.withLutsLoaded(using: sourceResolver)
        let plan = try ProcessPlanner.plan(probed, output: outputRequest)
        let outputURL = try cacheDirectory("rnvp").appendingPathComponent("\(UUID().uuidString).mp4")
        let exporter = VideoExporter(plan: plan, outputURL: outputURL) { progress in
          self?.onProgress?(jobId, progress)
        }
        try await withTaskCancellationHandler {
          try await exporter.run()
        } onCancel: {
          exporter.cancel()
        }
        resolve(["uri": outputURL.absoluteString])
      } catch {
        Self.reject(reject, with: error)
      }
    }
    lock.withLock { jobs[jobId] = task }
    Task { [weak self] in
      await task.value
      self?.removeJob(jobId)
    }
  }

  @objc public func cancel(_ jobId: String) {
    lock.withLock { jobs[jobId] }?.cancel()
  }

  @objc public func invalidate() {
    lock.withLock { Array(jobs.values) }.forEach { $0.cancel() }
  }

  private func removeJob(_ jobId: String) {
    _ = lock.withLock { jobs.removeValue(forKey: jobId) }
  }

  private func settle(_ resolve: @escaping Resolve, _ reject: @escaping Reject, _ work: @escaping () async throws -> Any) {
    Task {
      do {
        resolve(try await work())
      } catch {
        Self.reject(reject, with: error)
      }
    }
  }

  private static func reject(_ reject: Reject, with error: Error) {
    switch error {
    case let error as VideoProcessingError:
      reject(error.code, error.message, error.underlying)
    case is CancellationError:
      reject(VideoProcessingError.cancelledCode, VideoProcessingError.cancelled.message, nil)
    default:
      reject(VideoProcessingError.processingCode, error.localizedDescription, error)
    }
  }
}
