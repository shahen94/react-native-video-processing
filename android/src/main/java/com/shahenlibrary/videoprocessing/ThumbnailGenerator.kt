package com.shahenlibrary.videoprocessing

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.ColorMatrixColorFilter
import android.graphics.Paint
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.SeekParameters
import androidx.media3.inspector.frame.FrameExtractor
import java.io.File
import java.util.UUID
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.roundToLong

@OptIn(UnstableApi::class)
data class ThumbnailOptions(
  val maxWidth: Int?,
  val maxHeight: Int?,
  val format: Bitmap.CompressFormat,
  val quality: Double,
  val effects: List<EffectStage>,
) {
  val extension: String
    get() = if (format == Bitmap.CompressFormat.PNG) "png" else "jpg"
}

data class Thumbnail(val uri: String, val time: Double, val width: Int, val height: Int)

@OptIn(UnstableApi::class)
object ThumbnailGenerator {
  fun generate(context: Context, source: Uri, times: List<Double>, options: ThumbnailOptions): List<Thumbnail> {
    val directory = File(context.cacheDir, "rnvp-thumbnails").apply { mkdirs() }
    val colorMatrix = options.effects.onlyColorMatrix()
    val canFilterBitmaps = options.effects.isEmpty() || colorMatrix != null
    try {
      return if (canFilterBitmaps) {
        generateWithRetriever(context, source, times, colorMatrix, options, directory)
      } else {
        generateOnGpu(context, source, times, options, directory)
      }
    } catch (error: VideoProcessingError) {
      throw error
    } catch (error: Exception) {
      throw VideoProcessingError(VideoProcessingError.SOURCE, "Cannot read frames from $source: ${error.message}", error)
    }
  }

  /** A lone colour matrix is applied exactly by a Bitmap filter, which also avoids the emulator's BT.601 GPU decode. */
  private fun generateWithRetriever(
    context: Context,
    source: Uri,
    times: List<Double>,
    colorMatrix: ColorMatrixEffect?,
    options: ThumbnailOptions,
    directory: File,
  ): List<Thumbnail> {
    val retriever = MediaMetadataRetriever()
    try {
      retriever.setDataSource(context, source)
      return times.map { time ->
        val frame = retriever.frameAt((time * 1_000_000).toLong())
          ?: throw VideoProcessingError(VideoProcessingError.PROCESSING, "No frame at ${time}s in $source")
        val scaled = scaled(frame, options)
        val image = colorMatrix?.let { filtered(scaled, it).also { scaled.recycle() } } ?: scaled
        save(image, time, options, directory)
      }
    } finally {
      retriever.release()
    }
  }

  /** Shaders, blur and LUTs need GL, so these thumbnails run the export's own Media3 effects through FrameExtractor. */
  private fun generateOnGpu(
    context: Context,
    source: Uri,
    times: List<Double>,
    options: ThumbnailOptions,
    directory: File,
  ): List<Thumbnail> {
    val metadata = MediaProbe.read(context, source)
    val lastFrameMs = lastFrameMs(metadata)
    val extractor = FrameExtractor.Builder(context, MediaItem.fromUri(source))
      .setEffects(options.effects.glEffects(metadata.width, metadata.height))
      .setSeekParameters(SeekParameters.EXACT)
      .build()
    try {
      return times.map { time ->
        val positionMs = min((time * 1000).roundToLong(), lastFrameMs)
        val frame = extractor.getFrame(positionMs).get()
        save(scaled(frame.bitmap, options), time, options, directory)
      }
    } finally {
      extractor.close()
    }
  }

  /** Requests past the end get the final frame, as the retriever path does. */
  private fun lastFrameMs(metadata: VideoMetadata): Long {
    val frameDurationUs = if (metadata.frameRate > 0) (1_000_000 / metadata.frameRate).roundToLong() else 40_000L
    return ((metadata.durationUs - frameDurationUs) / 1000).coerceAtLeast(0)
  }

  /** Without BitmapParams the retriever returns RGB_565 frames, which band and shift colours by up to 8 levels. */
  private fun MediaMetadataRetriever.frameAt(timeUs: Long): Bitmap? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      getFrameAtTime(timeUs, MediaMetadataRetriever.OPTION_CLOSEST, MediaMetadataRetriever.BitmapParams())
    } else {
      getFrameAtTime(timeUs, MediaMetadataRetriever.OPTION_CLOSEST)
    }

  /** Bitmaps hold gamma-encoded values, like the frames the export's shader sees. */
  private fun filtered(source: Bitmap, effect: ColorMatrixEffect): Bitmap {
    val output = Bitmap.createBitmap(source.width, source.height, Bitmap.Config.ARGB_8888)
    val paint = Paint().apply { colorFilter = ColorMatrixColorFilter(effect.toAndroidColorMatrix()) }
    Canvas(output).drawBitmap(source, 0f, 0f, paint)
    return output
  }

  private fun save(image: Bitmap, time: Double, options: ThumbnailOptions, directory: File): Thumbnail {
    val file = File(directory, "${UUID.randomUUID()}.${options.extension}")
    file.outputStream().use { image.compress(options.format, (options.quality * 100).roundToInt(), it) }
    return Thumbnail("file://${file.absolutePath}", time, image.width, image.height).also { image.recycle() }
  }

  /** Recycles `bitmap` when it returns a smaller copy. */
  private fun scaled(bitmap: Bitmap, options: ThumbnailOptions): Bitmap {
    val widthScale = options.maxWidth?.let { it.toDouble() / bitmap.width } ?: 1.0
    val heightScale = options.maxHeight?.let { it.toDouble() / bitmap.height } ?: 1.0
    val scale = min(1.0, min(widthScale, heightScale))
    if (scale >= 1.0) {
      return bitmap
    }
    val width = (bitmap.width * scale).roundToInt().coerceAtLeast(1)
    val height = (bitmap.height * scale).roundToInt().coerceAtLeast(1)
    return Bitmap.createScaledBitmap(bitmap, width, height, true).also { bitmap.recycle() }
  }
}
