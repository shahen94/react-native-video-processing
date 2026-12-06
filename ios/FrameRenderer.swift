import AVFoundation
import CoreImage

/// Per-frame work for the export: orient, crop, filter, fit into the output size. Filters run
/// between cropping and fitting, so they see the frame as the user framed it.
final class FrameRenderer {
  private let context = CIContext.unmanaged()
  private let outputSize: CGSize
  private let colorMatrix: ColorMatrix?
  private let shaders: [ShaderEffect]
  private let background: CIImage

  init(width: Int, height: Int, colorMatrix: ColorMatrix?, shaders: [ShaderEffect]) {
    outputSize = CGSize(width: width, height: height)
    self.colorMatrix = colorMatrix
    self.shaders = shaders
    background = CIImage(color: .black).cropped(to: CGRect(origin: .zero, size: outputSize))
  }

  /// `time` is the frame's position in the output, which animated shaders read as `uTime`.
  func render(_ source: CVPixelBuffer, segment: PlannedSegment, time: CMTime, into destination: CVPixelBuffer) throws {
    Self.tagUntaggedSource(source)
    Self.tagAsRec709(destination)
    var image = CIImage(cvPixelBuffer: source).oriented(segment.metadata.orientation)
    image = image.transformed(by: CGAffineTransform(translationX: -image.extent.minX, y: -image.extent.minY))

    if let crop = segment.request.crop {
      // Crop rects use a top-left origin; Core Image's origin is bottom-left.
      let rect = CGRect(
        x: crop.x,
        y: segment.metadata.height - crop.y - crop.height,
        width: crop.width,
        height: crop.height
      )
      image = image.cropped(to: rect).transformed(by: CGAffineTransform(translationX: -rect.minX, y: -rect.minY))
    }

    if let colorMatrix {
      image = colorMatrix.apply(to: image)
    }
    for shader in shaders {
      image = try ShaderKernel.apply(shader, to: image, time: time.seconds)
    }

    image = fit(image)
    context.render(
      image.composited(over: background),
      to: destination,
      bounds: CGRect(origin: .zero, size: outputSize),
      colorSpace: nil
    )
  }

  /// Core Image converts YCbCr using the buffer's matrix attachment, so it must match what the file declares.
  private static func tagAsRec709(_ buffer: CVPixelBuffer) {
    CVBufferSetAttachment(buffer, kCVImageBufferYCbCrMatrixKey, kCVImageBufferYCbCrMatrix_ITU_R_709_2, .shouldPropagate)
    CVBufferSetAttachment(buffer, kCVImageBufferColorPrimariesKey, kCVImageBufferColorPrimaries_ITU_R_709_2, .shouldPropagate)
    CVBufferSetAttachment(buffer, kCVImageBufferTransferFunctionKey, kCVImageBufferTransferFunction_ITU_R_709_2, .shouldPropagate)
  }

  /// Untagged video follows the broadcast convention: BT.601 below HD, BT.709 from 720p up.
  private static func tagUntaggedSource(_ buffer: CVPixelBuffer) {
    guard CVBufferCopyAttachment(buffer, kCVImageBufferYCbCrMatrixKey, nil) == nil else {
      return
    }
    let isHD = CVPixelBufferGetHeight(buffer) >= 720 || CVPixelBufferGetWidth(buffer) >= 1280
    let matrix = isHD ? kCVImageBufferYCbCrMatrix_ITU_R_709_2 : kCVImageBufferYCbCrMatrix_ITU_R_601_4
    CVBufferSetAttachment(buffer, kCVImageBufferYCbCrMatrixKey, matrix, .shouldNotPropagate)
  }

  private func fit(_ image: CIImage) -> CIImage {
    let scale = min(outputSize.width / image.extent.width, outputSize.height / image.extent.height)
    let scaled = image.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
    let offsetX = (outputSize.width - scaled.extent.width) / 2 - scaled.extent.minX
    let offsetY = (outputSize.height - scaled.extent.height) / 2 - scaled.extent.minY
    return scaled.transformed(by: CGAffineTransform(translationX: offsetX, y: offsetY))
  }
}
