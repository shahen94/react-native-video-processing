package com.shahenlibrary.videoprocessing

import android.content.Context
import android.opengl.GLES20
import androidx.annotation.OptIn
import androidx.media3.common.VideoFrameProcessingException
import androidx.media3.common.util.GlProgram
import androidx.media3.common.util.GlUtil
import androidx.media3.common.util.Size
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.BaseGlShaderProgram
import androidx.media3.effect.GlEffect
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap

/** One translated effect shader from JS (`toNativeShader`): GLSL ES 1.00 source plus its std140-packed parameters. */
@OptIn(UnstableApi::class)
class ShaderEffect(val id: String, private val glsl: String, private val params: FloatArray) : GlEffect {
  override fun toGlShaderProgram(context: Context, useHdr: Boolean): BaseGlShaderProgram =
    EffectShaderProgram(id, glsl, params, useHdr)

  companion object {
    private const val FORMAT_VERSION = 1

    fun list(array: ReadableArray?): List<ShaderEffect> =
      (0 until (array?.size() ?: 0)).map { index ->
        val label = "shaders[$index]"
        val map = array?.getMap(index) ?: throw VideoProcessingError.invalidOptions("$label is missing")
        parse(map, label)
      }

    private fun parse(map: ReadableMap, label: String): ShaderEffect {
      val format = if (map.hasKey("formatVersion")) map.getInt("formatVersion") else null
      if (format != FORMAT_VERSION) {
        throw VideoProcessingError.invalidOptions(
          "$label uses shader format ${format ?: "none"}; this version supports $FORMAT_VERSION",
        )
      }
      val id = map.getString("id")
      val glsl = map.getString("glsl")
      if (id == null || glsl == null) {
        throw VideoProcessingError.invalidOptions("$label is missing its id or GLSL source")
      }
      val params = map.getArray("params")?.let { values ->
        FloatArray(values.size()) { values.getDouble(it).toFloat() }
      } ?: FloatArray(0)
      return ShaderEffect(id, glsl, params)
    }
  }
}

/**
 * GlProgram binds every active uniform with a count of one, which would clobber the `Frame` and
 * `Params` vec4 arrays, so they're uploaded with glUniform4fv after its own binding.
 */
@OptIn(UnstableApi::class)
private class EffectShaderProgram(
  private val id: String,
  glsl: String,
  private val params: FloatArray,
  useHdr: Boolean,
) : BaseGlShaderProgram(/* useHighPrecisionColorComponents= */ useHdr, /* texturePoolCapacity= */ 1) {
  private val glProgram: GlProgram
  private var width = 0
  private var height = 0

  init {
    try {
      glProgram = GlProgram(VERTEX_SHADER, glsl)
    } catch (error: GlUtil.GlException) {
      throw VideoFrameProcessingException("Cannot compile shader $id: ${error.message}", error)
    }
    glProgram.setBufferAttribute(
      "aFramePosition",
      GlUtil.getNormalizedCoordinateBounds(),
      GlUtil.HOMOGENEOUS_COORDINATE_VECTOR_SIZE,
    )
  }

  override fun configure(inputWidth: Int, inputHeight: Int): Size {
    width = inputWidth
    height = inputHeight
    return Size(inputWidth, inputHeight)
  }

  override fun drawFrame(inputTexId: Int, presentationTimeUs: Long) {
    try {
      glProgram.use()
      glProgram.setSamplerTexIdUniform("uImage", inputTexId, /* texUnitIndex= */ 0)
      glProgram.bindAttributesAndUniforms()
      val frame = floatArrayOf(
        width.toFloat(), height.toFloat(), 1f / width, 1f / height,
        presentationTimeUs / 1_000_000f, TEXTURE_FLIP_Y, 0f, 0f,
      )
      uploadVec4Array("Frame", frame)
      uploadVec4Array("Params", params)
      GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, /* first= */ 0, /* count= */ 4)
      GlUtil.checkGlError()
    } catch (error: GlUtil.GlException) {
      throw VideoFrameProcessingException(error, presentationTimeUs)
    }
  }

  /** Shaders that don't read a block have it optimized away, so a missing location is fine. */
  private fun uploadVec4Array(name: String, values: FloatArray) {
    val location = glProgram.getUniformLocation(name)
    if (location == -1 || values.isEmpty()) {
      return
    }
    GLES20.glUniform4fv(location, values.size / 4, values, /* offset= */ 0)
  }

  override fun release() {
    super.release()
    try {
      glProgram.delete()
    } catch (error: GlUtil.GlException) {
      throw VideoFrameProcessingException(error)
    }
  }

  private companion object {
    /** GL textures store the bottom row first, while `uv` starts at the image's top left. */
    const val TEXTURE_FLIP_Y = 1f

    const val VERTEX_SHADER = """
      attribute vec4 aFramePosition;
      varying highp vec2 vUv;
      void main() {
        gl_Position = aFramePosition;
        vUv = vec2(aFramePosition.x * 0.5 + 0.5, 0.5 - aFramePosition.y * 0.5);
      }
    """
  }
}
