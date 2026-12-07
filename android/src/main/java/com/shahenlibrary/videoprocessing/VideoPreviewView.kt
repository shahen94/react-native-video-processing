package com.shahenlibrary.videoprocessing

import android.graphics.Color
import android.view.TextureView
import android.widget.FrameLayout
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.SeekParameters
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.events.Event
import kotlin.math.roundToLong
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Plays one clip through the export's Media3 effects. Times count from the start of the trimmed clip. */
@OptIn(UnstableApi::class)
class VideoPreviewView(private val reactContext: ThemedReactContext) :
  FrameLayout(reactContext),
  LifecycleEventListener {

  var clip: ReadableMap? = null
    set(value) {
      field = value
      isEditChanged = true
    }
  var output: ReadableMap? = null
    set(value) {
      field = value
      isEditChanged = true
    }
  var isPaused = false
    set(value) {
      field = value
      updatePlayback()
    }
  var isMuted = false
    set(value) {
      field = value
      player.volume = if (value) 0f else 1f
    }
  var isLooping = false

  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
  private val sourceResolver = SourceResolver.get(reactContext)
  private val player = ExoPlayer.Builder(reactContext).setSeekParameters(SeekParameters.EXACT).build()
  private val luts = mutableMapOf<String, EffectStage>()
  private var isEditChanged = false
  private var isInForeground = true
  private var loadJob: Job? = null
  private var progressJob: Job? = null
  private var shown: ProcessPlan? = null
  private var redrawNudgeMs = 1L

  init {
    setBackgroundColor(Color.BLACK)
    val texture = TextureView(reactContext)
    addView(texture, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    player.setVideoTextureView(texture)
    player.addListener(PlayerListener())
    reactContext.addLifecycleEventListener(this)
  }

  fun applyEdit() {
    val clip = clip
    val output = output
    if (!isEditChanged || clip == null || output == null) {
      return
    }
    isEditChanged = false
    val previous = loadJob
    loadJob = scope.launch {
      // Waiting keeps edits in order, and lets one of them store a LUT for the next.
      previous?.join()
      try {
        show(plan(clip, output))
      } catch (error: CancellationException) {
        throw error
      } catch (error: VideoProcessingError) {
        emitError(error.code, error.message)
      } catch (error: Exception) {
        emitError(VideoProcessingError.PROCESSING, error.message)
      }
    }
  }

  fun seekTo(seconds: Double) {
    if (shown == null) {
      return
    }
    player.seekTo((seconds.coerceAtLeast(0.0) * 1000).roundToLong())
    updatePlayback()
    emitProgress()
  }

  fun release() {
    reactContext.removeLifecycleEventListener(this)
    scope.cancel()
    player.release()
  }

  override fun onHostResume() {
    isInForeground = true
    updatePlayback()
  }

  override fun onHostPause() {
    isInForeground = false
    updatePlayback()
  }

  override fun onHostDestroy() = Unit

  private suspend fun plan(clip: ReadableMap, output: ReadableMap): ProcessPlan {
    val request = ProcessPlanner.parseSegments(Arguments.createArray().apply { pushMap(clip) }).single()
    val outputRequest = ProcessPlanner.parseOutput(output)
    val known = shown?.segments?.single()?.takeIf { it.request.source == request.source }?.metadata
    return withContext(Dispatchers.IO) {
      val metadata = known ?: MediaProbe.read(context, sourceResolver.resolve(request.source))
      ensureActive()
      ProcessPlanner.plan(listOf(request to metadata), outputRequest.copy(effects = withLuts(outputRequest.effects)))
    }
  }

  /** Parsing a .cube file takes long enough to hold up a slider that changes another filter. */
  private fun withLuts(effects: List<EffectStage>): List<EffectStage> = effects.map { stage ->
    if (stage is EffectStage.Lut) {
      luts.getOrPut(stage.source) { listOf(stage).withLutsLoaded(context, sourceResolver).single() }
    } else {
      stage
    }
  }

  private fun show(plan: ProcessPlan) {
    val segment = plan.segments.single()
    val isSameClip = shown?.segments?.single() == segment
    val isAdjusted = isSameClip && shown?.effects?.adjustTo(plan.effects) == true
    if (isAdjusted) {
      redrawIfPaused()
      return
    }
    shown = plan
    player.setVideoEffects(plan.frameEffects(segment))
    if (isSameClip) {
      redrawIfPaused()
      return
    }
    // Media3 counts frame times from where playback was prepared, and shaders read them as `uTime`,
    // so a clip always has to be prepared at its start.
    player.setMediaItem(
      MediaItem.Builder()
        .setUri(segment.metadata.uri)
        .setClippingConfiguration(
          MediaItem.ClippingConfiguration.Builder()
            .setStartPositionUs(segment.startUs)
            .setEndPositionUs(segment.endUs)
            .build(),
        )
        .build(),
      /* resetPosition= */ true,
    )
    player.prepare()
    emit("topPreviewLoad") {
      putDouble("duration", segment.durationSeconds)
      putInt("width", plan.width)
      putInt("height", plan.height)
    }
    updatePlayback()
  }

  private fun updatePlayback() {
    val isPlaying = !isPaused && isInForeground
    if (isPlaying && player.playbackState == Player.STATE_ENDED) {
      player.seekTo(0)
    }
    player.playWhenReady = isPlaying
  }

  /** A paused player only draws again after a seek, and it ignores one to its current millisecond. */
  private fun redrawIfPaused() {
    if (player.playWhenReady) {
      return
    }
    player.seekTo((player.currentPosition + redrawNudgeMs).coerceAtLeast(0))
    redrawNudgeMs = -redrawNudgeMs
  }

  private fun emitProgress() {
    val segment = shown?.segments?.single() ?: return
    emit("topPreviewProgress") {
      putDouble("currentTime", (player.currentPosition / 1000.0).coerceIn(0.0, segment.durationSeconds))
      putDouble("duration", segment.durationSeconds)
    }
  }

  private fun emitError(code: String, message: String?) = emit("topPreviewError") {
    putString("code", code)
    putString("message", message ?: "Playback failed")
  }

  private fun emit(name: String, fill: WritableMap.() -> Unit = {}) {
    val surfaceId = UIManagerHelper.getSurfaceId(this)
    UIManagerHelper.getEventDispatcherForReactTag(reactContext, id)
      ?.dispatchEvent(PreviewEvent(surfaceId, id, name, Arguments.createMap().apply(fill)))
  }

  private inner class PlayerListener : Player.Listener {
    override fun onIsPlayingChanged(isPlaying: Boolean) {
      progressJob?.cancel()
      if (!isPlaying) {
        return
      }
      progressJob = scope.launch {
        while (true) {
          emitProgress()
          delay(PROGRESS_INTERVAL_MS)
        }
      }
    }

    override fun onPlaybackStateChanged(state: Int) {
      if (state != Player.STATE_ENDED) {
        return
      }
      if (isLooping) {
        // A repeat mode would keep counting `uTime` up instead of starting again at zero.
        player.seekTo(0)
      } else {
        emitProgress()
        emit("topPreviewEnd")
      }
    }

    override fun onPlayerError(error: PlaybackException) {
      emitError(VideoProcessingError.PROCESSING, "Playback failed: ${error.cause?.message ?: error.message}")
    }
  }

  private companion object {
    const val PROGRESS_INTERVAL_MS = 100L
  }
}

private val PlannedSegment.durationSeconds: Double get() = (endUs - startUs) / 1_000_000.0

private class PreviewEvent(surfaceId: Int, viewTag: Int, private val name: String, private val data: WritableMap) :
  Event<PreviewEvent>(surfaceId, viewTag) {
  override fun getEventName() = name

  override fun canCoalesce() = false

  override fun getEventData() = data
}
