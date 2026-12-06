package com.shahenlibrary.videoprocessing

import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.GlEffect
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import kotlin.math.roundToInt

data class SegmentRequest(
  val source: String,
  val startTime: Double?,
  val endTime: Double?,
  val crop: CropRect?,
  val reverse: Boolean,
)

@OptIn(UnstableApi::class)
data class OutputRequest(
  val width: Int?,
  val height: Int?,
  val bitrate: Int?,
  val removeAudio: Boolean,
  val effects: List<GlEffect>,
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

@OptIn(UnstableApi::class)
data class ProcessPlan(
  val segments: List<PlannedSegment>,
  val width: Int,
  val height: Int,
  val bitrate: Int,
  val hasAudio: Boolean,
  val effects: List<GlEffect>,
)

@OptIn(UnstableApi::class)
object ProcessPlanner {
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
      effects = map.frameEffects(),
    )

  fun plan(segments: List<Pair<SegmentRequest, VideoMetadata>>, output: OutputRequest): ProcessPlan {
    val planned = segments.mapIndexed { index, (request, metadata) -> planSegment(index, request, metadata) }
    val first = planned.first()
    val (width, height) = PlanMath.outputSize(first.frameWidth, first.frameHeight, output.width, output.height)
    val hasForwardAudio = planned.any { it.metadata.hasAudio && !it.request.reverse }

    return ProcessPlan(
      segments = planned,
      width = width,
      height = height,
      bitrate = output.bitrate ?: PlanMath.defaultBitrate(
        sourceBitrate = first.metadata.bitrate.toDouble(),
        sourceWidth = first.metadata.width,
        sourceHeight = first.metadata.height,
        sourceFrameRate = first.metadata.frameRate,
        outputWidth = width,
        outputHeight = height,
      ),
      hasAudio = hasForwardAudio && !output.removeAudio,
      effects = output.effects,
    )
  }

  private fun planSegment(index: Int, request: SegmentRequest, metadata: VideoMetadata): PlannedSegment {
    val label = "segments[$index]"
    val (startUs, endUs) = PlanMath.timeRangeUs(label, request.startTime, request.endTime, metadata.durationUs)
    request.crop?.let { PlanMath.checkCrop(label, it, metadata.width, metadata.height) }
    return PlannedSegment(request, metadata, startUs, endUs)
  }

  private fun ReadableMap.optionalDouble(key: String): Double? =
    if (hasKey(key) && !isNull(key)) getDouble(key) else null
}
