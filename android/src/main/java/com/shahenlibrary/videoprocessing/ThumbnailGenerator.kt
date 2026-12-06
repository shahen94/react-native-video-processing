package com.shahenlibrary.videoprocessing

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.ColorMatrixColorFilter
import android.graphics.Paint
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import java.io.File
import java.util.UUID
import kotlin.math.min
import kotlin.math.roundToInt

data class ThumbnailOptions(
  val maxWidth: Int?,
  val maxHeight: Int?,
  val format: Bitmap.CompressFormat,
  val quality: Double,
  val colorMatrix: FloatArray?,
) {
  val extension: String
    get() = if (format == Bitmap.CompressFormat.PNG) "png" else "jpg"
}

data class Thumbnail(val uri: String, val time: Double, val width: Int, val height: Int)

object ThumbnailGenerator {
  fun generate(context: Context, source: Uri, times: List<Double>, options: ThumbnailOptions): List<Thumbnail> {
    val directory = File(context.cacheDir, "rnvp-thumbnails").apply { mkdirs() }
    val retriever = MediaMetadataRetriever()
    try {
      retriever.setDataSource(context, source)
      return times.map { time ->
        val frame = retriever.frameAt((time * 1_000_000).toLong())
          ?: throw VideoProcessingError(VideoProcessingError.PROCESSING, "No frame at ${time}s in $source")
        val scaled = scaleToFit(frame, options.maxWidth, options.maxHeight)
        if (scaled !== frame) {
          frame.recycle()
        }
        val image = options.colorMatrix?.let { filtered(scaled, ColorMatrixEffect(it)).also { scaled.recycle() } } ?: scaled
        val file = File(directory, "${UUID.randomUUID()}.${options.extension}")
        file.outputStream().use { image.compress(options.format, (options.quality * 100).roundToInt(), it) }
        Thumbnail("file://${file.absolutePath}", time, image.width, image.height).also { image.recycle() }
      }
    } catch (error: VideoProcessingError) {
      throw error
    } catch (error: Exception) {
      throw VideoProcessingError(VideoProcessingError.SOURCE, "Cannot read frames from $source: ${error.message}", error)
    } finally {
      retriever.release()
    }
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

  private fun scaleToFit(bitmap: Bitmap, maxWidth: Int?, maxHeight: Int?): Bitmap {
    val widthScale = maxWidth?.let { it.toDouble() / bitmap.width } ?: 1.0
    val heightScale = maxHeight?.let { it.toDouble() / bitmap.height } ?: 1.0
    val scale = min(1.0, min(widthScale, heightScale))
    if (scale >= 1.0) {
      return bitmap
    }
    val width = (bitmap.width * scale).roundToInt().coerceAtLeast(1)
    val height = (bitmap.height * scale).roundToInt().coerceAtLeast(1)
    return Bitmap.createScaledBitmap(bitmap, width, height, true)
  }
}
