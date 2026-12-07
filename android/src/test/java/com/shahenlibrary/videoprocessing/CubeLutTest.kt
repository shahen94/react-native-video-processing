package com.shahenlibrary.videoprocessing

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class CubeLutTest {
  @Test
  fun readsValuesInFileOrder() {
    val lut = CubeLut.parse(ROTATE, "lut")

    assertEquals(2, lut.size)
    val red = lut.index(1, 0, 0)
    assertArrayEquals(floatArrayOf(0f, 0f, 1f), lut.values.copyOfRange(red, red + 3), 0f)
    val green = lut.index(0, 1, 0)
    assertArrayEquals(floatArrayOf(1f, 0f, 0f), lut.values.copyOfRange(green, green + 3), 0f)
  }

  @Test
  fun skipsTitlesCommentsAndUnitDomains() {
    val text = "# made by hand\nTITLE \"rotate\"\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 1 1 1\n$ROTATE"

    assertEquals(2, CubeLut.parse(text, "lut").size)
  }

  @Test
  fun readsResolveInputRangesAndByteOrderMarks() {
    val text = "\uFEFF" + ROTATE.replace("SIZE 2", "SIZE 2\nLUT_3D_INPUT_RANGE 0.0 1.0")

    assertEquals(2, CubeLut.parse(text, "lut").size)
  }

  @Test
  fun resamplingKeepsTheMapping() {
    val lut = CubeLut.parse(ROTATE, "lut").resampled(65).resampled(64)

    assertEquals(64, lut.size)
    val start = lut.index(63, 21, 0)
    assertArrayEquals(floatArrayOf(21f / 63, 0f, 1f), lut.values.copyOfRange(start, start + 3), 1e-5f)
  }

  @Test
  fun rejectsMalformedFiles() {
    val cases = mapOf(
      "LUT_1D_SIZE 2\n0 0 0\n1 1 1" to "lut is a 1D LUT; only 3D LUTs are supported",
      "LUT_3D_SIZE 66" to "lut has LUT_3D_SIZE 66; it must be between 2 and 65",
      "0 0 0" to "lut has colour values before LUT_3D_SIZE",
      "LUT_3D_SIZE 2\n0 0 0" to "lut has 1 colour values; LUT_3D_SIZE 2 needs 8",
      "LUT_3D_SIZE 2\n0 0" to "lut has an unreadable line: 0 0",
      "DOMAIN_MAX 255 255 255\n$ROTATE" to "lut uses DOMAIN_MAX 255 255 255; only 0–1 domains are supported",
      "LUT_3D_INPUT_RANGE 0 255\n$ROTATE" to "lut uses LUT_3D_INPUT_RANGE 0 255; only 0–1 domains are supported",
    )
    cases.forEach { (text, message) ->
      val error = assertThrows(VideoProcessingError::class.java) { CubeLut.parse(text, "lut") }
      assertEquals(VideoProcessingError.INVALID_OPTIONS, error.code)
      assertEquals(message, error.message)
    }
  }

  private companion object {
    /** Maps (r, g, b) to (g, b, r). */
    const val ROTATE = """LUT_3D_SIZE 2
0 0 0
0 0 1
1 0 0
1 0 1
0 1 0
0 1 1
1 1 0
1 1 1
"""
  }
}
