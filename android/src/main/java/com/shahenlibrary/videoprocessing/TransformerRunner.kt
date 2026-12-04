package com.shahenlibrary.videoprocessing

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.media3.common.MimeTypes
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.ProgressHolder
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import java.io.File
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

@OptIn(UnstableApi::class)
object TransformerRunner {
  private const val PROGRESS_INTERVAL_MS = 200L

  /** Runs one export on the main looper, which Transformer requires for all its calls. */
  suspend fun export(
    context: Context,
    composition: Composition,
    output: File,
    encoderSettings: VideoEncoderSettings,
    onProgress: (Double) -> Unit,
  ) = withContext(Dispatchers.Main) {
    suspendCancellableCoroutine { continuation ->
      val handler = Handler(Looper.getMainLooper())
      val progressHolder = ProgressHolder()
      lateinit var pollProgress: Runnable

      val transformer = Transformer.Builder(context)
        .setVideoMimeType(MimeTypes.VIDEO_H264)
        .setAudioMimeType(MimeTypes.AUDIO_AAC)
        .setEncoderFactory(
          DefaultEncoderFactory.Builder(context)
            .setRequestedVideoEncoderSettings(encoderSettings)
            .build(),
        )
        .addListener(object : Transformer.Listener {
          override fun onCompleted(composition: Composition, exportResult: ExportResult) {
            handler.removeCallbacks(pollProgress)
            onProgress(1.0)
            continuation.resume(Unit)
          }

          override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) {
            handler.removeCallbacks(pollProgress)
            continuation.resumeWithException(
              VideoProcessingError(
                VideoProcessingError.PROCESSING,
                "Export failed (${exportException.errorCodeName}): ${exportException.message}",
                exportException,
              ),
            )
          }
        })
        .build()

      pollProgress = Runnable {
        if (transformer.getProgress(progressHolder) == Transformer.PROGRESS_STATE_AVAILABLE) {
          onProgress(progressHolder.progress / 100.0)
        }
        handler.postDelayed(pollProgress, PROGRESS_INTERVAL_MS)
      }

      continuation.invokeOnCancellation {
        handler.post {
          handler.removeCallbacks(pollProgress)
          transformer.cancel()
        }
      }

      transformer.start(composition, output.absolutePath)
      handler.post(pollProgress)
    }
  }
}
