import Foundation

struct CropRect: Equatable {
  let x: Int
  let y: Int
  let width: Int
  let height: Int
}

/// Output size, default bitrate and range rules. Kept free of AVFoundation types so plain unit tests
/// can check them, and the Kotlin copy, against the shared cases in test/plan-cases.json.
enum PlanMath {
  /// About 2.8 Mbps for 720p30 and 6.2 Mbps for 1080p30: good H.264 quality, well below what phone cameras record.
  private static let maximumDefaultBitsPerPixel = 0.1
  private static let minimumDefaultBitrate = 100_000
  private static let fallbackFrameRate = 30.0

  /// Fits the frame inside the requested box without upscaling, rounded down to even sizes for the encoder.
  static func outputSize(frameWidth: Int, frameHeight: Int, maxWidth: Int?, maxHeight: Int?) -> (Int, Int) {
    let widthScale = maxWidth.map { Double($0) / Double(frameWidth) } ?? 1
    let heightScale = maxHeight.map { Double($0) / Double(frameHeight) } ?? 1
    let scale = min(1, widthScale, heightScale)
    return (even(Double(frameWidth) * scale), even(Double(frameHeight) * scale))
  }

  /// The source's bitrate scaled to the output size, so already-efficient files are not inflated,
  /// capped so high-bitrate camera footage actually shrinks.
  static func defaultBitrate(
    sourceBitrate: Double,
    sourceWidth: Int,
    sourceHeight: Int,
    sourceFrameRate: Double,
    outputWidth: Int,
    outputHeight: Int
  ) -> Int {
    let outputPixels = Double(outputWidth) * Double(outputHeight)
    let frameRate = sourceFrameRate > 0 ? sourceFrameRate : fallbackFrameRate
    let cap = outputPixels * frameRate * maximumDefaultBitsPerPixel
    guard sourceBitrate > 0 else {
      return max(minimumDefaultBitrate, Int(cap.rounded()))
    }
    let pixelRatio = outputPixels / (Double(sourceWidth) * Double(sourceHeight))
    let scaled = sourceBitrate * min(1, pixelRatio)
    return max(minimumDefaultBitrate, Int(min(scaled, cap).rounded()))
  }

  /// The segment's range in seconds, with the end clamped to the video's duration.
  static func timeRange(label: String, start: Double?, end: Double?, duration: Double) throws -> (Double, Double) {
    let rangeStart = start ?? 0
    let rangeEnd = min(duration, end ?? duration)
    if rangeStart >= rangeEnd {
      throw VideoProcessingError.invalidOptions("\(label).startTime is past the end of the video (\(duration)s)")
    }
    return (rangeStart, rangeEnd)
  }

  static func checkCrop(label: String, crop: CropRect, frameWidth: Int, frameHeight: Int) throws {
    let isInside = crop.x + crop.width <= frameWidth && crop.y + crop.height <= frameHeight
    if !isInside {
      throw VideoProcessingError.invalidOptions("\(label).crop exceeds the \(frameWidth)x\(frameHeight) frame")
    }
  }

  private static func even(_ value: Double) -> Int {
    max(2, Int(value) / 2 * 2)
  }
}
