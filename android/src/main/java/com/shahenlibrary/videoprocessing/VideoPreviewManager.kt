package com.shahenlibrary.videoprocessing

import com.facebook.react.bridge.Dynamic
import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.viewmanagers.VideoProcessingPreviewManagerDelegate
import com.facebook.react.viewmanagers.VideoProcessingPreviewManagerInterface

@ReactModule(name = VideoPreviewManager.NAME)
class VideoPreviewManager :
  SimpleViewManager<VideoPreviewView>(),
  VideoProcessingPreviewManagerInterface<VideoPreviewView> {

  private val delegate = VideoProcessingPreviewManagerDelegate(this)

  override fun getName() = NAME

  override fun getDelegate() = delegate

  override fun createViewInstance(context: ThemedReactContext) = VideoPreviewView(context)

  override fun setClip(view: VideoPreviewView, value: Dynamic) {
    view.clip = value.asMap()
  }

  override fun setOutput(view: VideoPreviewView, value: Dynamic) {
    view.output = value.asMap()
  }

  override fun setPaused(view: VideoPreviewView, value: Boolean) {
    view.isPaused = value
  }

  override fun setMuted(view: VideoPreviewView, value: Boolean) {
    view.isMuted = value
  }

  override fun setLoop(view: VideoPreviewView, value: Boolean) {
    view.isLooping = value
  }

  override fun seek(view: VideoPreviewView, time: Double) = view.seekTo(time)

  override fun onAfterUpdateTransaction(view: VideoPreviewView) {
    super.onAfterUpdateTransaction(view)
    view.applyEdit()
  }

  override fun onDropViewInstance(view: VideoPreviewView) {
    view.release()
    super.onDropViewInstance(view)
  }

  companion object {
    const val NAME = "VideoProcessingPreview"
  }
}
