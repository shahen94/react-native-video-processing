package com.shahenlibrary.videoprocessing

import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

@OptIn(UnstableApi::class)
class AdjustEffectsTest {
  @Test
  fun copiesNewParametersIntoTheRunningShader() {
    val running = ShaderEffect("glitch", "source", floatArrayOf(0.2f, 0f, 0f, 0f))
    val next = ShaderEffect("glitch", "source", floatArrayOf(0.9f, 0f, 0f, 0f))

    assertTrue(listOf(EffectStage.Gl(running)).adjustTo(listOf(EffectStage.Gl(next))))
    assertArrayEquals(floatArrayOf(0.9f, 0f, 0f, 0f), running.params, 0f)
  }

  @Test
  fun copiesANewColourMatrix() {
    val running = ColorMatrixEffect(FloatArray(20))
    val next = ColorMatrixEffect(FloatArray(20) { it.toFloat() })

    assertTrue(listOf(EffectStage.Gl(running)).adjustTo(listOf(EffectStage.Gl(next))))
    assertArrayEquals(floatArrayOf(4f, 9f, 14f), running.rgbOffset(), 0f)
  }

  @Test
  fun asksForAReplacementWhenTheEffectsThemselvesChange() {
    val shader = EffectStage.Gl(ShaderEffect("a", "source a", FloatArray(4)))
    val otherShader = EffectStage.Gl(ShaderEffect("b", "source b", FloatArray(4)))
    val matrix = EffectStage.Gl(ColorMatrixEffect(FloatArray(20)))

    assertFalse(listOf(shader).adjustTo(listOf(otherShader)))
    assertFalse(listOf(shader).adjustTo(listOf(matrix)))
    assertFalse(listOf(shader).adjustTo(listOf(shader, matrix)))
    assertFalse(listOf(EffectStage.Blur(0.01)).adjustTo(listOf(EffectStage.Blur(0.02))))
    assertTrue(listOf(EffectStage.Blur(0.01), shader).adjustTo(listOf(EffectStage.Blur(0.01), shader)))
  }
}
