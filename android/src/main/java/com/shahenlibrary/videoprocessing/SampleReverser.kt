package com.shahenlibrary.videoprocessing

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMuxer
import java.io.File
import java.nio.ByteBuffer
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive

/**
 * Writes the video track of an all-keyframe file in reverse order. Every frame decodes on its
 * own, so samples are copied as-is with mirrored timestamps and nothing is re-encoded.
 */
object SampleReverser {
  suspend fun reverse(input: File, output: File) {
    val extractor = MediaExtractor()
    var muxer: MediaMuxer? = null
    try {
      extractor.setDataSource(input.absolutePath)
      val track = (0 until extractor.trackCount).firstOrNull {
        extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("video/") == true
      } ?: throw VideoProcessingError(VideoProcessingError.PROCESSING, "Intermediate file has no video track")
      extractor.selectTrack(track)
      val format = extractor.getTrackFormat(track)

      val sampleTimes = collectKeyframeTimes(extractor)
      val lastTimeUs = sampleTimes.last()
      val buffer = ByteBuffer.allocateDirect(maxSampleSize(format))
      val info = MediaCodec.BufferInfo()

      muxer = MediaMuxer(output.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
      if (format.containsKey(MediaFormat.KEY_ROTATION)) {
        muxer.setOrientationHint(format.getInteger(MediaFormat.KEY_ROTATION))
      }
      val outputTrack = muxer.addTrack(format)
      muxer.start()

      for (timeUs in sampleTimes.asReversed()) {
        currentCoroutineContext().ensureActive()
        extractor.seekTo(timeUs, MediaExtractor.SEEK_TO_CLOSEST_SYNC)
        val size = extractor.readSampleData(buffer, 0)
        info.set(0, size, lastTimeUs - timeUs, MediaCodec.BUFFER_FLAG_KEY_FRAME)
        muxer.writeSampleData(outputTrack, buffer, info)
      }
      muxer.stop()
    } finally {
      muxer?.release()
      extractor.release()
    }
  }

  private fun collectKeyframeTimes(extractor: MediaExtractor): List<Long> {
    val times = mutableListOf<Long>()
    while (extractor.sampleTime >= 0) {
      val isKeyframe = extractor.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0
      if (!isKeyframe) {
        throw VideoProcessingError(
          VideoProcessingError.PROCESSING,
          "This device's encoder cannot produce the all-keyframe video that reversing needs",
        )
      }
      times += extractor.sampleTime
      extractor.advance()
    }
    if (times.isEmpty()) {
      throw VideoProcessingError(VideoProcessingError.PROCESSING, "Intermediate file has no frames")
    }
    return times.sorted()
  }

  /** An encoded keyframe is never larger than the raw YUV frame it came from. */
  private fun maxSampleSize(format: MediaFormat): Int {
    val rawFrameSize = format.getInteger(MediaFormat.KEY_WIDTH) * format.getInteger(MediaFormat.KEY_HEIGHT) * 3 / 2
    val declared = if (format.containsKey(MediaFormat.KEY_MAX_INPUT_SIZE)) format.getInteger(MediaFormat.KEY_MAX_INPUT_SIZE) else 0
    return maxOf(declared, rawFrameSize + 65_536)
  }
}
