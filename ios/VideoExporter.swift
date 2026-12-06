import AVFoundation

/// Decodes every segment, renders each frame through `FrameRenderer`, and encodes H.264/AAC MP4.
final class VideoExporter {
  private static let outputPixelFormat = kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
  private static let progressStep = 0.01

  private let plan: ProcessPlan
  private let outputURL: URL
  private let onProgress: (Double) -> Void
  private let lock = NSLock()
  private var cancelled = false
  private var lastReportedProgress = -1.0

  init(plan: ProcessPlan, outputURL: URL, onProgress: @escaping (Double) -> Void) {
    self.plan = plan
    self.outputURL = outputURL
    self.onProgress = onProgress
  }

  func cancel() {
    lock.withLock { cancelled = true }
  }

  private var isCancelled: Bool {
    lock.withLock { cancelled }
  }

  func run() async throws {
    let writer = try makeWriter()
    let videoInput = makeVideoInput()
    let adaptor = AVAssetWriterInputPixelBufferAdaptor(
      assetWriterInput: videoInput,
      sourcePixelBufferAttributes: [
        kCVPixelBufferPixelFormatTypeKey as String: Self.outputPixelFormat,
        kCVPixelBufferWidthKey as String: plan.width,
        kCVPixelBufferHeightKey as String: plan.height,
        kCVPixelBufferIOSurfacePropertiesKey as String: [:] as [String: Any],
      ]
    )
    writer.add(videoInput)
    let audioInput = plan.hasAudio ? makeAudioInput() : nil
    audioInput.map(writer.add)

    guard writer.startWriting() else {
      throw VideoProcessingError.processing("Cannot start writing", writer.error)
    }
    writer.startSession(atSourceTime: .zero)

    let videoSource = VideoFrameSource(
      plan: plan,
      renderer: FrameRenderer(width: plan.width, height: plan.height, colorMatrix: plan.colorMatrix, shaders: plan.shaders),
      makeBuffer: { try Self.makeBuffer(from: adaptor) },
      isCancelled: { [weak self] in self?.isCancelled ?? true }
    )
    let audioSource = try audioInput.map { _ in
      try AudioSampleSource(plan: plan, isCancelled: { [weak self] in self?.isCancelled ?? true })
    }
    let totalSeconds = max(plan.totalDuration.seconds, 0.001)

    do {
      try await withThrowingTaskGroup(of: Void.self) { group in
        group.addTask {
          try await Self.drive(videoInput, label: "video") {
            guard let frame = try videoSource.next() else { return false }
            guard adaptor.append(frame.buffer, withPresentationTime: frame.time) else {
              throw VideoProcessingError.processing("Cannot encode video", writer.error)
            }
            self.report(frame.time.seconds / totalSeconds)
            return true
          }
        }
        if let audioInput, let audioSource {
          group.addTask {
            try await Self.drive(audioInput, label: "audio") {
              guard let sample = try audioSource.next() else { return false }
              guard audioInput.append(sample) else {
                throw VideoProcessingError.processing("Cannot encode audio", writer.error)
              }
              return true
            }
          }
        }
        try await group.waitForAll()
      }
    } catch {
      writer.cancelWriting()
      try? FileManager.default.removeItem(at: outputURL)
      throw isCancelled ? VideoProcessingError.cancelled : error
    }

    await writer.finishWriting()
    guard writer.status == .completed else {
      try? FileManager.default.removeItem(at: outputURL)
      throw VideoProcessingError.processing("Cannot finish writing", writer.error)
    }
    onProgress(1)
  }

  /// Feeds an input whenever it can take more data; `appendNext` returns false when its source is done.
  private static func drive(_ input: AVAssetWriterInput, label: String, appendNext: @escaping () throws -> Bool) async throws {
    let queue = DispatchQueue(label: "rnvp.export.\(label)")
    // AVAssetWriterInput is not Sendable, but this queue is the one AVFoundation documents for feeding it.
    nonisolated(unsafe) let input = input
    try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
      var isFinished = false
      input.requestMediaDataWhenReady(on: queue) {
        guard !isFinished else { return }
        do {
          while input.isReadyForMoreMediaData {
            if try !appendNext() {
              isFinished = true
              input.markAsFinished()
              continuation.resume()
              return
            }
          }
        } catch {
          isFinished = true
          input.markAsFinished()
          continuation.resume(throwing: error)
        }
      }
    }
  }

  private func report(_ progress: Double) {
    let clamped = min(max(progress, 0), 1)
    let shouldReport = lock.withLock {
      guard clamped - lastReportedProgress >= Self.progressStep else { return false }
      lastReportedProgress = clamped
      return true
    }
    if shouldReport {
      onProgress(clamped)
    }
  }

  private func makeWriter() throws -> AVAssetWriter {
    try? FileManager.default.removeItem(at: outputURL)
    do {
      let writer = try AVAssetWriter(outputURL: outputURL, fileType: .mp4)
      writer.shouldOptimizeForNetworkUse = true
      return writer
    } catch {
      throw VideoProcessingError.processing("Cannot create the output file", error)
    }
  }

  private func makeVideoInput() -> AVAssetWriterInput {
    let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
      AVVideoCodecKey: AVVideoCodecType.h264,
      AVVideoWidthKey: plan.width,
      AVVideoHeightKey: plan.height,
      AVVideoColorPropertiesKey: [
        AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
        AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
        AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2,
      ],
      AVVideoCompressionPropertiesKey: [
        AVVideoAverageBitRateKey: plan.bitrate,
        AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
        AVVideoExpectedSourceFrameRateKey: plan.frameRate,
      ],
    ])
    input.expectsMediaDataInRealTime = false
    return input
  }

  private func makeAudioInput() -> AVAssetWriterInput {
    let input = AVAssetWriterInput(mediaType: .audio, outputSettings: [
      AVFormatIDKey: kAudioFormatMPEG4AAC,
      AVSampleRateKey: AudioSampleSource.sampleRate,
      AVNumberOfChannelsKey: AudioSampleSource.channelCount,
      AVEncoderBitRateKey: 128_000,
    ])
    input.expectsMediaDataInRealTime = false
    return input
  }

  private static func makeBuffer(from adaptor: AVAssetWriterInputPixelBufferAdaptor) throws -> CVPixelBuffer {
    var buffer: CVPixelBuffer?
    if let pool = adaptor.pixelBufferPool {
      CVPixelBufferPoolCreatePixelBuffer(kCFAllocatorDefault, pool, &buffer)
    }
    guard let buffer else {
      throw VideoProcessingError.processing("Out of memory for video frames")
    }
    return buffer
  }
}
