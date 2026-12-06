import CoreImage

/// One stage from JS (`toNativeEffects`): a merged colour matrix or a translated shader.
enum FrameEffect {
  case colorMatrix(ColorMatrix)
  case shader(ShaderEffect)

  static func list(_ value: Any?) throws -> [FrameEffect] {
    guard let entries = value as? [NSDictionary] else {
      return []
    }
    return try entries.enumerated().map { index, entry in try FrameEffect(entry, label: "effects[\(index)]") }
  }

  private init(_ dictionary: NSDictionary, label: String) throws {
    switch dictionary["type"] as? String {
    case "colorMatrix":
      guard let matrix = ColorMatrix(dictionary["matrix"]) else {
        throw VideoProcessingError.invalidOptions("\(label).matrix must have 20 numbers")
      }
      self = .colorMatrix(matrix)
    case "shader":
      self = .shader(try ShaderEffect(dictionary, label: label))
    default:
      throw VideoProcessingError.invalidOptions("\(label).type must be colorMatrix or shader")
    }
  }
}

extension Array where Element == FrameEffect {
  /// Applies the stages in order. `time` is the frame's position in the output, which shaders read as `uTime`.
  func apply(to image: CIImage, time: Double) throws -> CIImage {
    try reduce(image) { image, effect in
      switch effect {
      case .colorMatrix(let matrix):
        return matrix.apply(to: image)
      case .shader(let shader):
        return try ShaderKernel.apply(shader, to: image, time: time)
      }
    }
  }
}
