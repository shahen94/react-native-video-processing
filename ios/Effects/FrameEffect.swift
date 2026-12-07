import CoreImage

/// One stage from JS (`toNativeEffects`), in order.
enum FrameEffect {
  case colorMatrix(ColorMatrix)
  case shader(ShaderEffect)
  /// Standard deviation as a fraction of the frame's shorter side.
  case blur(radius: Double)
  /// A `.cube` file that `withLutsLoaded` turns into `colorCube`.
  case lut(source: String, label: String)
  case colorCube(dimension: Int, data: Data)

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
    case "blur":
      guard let radius = (dictionary["radius"] as? NSNumber)?.doubleValue else {
        throw VideoProcessingError.invalidOptions("\(label).radius is missing")
      }
      self = .blur(radius: radius)
    case "lut":
      guard let source = dictionary["source"] as? String else {
        throw VideoProcessingError.invalidOptions("\(label).source is missing")
      }
      self = .lut(source: source, label: label)
    default:
      throw VideoProcessingError.invalidOptions("\(label).type must be colorMatrix, shader, blur or lut")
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
      case .blur(let radius):
        // Clamping first keeps the edges from fading towards transparent black.
        let sigma = radius * Double(Swift.min(image.extent.width, image.extent.height))
        return image.clampedToExtent().applyingGaussianBlur(sigma: sigma).cropped(to: image.extent)
      case .colorCube(let dimension, let data):
        return image.applyingFilter("CIColorCube", parameters: [
          "inputCubeDimension": dimension,
          "inputCubeData": data,
        ])
      case .lut(let source, _):
        throw VideoProcessingError.processing("The LUT at \(source) was not loaded")
      }
    }
  }

  /// Reads and parses each LUT file, as RGBA floats in the order CIColorCube expects: red fastest.
  func withLutsLoaded(using sourceResolver: SourceResolver) async throws -> [FrameEffect] {
    var loaded: [FrameEffect] = []
    for effect in self {
      guard case .lut(let source, let label) = effect else {
        loaded.append(effect)
        continue
      }
      let url = try await sourceResolver.resolve(source)
      let text: String
      do {
        text = try String(contentsOf: url, encoding: .utf8)
      } catch {
        throw VideoProcessingError.source("Cannot read the LUT at \(source)", error)
      }
      let lut = try CubeLut.parse(text, label: label)
      var rgba: [Float] = []
      rgba.reserveCapacity(lut.values.count / 3 * 4)
      for start in stride(from: 0, to: lut.values.count, by: 3) {
        rgba.append(contentsOf: lut.values[start..<start + 3])
        rgba.append(1)
      }
      loaded.append(.colorCube(dimension: lut.size, data: rgba.withUnsafeBufferPointer { Data(buffer: $0) }))
    }
    return loaded
  }
}
