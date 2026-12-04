import AVFoundation

struct CropRect {
  let x: Int
  let y: Int
  let width: Int
  let height: Int
}

struct SegmentRequest {
  let source: String
  let startTime: Double?
  let endTime: Double?
  let crop: CropRect?
  let reverse: Bool

  init(_ dictionary: NSDictionary, index: Int) throws {
    guard let source = dictionary["source"] as? String else {
      throw VideoProcessingError.invalidOptions("segments[\(index)].source is missing")
    }
    self.source = source
    startTime = (dictionary["startTime"] as? NSNumber)?.doubleValue
    endTime = (dictionary["endTime"] as? NSNumber)?.doubleValue
    reverse = (dictionary["reverse"] as? NSNumber)?.boolValue ?? false
    crop = (dictionary["crop"] as? NSDictionary).map { crop in
      CropRect(
        x: Int(((crop["x"] as? NSNumber)?.doubleValue ?? 0).rounded()),
        y: Int(((crop["y"] as? NSNumber)?.doubleValue ?? 0).rounded()),
        width: Int(((crop["width"] as? NSNumber)?.doubleValue ?? 0).rounded()),
        height: Int(((crop["height"] as? NSNumber)?.doubleValue ?? 0).rounded())
      )
    }
  }
}

struct OutputRequest {
  let width: Int?
  let height: Int?
  let bitrate: Int?
  let removeAudio: Bool

  init(_ dictionary: NSDictionary) {
    width = (dictionary["width"] as? NSNumber)?.intValue
    height = (dictionary["height"] as? NSNumber)?.intValue
    bitrate = (dictionary["bitrate"] as? NSNumber)?.intValue
    removeAudio = (dictionary["removeAudio"] as? NSNumber)?.boolValue ?? false
  }
}

/// A segment once its source has been probed and its options checked against it.
struct PlannedSegment {
  let request: SegmentRequest
  let metadata: VideoMetadata
  let timeRange: CMTimeRange

  var frameWidth: Int { request.crop?.width ?? metadata.width }
  var frameHeight: Int { request.crop?.height ?? metadata.height }
}

struct ProcessPlan {
  let segments: [PlannedSegment]
  let width: Int
  let height: Int
  let bitrate: Int
  let frameRate: Float
  let hasAudio: Bool

  var totalDuration: CMTime {
    segments.reduce(.zero) { $0 + $1.timeRange.duration }
  }
}

enum ProcessPlanner {
  /// About 2.8 Mbps for 720p30 and 6.2 Mbps for 1080p30: good H.264 quality, well below what phone cameras record.
  private static let maximumDefaultBitsPerPixel = 0.1
  private static let minimumDefaultBitrate = 100_000

  static func plan(_ segments: [(SegmentRequest, VideoMetadata)], output: OutputRequest) throws -> ProcessPlan {
    let planned = try segments.enumerated().map { index, pair in
      try planSegment(index: index, request: pair.0, metadata: pair.1)
    }
    guard let first = planned.first else {
      throw VideoProcessingError.invalidOptions("at least one segment is required")
    }
    let (width, height) = outputSize(
      frameWidth: first.frameWidth, frameHeight: first.frameHeight,
      maxWidth: output.width, maxHeight: output.height
    )
    let hasForwardAudio = planned.contains { $0.metadata.hasAudio && !$0.request.reverse }

    return ProcessPlan(
      segments: planned,
      width: width,
      height: height,
      bitrate: output.bitrate ?? defaultBitrate(first.metadata, width: width, height: height),
      frameRate: first.metadata.frameRate > 0 ? first.metadata.frameRate : 30,
      hasAudio: hasForwardAudio && !output.removeAudio
    )
  }

  /// Fits the frame inside the requested box without upscaling, rounded down to even sizes for the encoder.
  static func outputSize(frameWidth: Int, frameHeight: Int, maxWidth: Int?, maxHeight: Int?) -> (Int, Int) {
    let widthScale = maxWidth.map { Double($0) / Double(frameWidth) } ?? 1
    let heightScale = maxHeight.map { Double($0) / Double(frameHeight) } ?? 1
    let scale = min(1, widthScale, heightScale)
    return (even(Double(frameWidth) * scale), even(Double(frameHeight) * scale))
  }

  private static func planSegment(index: Int, request: SegmentRequest, metadata: VideoMetadata) throws -> PlannedSegment {
    let label = "segments[\(index)]"
    let duration = metadata.duration.seconds
    let start = request.startTime ?? 0
    let end = min(duration, request.endTime ?? duration)
    if start >= end {
      throw VideoProcessingError.invalidOptions("\(label).startTime is past the end of the video (\(duration)s)")
    }
    if let crop = request.crop {
      let isInside = crop.x + crop.width <= metadata.width && crop.y + crop.height <= metadata.height
      if !isInside {
        throw VideoProcessingError.invalidOptions("\(label).crop exceeds the \(metadata.width)x\(metadata.height) frame")
      }
    }
    let timescale = metadata.duration.timescale > 0 ? metadata.duration.timescale : 600
    let range = CMTimeRange(
      start: CMTime(seconds: start, preferredTimescale: timescale),
      end: CMTime(seconds: end, preferredTimescale: timescale)
    )
    return PlannedSegment(request: request, metadata: metadata, timeRange: range)
  }

  /// The source's bitrate scaled to the output size, so already-efficient files are not inflated,
  /// capped so high-bitrate camera footage actually shrinks.
  private static func defaultBitrate(_ source: VideoMetadata, width: Int, height: Int) -> Int {
    let outputPixels = Double(width * height)
    let frameRate = Double(source.frameRate > 0 ? source.frameRate : 30)
    let cap = outputPixels * frameRate * maximumDefaultBitsPerPixel
    guard source.videoBitrate > 0 else {
      return max(minimumDefaultBitrate, Int(cap))
    }
    let pixelRatio = outputPixels / Double(source.width * source.height)
    let scaled = Double(source.videoBitrate) * min(1, pixelRatio)
    return max(minimumDefaultBitrate, Int(min(scaled, cap)))
  }

  private static func even(_ value: Double) -> Int {
    max(2, Int(value) / 2 * 2)
  }
}
