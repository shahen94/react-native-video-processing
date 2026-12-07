import AVFoundation

/// Draws the player's frames with the same renderer as the export.
final class PreviewCompositor: NSObject, AVVideoCompositing {
  private static let bufferAttributes: [String: Any] = [
    kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
    kCVPixelBufferMetalCompatibilityKey as String: true,
  ]

  let sourcePixelBufferAttributes: [String: Any]? = PreviewCompositor.bufferAttributes
  let requiredPixelBufferAttributesForRenderContext: [String: Any] = PreviewCompositor.bufferAttributes

  func renderContextChanged(_ newRenderContext: AVVideoCompositionRenderContext) {}

  func startRequest(_ request: AVAsynchronousVideoCompositionRequest) {
    guard let instruction = request.videoCompositionInstruction as? PreviewInstruction else {
      request.finish(with: VideoProcessingError.processing("The preview has no instruction for this frame"))
      return
    }
    instruction.frames.render(request, segment: instruction.segment)
  }
}

final class PreviewInstruction: NSObject, AVVideoCompositionInstructionProtocol {
  let timeRange: CMTimeRange
  let enablePostProcessing = false
  let containsTweening = true
  let requiredSourceTrackIDs: [NSValue]?
  let passthroughTrackID = kCMPersistentTrackID_Invalid

  let segment: PlannedSegment
  let frames: PreviewFrames

  init(segment: PlannedSegment, frames: PreviewFrames) {
    self.segment = segment
    self.frames = frames
    timeRange = CMTimeRange(start: .zero, duration: segment.metadata.duration)
    requiredSourceTrackIDs = [NSNumber(value: segment.metadata.videoTrack.trackID)]
  }
}

/// Renders on its own queue with whatever effects are current, so they can change during playback.
final class PreviewFrames {
  private let queue = DispatchQueue(label: "rnvp.preview", qos: .userInteractive)
  private let renderer: FrameRenderer

  init(width: Int, height: Int, effects: [FrameEffect]) {
    renderer = FrameRenderer(width: width, height: height, effects: effects)
  }

  func setEffects(_ effects: [FrameEffect]) {
    queue.async { [renderer] in renderer.effects = effects }
  }

  func render(_ request: AVAsynchronousVideoCompositionRequest, segment: PlannedSegment) {
    queue.async { [renderer] in
      autoreleasepool {
        guard
          let source = request.sourceFrame(byTrackID: segment.metadata.videoTrack.trackID),
          let destination = request.renderContext.newPixelBuffer()
        else {
          request.finish(with: VideoProcessingError.processing("No frame at \(request.compositionTime.seconds)s"))
          return
        }
        do {
          let time = max(.zero, request.compositionTime - segment.timeRange.start)
          try renderer.render(source, segment: segment, time: time, into: destination)
          request.finish(withComposedVideoFrame: destination)
        } catch {
          request.finish(with: error)
        }
      }
    }
  }
}
