package com.shahenlibrary.videoprocessing

import android.content.Context
import android.net.Uri
import androidx.media3.common.Effect
import androidx.media3.common.MediaItem
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.Crop
import androidx.media3.effect.Presentation
import androidx.media3.transformer.Composition
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.VideoEncoderSettings
import java.io.File
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Every operation is a list of segments exported back to back through one Media3 composition.
 * Per-frame work (crop, scale, and later filters) is expressed as Media3 effects on each item.
 */
@OptIn(UnstableApi::class)
class VideoProcessor(private val context: Context, private val sourceResolver: SourceResolver) {
  private val outputDirectory: File
    get() = File(context.cacheDir, "rnvp").apply { mkdirs() }

  suspend fun process(
    segments: List<SegmentRequest>,
    output: OutputRequest,
    onProgress: (Double) -> Unit,
  ): File {
    val (probed, effects) = withContext(Dispatchers.IO) {
      segments.map { it to MediaProbe.read(context, sourceResolver.resolve(it.source)) } to
        output.effects.withLutsLoaded(context, sourceResolver)
    }
    val plan = ProcessPlanner.plan(probed, output.copy(effects = effects))
    val workDirectory = File(context.cacheDir, "rnvp-work/${UUID.randomUUID()}").apply { mkdirs() }
    val outputFile = File(outputDirectory, "${UUID.randomUUID()}.mp4")
    val stageCount = plan.segments.count { it.request.reverse } + 1
    var completedStages = 0
    val reportStage: (Double) -> Unit = { progress -> onProgress((completedStages + progress) / stageCount) }

    try {
      val items = plan.segments.map { segment ->
        if (segment.request.reverse) {
          reversedItem(segment, plan, workDirectory, reportStage).also { completedStages += 1 }
        } else {
          forwardItem(segment, plan)
        }
      }
      val sequence = if (plan.hasAudio) {
        EditedMediaItemSequence.withAudioAndVideoFrom(items)
      } else {
        EditedMediaItemSequence.withVideoFrom(items)
      }
      TransformerRunner.export(
        context,
        composition(sequence, plan),
        outputFile,
        encoderSettings(plan.bitrate),
        reportStage,
      )
      return outputFile
    } catch (error: Throwable) {
      outputFile.delete()
      throw error
    } finally {
      workDirectory.deleteRecursively()
    }
  }

  private fun forwardItem(segment: PlannedSegment, plan: ProcessPlan): EditedMediaItem {
    val mediaItem = MediaItem.Builder()
      .setUri(segment.metadata.uri)
      .setClippingConfiguration(
        MediaItem.ClippingConfiguration.Builder()
          .setStartPositionUs(segment.startUs)
          .setEndPositionUs(segment.endUs)
          .build(),
      )
      .build()
    return EditedMediaItem.Builder(mediaItem)
      .setRemoveAudio(!plan.hasAudio)
      .setEffects(Effects(emptyList(), frameEffects(segment, plan)))
      .build()
  }

  private suspend fun reversedItem(
    segment: PlannedSegment,
    plan: ProcessPlan,
    workDirectory: File,
    onProgress: (Double) -> Unit,
  ): EditedMediaItem {
    val keyframesOnly = File(workDirectory, "${UUID.randomUUID()}-keyframes.mp4")
    val reversed = File(workDirectory, "${UUID.randomUUID()}-reversed.mp4")
    val forward = forwardItem(segment, plan).buildUpon().setRemoveAudio(true).build()

    TransformerRunner.export(
      context,
      composition(EditedMediaItemSequence.withVideoFrom(listOf(forward)), plan),
      keyframesOnly,
      keyframeOnlySettings(plan.bitrate),
      onProgress,
    )
    withContext(Dispatchers.IO) { SampleReverser.reverse(keyframesOnly, reversed) }
    keyframesOnly.delete()

    return EditedMediaItem.Builder(MediaItem.fromUri(Uri.fromFile(reversed)))
      .setRemoveAudio(true)
      .setEffects(Effects(emptyList(), listOf(presentation(plan))))
      .build()
  }

  private fun frameEffects(segment: PlannedSegment, plan: ProcessPlan): List<Effect> {
    val crop = segment.request.crop?.let { toNdcCrop(it, segment.metadata.width, segment.metadata.height) }
    return listOfNotNull(crop) + plan.effects.glEffects(segment.frameWidth, segment.frameHeight) + presentation(plan)
  }

  /** Effects are defined for SDR values, so HDR input is tone-mapped first when any are used. */
  private fun composition(sequence: EditedMediaItemSequence, plan: ProcessPlan): Composition =
    Composition.Builder(sequence)
      .apply { if (plan.effects.isNotEmpty()) setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL) }
      .build()

  private fun presentation(plan: ProcessPlan): Presentation =
    Presentation.createForWidthAndHeight(plan.width, plan.height, Presentation.LAYOUT_SCALE_TO_FIT)

  /** Media3 crops in normalized device coordinates: -1..1 with the origin at the centre and y pointing up. */
  private fun toNdcCrop(rect: CropRect, frameWidth: Int, frameHeight: Int): Crop {
    val left = rect.x * 2f / frameWidth - 1f
    val right = (rect.x + rect.width) * 2f / frameWidth - 1f
    val top = 1f - rect.y * 2f / frameHeight
    val bottom = 1f - (rect.y + rect.height) * 2f / frameHeight
    return Crop(left, right, bottom, top)
  }

  private fun encoderSettings(bitrate: Int): VideoEncoderSettings =
    VideoEncoderSettings.Builder().setBitrate(bitrate).build()

  private fun keyframeOnlySettings(bitrate: Int): VideoEncoderSettings =
    VideoEncoderSettings.Builder()
      .setiFrameIntervalSeconds(0f)
      .setBitrate(bitrate * KEYFRAME_BITRATE_MULTIPLIER)
      .build()

  private companion object {
    /** Keyframe-only video needs far more bits for the same quality; it is re-encoded afterwards. */
    const val KEYFRAME_BITRATE_MULTIPLIER = 4
  }
}
