import Foundation

/// One translated effect shader from JS (`toNativeShader`): Metal source plus its std140-packed parameters.
struct ShaderEffect {
  static let formatVersion = 1

  let id: String
  let msl: String
  let params: [Float]

  static func list(_ value: Any?) throws -> [ShaderEffect] {
    guard let entries = value as? [NSDictionary] else {
      return []
    }
    return try entries.enumerated().map { index, entry in try ShaderEffect(entry, label: "shaders[\(index)]") }
  }

  private init(_ dictionary: NSDictionary, label: String) throws {
    let format = (dictionary["formatVersion"] as? NSNumber)?.intValue
    guard format == Self.formatVersion else {
      throw VideoProcessingError.invalidOptions(
        "\(label) uses shader format \(format.map(String.init) ?? "none"); this version supports \(Self.formatVersion)"
      )
    }
    guard let id = dictionary["id"] as? String, let msl = dictionary["msl"] as? String else {
      throw VideoProcessingError.invalidOptions("\(label) is missing its id or Metal source")
    }
    self.id = id
    self.msl = msl
    params = (dictionary["params"] as? [NSNumber] ?? []).map(\.floatValue)
  }
}
