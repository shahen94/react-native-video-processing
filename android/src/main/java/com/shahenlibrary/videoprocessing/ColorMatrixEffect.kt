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

/**
 * Applies the 4x5 row-major colour matrix from JS (`filterMatrix`) to the RGB channels. Custom
 * shader programs receive SDR frames gamma-encoded, as stored, which is the space the matrix is
 * defined in; Media3's own RgbMatrix works in linear light, so it isn't used here.
 */
@OptIn(UnstableApi::class)
class ColorMatrixEffect(matrix: FloatArray) : GlEffect, AdjustableEffect {
  @Volatile
  private var matrix: FloatArray = matrix

  init {
    require(matrix.size == 20) { "A colour matrix has 20 values, got ${matrix.size}" }
  }

  override fun toGlShaderProgram(context: Context, useHdr: Boolean): BaseGlShaderProgram =
    ColorMatrixShaderProgram(useHdr, this)

  override fun takeValuesFrom(other: GlEffect): Boolean {
    if (other !is ColorMatrixEffect) {
      return false
    }
    matrix = other.matrix
    return true
  }

  /** GLSL matrices are column-major. */
  fun rgbMatrixColumnMajor(): FloatArray =
    matrix.let { values -> FloatArray(9) { index -> values[(index % 3) * 5 + index / 3] } }

  fun rgbOffset(): FloatArray = matrix.let { floatArrayOf(it[4], it[9], it[14]) }

  fun toAndroidColorMatrix(): android.graphics.ColorMatrix {
    val scaled = matrix.copyOf()
    for (row in 0 until 4) {
      scaled[row * 5 + 4] *= 255f
    }
    return android.graphics.ColorMatrix(scaled)
  }
}

@OptIn(UnstableApi::class)
private class ColorMatrixShaderProgram(
  useHdr: Boolean,
  private val effect: ColorMatrixEffect,
) : BaseGlShaderProgram(/* useHighPrecisionColorComponents= */ useHdr, /* texturePoolCapacity= */ 1) {
  private val glProgram: GlProgram

  init {
    try {
      glProgram = GlProgram(VERTEX_SHADER, FRAGMENT_SHADER)
    } catch (error: GlUtil.GlException) {
      throw VideoFrameProcessingException(error)
    }
    glProgram.setBufferAttribute(
      "aFramePosition",
      GlUtil.getNormalizedCoordinateBounds(),
      GlUtil.HOMOGENEOUS_COORDINATE_VECTOR_SIZE,
    )
  }

  override fun configure(inputWidth: Int, inputHeight: Int): Size = Size(inputWidth, inputHeight)

  override fun drawFrame(inputTexId: Int, presentationTimeUs: Long) {
    try {
      glProgram.use()
      glProgram.setSamplerTexIdUniform("uTexSampler", inputTexId, /* texUnitIndex= */ 0)
      glProgram.setFloatsUniform("uRgbMatrix", effect.rgbMatrixColumnMajor())
      glProgram.setFloatsUniform("uRgbOffset", effect.rgbOffset())
      glProgram.bindAttributesAndUniforms()
      GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, /* first= */ 0, /* count= */ 4)
    } catch (error: GlUtil.GlException) {
      throw VideoFrameProcessingException(error, presentationTimeUs)
    }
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
    const val VERTEX_SHADER = """
      attribute vec4 aFramePosition;
      varying vec2 vTexSamplingCoord;
      void main() {
        gl_Position = aFramePosition;
        vTexSamplingCoord = aFramePosition.xy * 0.5 + 0.5;
      }
    """

    const val FRAGMENT_SHADER = """
      #ifdef GL_FRAGMENT_PRECISION_HIGH
      precision highp float;
      #else
      precision mediump float;
      #endif
      uniform sampler2D uTexSampler;
      uniform mat3 uRgbMatrix;
      uniform vec3 uRgbOffset;
      varying vec2 vTexSamplingCoord;
      void main() {
        vec4 color = texture2D(uTexSampler, vTexSamplingCoord);
        gl_FragColor = vec4(clamp(uRgbMatrix * color.rgb + uRgbOffset, 0.0, 1.0), color.a);
      }
    """
  }
}
