import Foundation

struct VideoProcessingError: Error {
  static let invalidOptionsCode = "E_INVALID_OPTIONS"
  static let sourceCode = "E_SOURCE"
  static let cancelledCode = "E_CANCELLED"
  static let processingCode = "E_PROCESSING"

  let code: String
  let message: String
  let underlying: Error?

  static func invalidOptions(_ message: String) -> VideoProcessingError {
    VideoProcessingError(code: invalidOptionsCode, message: message, underlying: nil)
  }

  static func source(_ message: String, _ underlying: Error? = nil) -> VideoProcessingError {
    VideoProcessingError(code: sourceCode, message: message, underlying: underlying)
  }

  static func processing(_ message: String, _ underlying: Error? = nil) -> VideoProcessingError {
    VideoProcessingError(code: processingCode, message: message, underlying: underlying)
  }

  static let cancelled = VideoProcessingError(code: cancelledCode, message: "The job was cancelled", underlying: nil)
}
