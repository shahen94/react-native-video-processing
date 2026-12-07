import Foundation

/// A 3D colour lookup table from an Adobe `.cube` file: `size`³ RGB triples in file order, with red
/// varying fastest, then green, then blue. Kept free of Core Image types so plain unit tests run it.
struct CubeLut {
  static let maxSize = 65
  private static let byteOrderMark = "\u{FEFF}"

  let size: Int
  let values: [Float]

  /// The index of lattice point (`red`, `green`, `blue`)'s RGB triple in `values`.
  func index(red: Int, green: Int, blue: Int) -> Int {
    (red + size * (green + size * blue)) * 3
  }

  static func parse(_ text: String, label: String) throws -> CubeLut {
    var size = 0
    var values: [Float] = []
    let content = text.hasPrefix(byteOrderMark) ? text.dropFirst() : text[...]
    for rawLine in content.split(whereSeparator: \.isNewline) {
      let line = rawLine.split(separator: "#", maxSplits: 1, omittingEmptySubsequences: false)[0]
        .trimmingCharacters(in: .whitespaces)
      if line.isEmpty {
        continue
      }
      let parts = line.split(whereSeparator: \.isWhitespace).map(String.init)
      switch parts[0] {
      case "TITLE":
        continue
      case "LUT_1D_SIZE":
        throw invalid(label, "is a 1D LUT; only 3D LUTs are supported")
      case "LUT_3D_SIZE":
        guard parts.count > 1, let parsed = Int(parts[1]) else {
          throw invalid(label, "has an unreadable LUT_3D_SIZE")
        }
        guard (2...maxSize).contains(parsed) else {
          throw invalid(label, "has LUT_3D_SIZE \(parsed); it must be between 2 and \(maxSize)")
        }
        size = parsed
        values.reserveCapacity(size * size * size * 3)
      case "DOMAIN_MIN":
        try requireDomain(parts, expected: [0, 0, 0], label: label)
      case "DOMAIN_MAX":
        try requireDomain(parts, expected: [1, 1, 1], label: label)
      case "LUT_3D_INPUT_RANGE":
        try requireDomain(parts, expected: [0, 1], label: label)
      default:
        let triple = parts.compactMap(Float.init)
        let isTriple = triple.count == 3 && parts.count == 3
        guard isTriple else {
          throw invalid(label, "has an unreadable line: \(line)")
        }
        guard size > 0 else {
          throw invalid(label, "has colour values before LUT_3D_SIZE")
        }
        guard values.count < size * size * size * 3 else {
          throw invalid(label, "has more than \(size)³ colour values")
        }
        values.append(contentsOf: triple)
      }
    }
    guard size > 0 else {
      throw invalid(label, "has no LUT_3D_SIZE")
    }
    let expected = size * size * size * 3
    guard values.count == expected else {
      throw invalid(label, "has \(values.count / 3) colour values; LUT_3D_SIZE \(size) needs \(expected / 3)")
    }
    return CubeLut(size: size, values: values)
  }

  /// Lookups map the 0–1 range stored in video, so other input domains are rejected rather than rescaled.
  private static func requireDomain(_ parts: [String], expected: [Float], label: String) throws {
    let bounds = parts.dropFirst().map(Float.init)
    guard bounds == expected else {
      throw invalid(label, "uses \(parts.joined(separator: " ")); only 0-1 domains are supported")
    }
  }

  private static func invalid(_ label: String, _ problem: String) -> VideoProcessingError {
    VideoProcessingError.invalidOptions("\(label) \(problem)")
  }
}
