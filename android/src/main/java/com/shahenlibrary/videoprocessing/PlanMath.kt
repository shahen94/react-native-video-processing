package com.shahenlibrary.videoprocessing

import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.roundToLong

data class CropRect(val x: Int, val y: Int, val width: Int, val height: Int)

/**
 * Output size, default bitrate and range rules. Kept free of Android and React Native types so plain
 * unit tests can check them, and the Swift copy, against the shared cases in test/plan-cases.json.
 */
object PlanMath {
  /** About 2.8 Mbps for 720p30 and 6.2 Mbps for 1080p30: good H.264 quality, well below what phone cameras record. */
  private const val MAX_DEFAULT_BITS_PER_PIXEL = 0.1
  private const val MIN_DEFAULT_BITRATE = 100_000
  private const val FALLBACK_FRAME_RATE = 30.0

  /** Fits the frame inside the requested box without upscaling, rounded down to even sizes for the encoder. */
  fun outputSize(frameWidth: Int, frameHeight: Int, maxWidth: Int?, maxHeight: Int?): Pair<Int, Int> {
    val widthScale = maxWidth?.let { it.toDouble() / frameWidth } ?: 1.0
    val heightScale = maxHeight?.let { it.toDouble() / frameHeight } ?: 1.0
    val scale = min(1.0, min(widthScale, heightScale))
    return Pair(even(frameWidth * scale), even(frameHeight * scale))
  }

  /**
   * The source's bitrate scaled to the output size, so already-efficient files are not inflated,
   * capped so high-bitrate camera footage actually shrinks.
   */
  fun defaultBitrate(
    sourceBitrate: Double,
    sourceWidth: Int,
    sourceHeight: Int,
    sourceFrameRate: Double,
    outputWidth: Int,
    outputHeight: Int,
  ): Int {
    val outputPixels = outputWidth.toDouble() * outputHeight
    val frameRate = if (sourceFrameRate > 0) sourceFrameRate else FALLBACK_FRAME_RATE
    val cap = outputPixels * frameRate * MAX_DEFAULT_BITS_PER_PIXEL
    if (sourceBitrate <= 0) {
      return max(MIN_DEFAULT_BITRATE, cap.roundToInt())
    }
    val pixelRatio = outputPixels / (sourceWidth.toDouble() * sourceHeight)
    val scaled = sourceBitrate * min(1.0, pixelRatio)
    return max(MIN_DEFAULT_BITRATE, min(scaled, cap).roundToInt())
  }

  /** The segment's range in microseconds, with the end clamped to the video's duration. */
  fun timeRangeUs(label: String, startTime: Double?, endTime: Double?, durationUs: Long): Pair<Long, Long> {
    val startUs = startTime?.let { (it * 1_000_000).roundToLong() } ?: 0L
    val endUs = min(durationUs, endTime?.let { (it * 1_000_000).roundToLong() } ?: durationUs)
    if (startUs >= endUs) {
      throw VideoProcessingError.invalidOptions("$label.startTime is past the end of the video (${durationUs / 1_000_000.0}s)")
    }
    return Pair(startUs, endUs)
  }

  fun checkCrop(label: String, crop: CropRect, frameWidth: Int, frameHeight: Int) {
    val isInside = crop.x + crop.width <= frameWidth && crop.y + crop.height <= frameHeight
    if (!isInside) {
      throw VideoProcessingError.invalidOptions("$label.crop exceeds the ${frameWidth}x$frameHeight frame")
    }
  }

  private fun even(value: Double): Int = max(2, value.toInt() / 2 * 2)
}
