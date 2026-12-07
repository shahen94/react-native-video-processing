package com.shahenlibrary.videoprocessing

import android.graphics.Bitmap
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@OptIn(UnstableApi::class)
class VideoProcessingModule(reactContext: ReactApplicationContext) :
  NativeVideoProcessingSpec(reactContext) {

  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
  private val jobs = ConcurrentHashMap<String, Job>()
  private val sourceResolver = SourceResolver.get(reactContext)
  private val processor = VideoProcessor(reactContext, sourceResolver)

  override fun getVideoInfo(source: String, promise: Promise) {
    settle(promise) {
      val metadata = withContext(Dispatchers.IO) { MediaProbe.read(reactApplicationContext, sourceResolver.resolve(source)) }
      metadata.toWritableMap(source)
    }
  }

  override fun getThumbnails(source: String, times: ReadableArray, options: ReadableMap, promise: Promise) {
    settle(promise) {
      val thumbnails = withContext(Dispatchers.IO) {
        val thumbnailOptions = parseThumbnailOptions(options)
        ThumbnailGenerator.generate(
          reactApplicationContext,
          sourceResolver.resolve(source),
          (0 until times.size()).map(times::getDouble),
          thumbnailOptions.copy(effects = thumbnailOptions.effects.withLutsLoaded(reactApplicationContext, sourceResolver)),
        )
      }
      Arguments.createArray().apply {
        thumbnails.forEach { thumbnail ->
          pushMap(
            Arguments.createMap().apply {
              putString("uri", thumbnail.uri)
              putDouble("time", thumbnail.time)
              putInt("width", thumbnail.width)
              putInt("height", thumbnail.height)
            },
          )
        }
      }
    }
  }

  override fun process(jobId: String, segments: ReadableArray, output: ReadableMap, promise: Promise) {
    val job = settle(promise) {
      val file = processor.process(
        ProcessPlanner.parseSegments(segments),
        ProcessPlanner.parseOutput(output),
      ) { progress -> emitProgress(jobId, progress) }
      Arguments.createMap().apply { putString("uri", "file://${file.absolutePath}") }
    }
    jobs[jobId] = job
    job.invokeOnCompletion { jobs.remove(jobId) }
  }

  override fun cancel(jobId: String) {
    jobs[jobId]?.cancel()
  }

  override fun invalidate() {
    scope.cancel()
    super.invalidate()
  }

  // UNDISPATCHED so the body always starts: cancel() can arrive before a dispatched coroutine runs,
  // which would skip the try/catch and leave the JS promise pending forever.
  private fun settle(promise: Promise, block: suspend () -> Any?): Job =
    scope.launch(start = CoroutineStart.UNDISPATCHED) {
      try {
        promise.resolve(block())
      } catch (error: VideoProcessingError) {
        promise.reject(error.code, error.message, error)
      } catch (_: CancellationException) {
        promise.reject(VideoProcessingError.CANCELLED, "The job was cancelled")
      } catch (error: Exception) {
        promise.reject(VideoProcessingError.PROCESSING, error.message ?: error.toString(), error)
      }
    }

  private fun emitProgress(jobId: String, progress: Double) {
    emitOnProgress(
      Arguments.createMap().apply {
        putString("jobId", jobId)
        putDouble("progress", progress.coerceIn(0.0, 1.0))
      },
    )
  }

  private fun parseThumbnailOptions(options: ReadableMap) = ThumbnailOptions(
    maxWidth = options.takeIf { it.hasKey("maxWidth") }?.getInt("maxWidth"),
    maxHeight = options.takeIf { it.hasKey("maxHeight") }?.getInt("maxHeight"),
    format = if (options.getString("format") == "png") Bitmap.CompressFormat.PNG else Bitmap.CompressFormat.JPEG,
    quality = if (options.hasKey("quality")) options.getDouble("quality") else 0.8,
    effects = options.effectStages(),
  )

  private fun VideoMetadata.toWritableMap(source: String): WritableMap =
    Arguments.createMap().apply {
      putString("uri", source)
      putDouble("duration", durationUs / 1_000_000.0)
      putInt("width", width)
      putInt("height", height)
      putInt("rotation", rotation)
      putDouble("frameRate", frameRate)
      putDouble("bitrate", bitrate.toDouble())
      putDouble("fileSize", fileSize.toDouble())
      putBoolean("hasAudio", hasAudio)
      putString("videoCodec", videoCodec)
    }

  companion object {
    const val NAME = NativeVideoProcessingSpec.NAME
  }
}
