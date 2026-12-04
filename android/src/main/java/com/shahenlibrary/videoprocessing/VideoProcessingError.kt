package com.shahenlibrary.videoprocessing

class VideoProcessingError(
  val code: String,
  message: String,
  cause: Throwable? = null,
) : Exception(message, cause) {
  companion object {
    const val INVALID_OPTIONS = "E_INVALID_OPTIONS"
    const val SOURCE = "E_SOURCE"
    const val CANCELLED = "E_CANCELLED"
    const val PROCESSING = "E_PROCESSING"

    fun invalidOptions(message: String) = VideoProcessingError(INVALID_OPTIONS, message)
  }
}
