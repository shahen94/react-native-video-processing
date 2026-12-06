import AVFoundation

struct RenderedFrame {
  let buffer: CVPixelBuffer
  /// Output timeline position.
  let time: CMTime
}

/// Pulls rendered frames for every segment in order, placing each segment after the previous one.
final class VideoFrameSource {
  private static let decodedPixelFormat = kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange

  private let segments: [PlannedSegment]
  private let renderer: FrameRenderer
  private let makeBuffer: () throws -> CVPixelBuffer
  private let isCancelled: () -> Bool
  private var segmentIndex = 0
  private var segmentOffset = CMTime.zero
  private var iterator: SegmentFrameIterator?

  init(
    plan: ProcessPlan,
    renderer: FrameRenderer,
    makeBuffer: @escaping () throws -> CVPixelBuffer,
    isCancelled: @escaping () -> Bool
  ) {
    segments = plan.segments
    self.renderer = renderer
    self.makeBuffer = makeBuffer
    self.isCancelled = isCancelled
  }

  func next() throws -> RenderedFrame? {
    while segmentIndex < segments.count {
      if isCancelled() {
        throw VideoProcessingError.cancelled
      }
      let segment = segments[segmentIndex]
      if iterator == nil {
        iterator = segment.request.reverse
          ? ReversedFrameIterator(segment: segment, render: render(segment))
          : ForwardFrameIterator(segment: segment, render: render(segment))
      }
      if let frame = try iterator?.next() {
        return RenderedFrame(buffer: frame.buffer, time: segmentOffset + frame.time)
      }
      iterator = nil
      segmentOffset = segmentOffset + segment.timeRange.duration
      segmentIndex += 1
    }
    return nil
  }

  /// The closure takes the frame's time relative to the start of the segment's output.
  private func render(_ segment: PlannedSegment) -> (CVPixelBuffer, CMTime) throws -> CVPixelBuffer {
    { [renderer, makeBuffer, segmentOffset] decoded, time in
      let output = try makeBuffer()
      try renderer.render(decoded, segment: segment, time: segmentOffset + time, into: output)
      return output
    }
  }

  fileprivate static func makeReader(_ segment: PlannedSegment, range: CMTimeRange) throws -> (AVAssetReader, AVAssetReaderTrackOutput) {
    do {
      let reader = try AVAssetReader(asset: segment.metadata.asset)
      let output = AVAssetReaderTrackOutput(
        track: segment.metadata.videoTrack,
        outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: decodedPixelFormat]
      )
      output.alwaysCopiesSampleData = false
      reader.add(output)
      reader.timeRange = range
      guard reader.startReading() else {
        throw VideoProcessingError.processing("Cannot decode \(segment.metadata.url.lastPathComponent)", reader.error)
      }
      return (reader, output)
    } catch let error as VideoProcessingError {
      throw error
    } catch {
      throw VideoProcessingError.processing("Cannot decode \(segment.metadata.url.lastPathComponent)", error)
    }
  }
}

private protocol SegmentFrameIterator {
  /// Frames with times relative to the start of the segment's output.
  func next() throws -> RenderedFrame?
}

private final class ForwardFrameIterator: SegmentFrameIterator {
  private let segment: PlannedSegment
  private let render: (CVPixelBuffer, CMTime) throws -> CVPixelBuffer
  private var reader: AVAssetReader?
  private var output: AVAssetReaderTrackOutput?

  init(segment: PlannedSegment, render: @escaping (CVPixelBuffer, CMTime) throws -> CVPixelBuffer) {
    self.segment = segment
    self.render = render
  }

  func next() throws -> RenderedFrame? {
    if reader == nil {
      (reader, output) = try VideoFrameSource.makeReader(segment, range: segment.timeRange)
    }
    while let sample = output?.copyNextSampleBuffer() {
      let time = CMSampleBufferGetPresentationTimeStamp(sample)
      guard segment.timeRange.containsTime(time), let decoded = CMSampleBufferGetImageBuffer(sample) else {
        continue
      }
      let outputTime = time - segment.timeRange.start
      return RenderedFrame(buffer: try render(decoded, outputTime), time: outputTime)
    }
    if reader?.status == .failed {
      throw VideoProcessingError.processing("Decoding failed", reader?.error)
    }
    return nil
  }
}

/// Decodes short windows from the end towards the start and hands their frames out backwards,
/// so memory stays bounded by one window of output-sized frames.
private final class ReversedFrameIterator: SegmentFrameIterator {
  private static let windowDuration = CMTime(value: 1, timescale: 2)

  private let segment: PlannedSegment
  private let render: (CVPixelBuffer, CMTime) throws -> CVPixelBuffer
  private var windowEnd: CMTime
  private var pending: [(buffer: CVPixelBuffer, sourceTime: CMTime)] = []
  private var lastSourceTime: CMTime?

  init(segment: PlannedSegment, render: @escaping (CVPixelBuffer, CMTime) throws -> CVPixelBuffer) {
    self.segment = segment
    self.render = render
    windowEnd = segment.timeRange.end
  }

  func next() throws -> RenderedFrame? {
    while pending.isEmpty {
      guard windowEnd > segment.timeRange.start else {
        return nil
      }
      try loadPreviousWindow()
    }
    let frame = pending.removeLast()
    let latest = lastSourceTime ?? frame.sourceTime
    return RenderedFrame(buffer: frame.buffer, time: latest - frame.sourceTime)
  }

  private func loadPreviousWindow() throws {
    let windowStart = max(segment.timeRange.start, windowEnd - Self.windowDuration)
    let window = CMTimeRange(start: windowStart, end: windowEnd)
    let (reader, output) = try VideoFrameSource.makeReader(segment, range: window)
    defer { reader.cancelReading() }

    while let sample = output.copyNextSampleBuffer() {
      let time = CMSampleBufferGetPresentationTimeStamp(sample)
      guard window.containsTime(time), let decoded = CMSampleBufferGetImageBuffer(sample) else {
        continue
      }
      // Frames render before the last one is known, so the output time is approximate here.
      pending.append((try render(decoded, segment.timeRange.end - time), time))
    }
    if reader.status == .failed {
      throw VideoProcessingError.processing("Decoding failed", reader.error)
    }
    pending.sort { $0.sourceTime < $1.sourceTime }
    if lastSourceTime == nil {
      lastSourceTime = pending.last?.sourceTime
    }
    windowEnd = windowStart
  }
}
