package com.shahenlibrary.videoprocessing

import android.content.Context
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build

data class VideoMetadata(
  val uri: Uri,
  val durationUs: Long,
  /** Display size, after rotation. */
  val width: Int,
  val height: Int,
  val rotation: Int,
  val frameRate: Double,
  val bitrate: Int,
  val fileSize: Long,
  val hasAudio: Boolean,
  val videoCodec: String,
)

object MediaProbe {
  fun read(context: Context, uri: Uri): VideoMetadata {
    val retriever = MediaMetadataRetriever()
    try {
      retriever.setDataSource(context, uri)
      val rawWidth = retriever.intMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)
      val rawHeight = retriever.intMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)
      if (rawWidth <= 0 || rawHeight <= 0) {
        throw VideoProcessingError(VideoProcessingError.SOURCE, "No video track in $uri")
      }
      val rotation = retriever.intMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)
      val isSideways = rotation % 180 != 0
      val durationUs = retriever.intMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION) * 1000L
      val videoFormat = videoTrackFormat(context, uri)

      return VideoMetadata(
        uri = uri,
        durationUs = durationUs,
        width = if (isSideways) rawHeight else rawWidth,
        height = if (isSideways) rawWidth else rawHeight,
        rotation = rotation,
        frameRate = frameRate(retriever, videoFormat, durationUs),
        bitrate = retriever.intMetadata(MediaMetadataRetriever.METADATA_KEY_BITRATE),
        fileSize = fileSize(context, uri),
        hasAudio = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO) == "yes",
        videoCodec = videoFormat?.getString(MediaFormat.KEY_MIME) ?: "",
      )
    } catch (error: VideoProcessingError) {
      throw error
    } catch (error: Exception) {
      throw VideoProcessingError(VideoProcessingError.SOURCE, "Cannot read $uri: ${error.message}", error)
    } finally {
      retriever.release()
    }
  }

  private fun frameRate(retriever: MediaMetadataRetriever, format: MediaFormat?, durationUs: Long): Double {
    format?.declaredFrameRate()?.let { return it }
    val canCountFrames = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && durationUs > 0
    if (!canCountFrames) {
      return 0.0
    }
    val frameCount = retriever.intMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_FRAME_COUNT)
    return frameCount / (durationUs / 1_000_000.0)
  }

  private fun videoTrackFormat(context: Context, uri: Uri): MediaFormat? {
    val extractor = MediaExtractor()
    return try {
      extractor.setDataSource(context, uri, null)
      (0 until extractor.trackCount)
        .map { extractor.getTrackFormat(it) }
        .firstOrNull { it.getString(MediaFormat.KEY_MIME)?.startsWith("video/") == true }
    } catch (_: Exception) {
      null
    } finally {
      extractor.release()
    }
  }

  private fun fileSize(context: Context, uri: Uri): Long =
    try {
      context.contentResolver.openAssetFileDescriptor(uri, "r")?.use { it.length.coerceAtLeast(0) } ?: 0
    } catch (_: Exception) {
      0
    }

  /** Containers store the frame rate as either an int or a float, and getNumber() needs API 29. */
  private fun MediaFormat.declaredFrameRate(): Double? {
    if (!containsKey(MediaFormat.KEY_FRAME_RATE)) {
      return null
    }
    return try {
      getInteger(MediaFormat.KEY_FRAME_RATE).toDouble()
    } catch (_: ClassCastException) {
      getFloat(MediaFormat.KEY_FRAME_RATE).toDouble()
    }
  }

  private fun MediaMetadataRetriever.intMetadata(key: Int): Int =
    extractMetadata(key)?.toIntOrNull() ?: 0
}
