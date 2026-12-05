import CoreImage

/// A 4x5 row-major colour matrix from JS (`filterMatrix`), applied with CIColorMatrix. Offsets are
/// in 0–1 units, and values are gamma-encoded, so contexts using it must have colour management off.
struct ColorMatrix {
  private let values: [CGFloat]

  init?(_ value: Any?) {
    guard let numbers = value as? [NSNumber], numbers.count == 20 else {
      return nil
    }
    values = numbers.map { CGFloat($0.doubleValue) }
  }

  func apply(to image: CIImage) -> CIImage {
    image.applyingFilter("CIColorMatrix", parameters: [
      "inputRVector": vector(row: 0),
      "inputGVector": vector(row: 1),
      "inputBVector": vector(row: 2),
      "inputAVector": vector(row: 3),
      "inputBiasVector": CIVector(x: values[4], y: values[9], z: values[14], w: values[19]),
    ])
  }

  private func vector(row: Int) -> CIVector {
    let start = row * 5
    return CIVector(x: values[start], y: values[start + 1], z: values[start + 2], w: values[start + 3])
  }
}

extension CIContext {
  /// No colour management: filters see the same encoded values as the stored video, matching Android.
  static func unmanaged() -> CIContext {
    CIContext(options: [.workingColorSpace: NSNull(), .cacheIntermediates: false])
  }
}
