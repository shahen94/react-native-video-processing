import AVFoundation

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
  let colorMatrix: ColorMatrix?
  let shaders: [ShaderEffect]

  init(_ dictionary: NSDictionary) throws {
    width = (dictionary["width"] as? NSNumber)?.intValue
    height = (dictionary["height"] as? NSNumber)?.intValue
    bitrate = (dictionary["bitrate"] as? NSNumber)?.intValue
    removeAudio = (dictionary["removeAudio"] as? NSNumber)?.boolValue ?? false
    colorMatrix = ColorMatrix(dictionary["colorMatrix"])
    shaders = try ShaderEffect.list(dictionary["shaders"])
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
  let colorMatrix: ColorMatrix?
  let shaders: [ShaderEffect]

  var totalDuration: CMTime {
    segments.reduce(.zero) { $0 + $1.timeRange.duration }
  }
}

enum ProcessPlanner {
  static func plan(_ segments: [(SegmentRequest, VideoMetadata)], output: OutputRequest) throws -> ProcessPlan {
    let planned = try segments.enumerated().map { index, pair in
      try planSegment(index: index, request: pair.0, metadata: pair.1)
    }
    guard let first = planned.first else {
      throw VideoProcessingError.invalidOptions("at least one segment is required")
    }
    let (width, height) = PlanMath.outputSize(
      frameWidth: first.frameWidth, frameHeight: first.frameHeight,
      maxWidth: output.width, maxHeight: output.height
    )
    let hasForwardAudio = planned.contains { $0.metadata.hasAudio && !$0.request.reverse }

    return ProcessPlan(
      segments: planned,
      width: width,
      height: height,
      bitrate: output.bitrate ?? PlanMath.defaultBitrate(
        sourceBitrate: Double(first.metadata.videoBitrate),
        sourceWidth: first.metadata.width,
        sourceHeight: first.metadata.height,
        sourceFrameRate: Double(first.metadata.frameRate),
        outputWidth: width,
        outputHeight: height
      ),
      frameRate: first.metadata.frameRate > 0 ? first.metadata.frameRate : 30,
      hasAudio: hasForwardAudio && !output.removeAudio,
      colorMatrix: output.colorMatrix,
      shaders: output.shaders
    )
  }

  private static func planSegment(index: Int, request: SegmentRequest, metadata: VideoMetadata) throws -> PlannedSegment {
    let label = "segments[\(index)]"
    let (start, end) = try PlanMath.timeRange(
      label: label, start: request.startTime, end: request.endTime, duration: metadata.duration.seconds
    )
    if let crop = request.crop {
      try PlanMath.checkCrop(label: label, crop: crop, frameWidth: metadata.width, frameHeight: metadata.height)
    }
    let timescale = metadata.duration.timescale > 0 ? metadata.duration.timescale : 600
    let range = CMTimeRange(
      start: CMTime(seconds: start, preferredTimescale: timescale),
      end: CMTime(seconds: end, preferredTimescale: timescale)
    )
    return PlannedSegment(request: request, metadata: metadata, timeRange: range)
  }
}
