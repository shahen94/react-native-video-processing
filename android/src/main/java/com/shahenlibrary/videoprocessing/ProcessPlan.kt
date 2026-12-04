package com.shahenlibrary.videoprocessing

import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.roundToLong

data class CropRect(val x: Int, val y: Int, val width: Int, val height: Int)

data class SegmentRequest(
  val source: String,
  val startTime: Double?,
  val endTime: Double?,
  val crop: CropRect?,
  val reverse: Boolean,
)

data class OutputRequest(
  val width: Int?,
  val height: Int?,
  val bitrate: Int?,
  val removeAudio: Boolean,
)

/** A segment once its source has been probed and its options checked against it. */
data class PlannedSegment(
  val request: SegmentRequest,
  val metadata: VideoMetadata,
  val startUs: Long,
  val endUs: Long,
) {
  val frameWidth: Int get() = request.crop?.width ?: metadata.width
  val frameHeight: Int get() = request.crop?.height ?: metadata.height
}

data class ProcessPlan(
  val segments: List<PlannedSegment>,
  val width: Int,
  val height: Int,
  val bitrate: Int,
  val hasAudio: Boolean,
)

object ProcessPlanner {
  /** About 2.8 Mbps for 720p30 and 6.2 Mbps for 1080p30: good H.264 quality, well below what phone cameras record. */
  private const val MAX_DEFAULT_BITS_PER_PIXEL = 0.1
  private const val MIN_DEFAULT_BITRATE = 100_000
  private const val FALLBACK_FRAME_RATE = 30.0

  fun parseSegments(array: ReadableArray): List<SegmentRequest> =
    (0 until array.size()).map { index ->
      val map = array.getMap(index) ?: throw VideoProcessingError.invalidOptions("segments[$index] is missing")
      SegmentRequest(
        source = map.getString("source") ?: throw VideoProcessingError.invalidOptions("segments[$index].source is missing"),
        startTime = map.optionalDouble("startTime"),
        endTime = map.optionalDouble("endTime"),
        crop = map.getMap("crop")?.let { crop ->
          CropRect(
            crop.getDouble("x").roundToInt(),
            crop.getDouble("y").roundToInt(),
            crop.getDouble("width").roundToInt(),
            crop.getDouble("height").roundToInt(),
          )
        },
        reverse = map.hasKey("reverse") && map.getBoolean("reverse"),
      )
    }

  fun parseOutput(map: ReadableMap): OutputRequest =
    OutputRequest(
      width = map.optionalDouble("width")?.roundToInt(),
      height = map.optionalDouble("height")?.roundToInt(),
      bitrate = map.optionalDouble("bitrate")?.roundToInt(),
      removeAudio = map.hasKey("removeAudio") && map.getBoolean("removeAudio"),
    )

  fun plan(segments: List<Pair<SegmentRequest, VideoMetadata>>, output: OutputRequest): ProcessPlan {
    val planned = segments.mapIndexed { index, (request, metadata) -> planSegment(index, request, metadata) }
    val first = planned.first()
    val (width, height) = outputSize(first.frameWidth, first.frameHeight, output.width, output.height)
    val hasForwardAudio = planned.any { it.metadata.hasAudio && !it.request.reverse }

    return ProcessPlan(
      segments = planned,
      width = width,
      height = height,
      bitrate = output.bitrate ?: defaultBitrate(first.metadata, width, height),
      hasAudio = hasForwardAudio && !output.removeAudio,
    )
  }

  /** Fits the frame inside the requested box without upscaling, rounded down to even sizes for the encoder. */
  fun outputSize(frameWidth: Int, frameHeight: Int, maxWidth: Int?, maxHeight: Int?): Pair<Int, Int> {
    val widthScale = maxWidth?.let { it.toDouble() / frameWidth } ?: 1.0
    val heightScale = maxHeight?.let { it.toDouble() / frameHeight } ?: 1.0
    val scale = min(1.0, min(widthScale, heightScale))
    return Pair(even(frameWidth * scale), even(frameHeight * scale))
  }

  private fun planSegment(index: Int, request: SegmentRequest, metadata: VideoMetadata): PlannedSegment {
    val label = "segments[$index]"
    val durationUs = metadata.durationUs
    val startUs = request.startTime?.let { (it * 1_000_000).roundToLong() } ?: 0L
    val endUs = min(durationUs, request.endTime?.let { (it * 1_000_000).roundToLong() } ?: durationUs)
    if (startUs >= endUs) {
      throw VideoProcessingError.invalidOptions("$label.startTime is past the end of the video (${durationUs / 1_000_000.0}s)")
    }
    request.crop?.let { crop ->
      val isInside = crop.x + crop.width <= metadata.width && crop.y + crop.height <= metadata.height
      if (!isInside) {
        throw VideoProcessingError.invalidOptions(
          "$label.crop exceeds the ${metadata.width}x${metadata.height} frame",
        )
      }
    }
    return PlannedSegment(request, metadata, startUs, endUs)
  }

  /**
   * The source's bitrate scaled to the output size, so already-efficient files are not inflated,
   * capped so high-bitrate camera footage actually shrinks.
   */
  private fun defaultBitrate(source: VideoMetadata, width: Int, height: Int): Int {
    val outputPixels = width.toDouble() * height
    val frameRate = if (source.frameRate > 0) source.frameRate else FALLBACK_FRAME_RATE
    val cap = outputPixels * frameRate * MAX_DEFAULT_BITS_PER_PIXEL
    if (source.bitrate <= 0) {
      return max(MIN_DEFAULT_BITRATE, cap.roundToInt())
    }
    val pixelRatio = outputPixels / (source.width.toDouble() * source.height)
    val scaled = source.bitrate * min(1.0, pixelRatio)
    return max(MIN_DEFAULT_BITRATE, min(scaled, cap).roundToInt())
  }

  private fun even(value: Double): Int = max(2, value.toInt() / 2 * 2)

  private fun ReadableMap.optionalDouble(key: String): Double? =
    if (hasKey(key) && !isNull(key)) getDouble(key) else null
}
