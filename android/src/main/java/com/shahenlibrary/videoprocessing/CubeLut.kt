package com.shahenlibrary.videoprocessing

import kotlin.math.min

/**
 * A 3D colour lookup table from an Adobe `.cube` file: [size]³ RGB triples in file order, with red
 * varying fastest, then green, then blue. Kept free of Android types so plain unit tests run it.
 */
class CubeLut(val size: Int, val values: FloatArray) {
  /** The RGB triple for lattice point ([red], [green], [blue]). */
  fun index(red: Int, green: Int, blue: Int): Int = (red + size * (green + size * blue)) * 3

  /** The same mapping on a [newSize]³ lattice, interpolated trilinearly. */
  fun resampled(newSize: Int): CubeLut {
    val resampled = CubeLut(newSize, FloatArray(newSize * newSize * newSize * 3))
    val scale = (size - 1f) / (newSize - 1)
    for (blue in 0 until newSize) {
      for (green in 0 until newSize) {
        for (red in 0 until newSize) {
          val start = resampled.index(red, green, blue)
          for (channel in 0 until 3) {
            resampled.values[start + channel] = interpolate(red * scale, green * scale, blue * scale, channel)
          }
        }
      }
    }
    return resampled
  }

  private fun interpolate(red: Float, green: Float, blue: Float, channel: Int): Float {
    val r = min(red.toInt(), size - 2)
    val g = min(green.toInt(), size - 2)
    val b = min(blue.toInt(), size - 2)
    fun alongRed(green: Int, blue: Int) =
      mix(values[index(r, green, blue) + channel], values[index(r + 1, green, blue) + channel], red - r)
    fun alongGreen(blue: Int) = mix(alongRed(g, blue), alongRed(g + 1, blue), green - g)
    return mix(alongGreen(b), alongGreen(b + 1), blue - b)
  }

  companion object {
    const val MAX_SIZE = 65

    fun parse(text: String, label: String): CubeLut {
      var size = 0
      var values = FloatArray(0)
      var count = 0
      text.removePrefix(BYTE_ORDER_MARK).lineSequence().forEach { rawLine ->
        val line = rawLine.substringBefore('#').trim()
        if (line.isEmpty()) {
          return@forEach
        }
        val parts = line.split(WHITESPACE)
        when (parts[0]) {
          "TITLE" -> Unit
          "LUT_1D_SIZE" -> throw invalid(label, "is a 1D LUT; only 3D LUTs are supported")
          "LUT_3D_SIZE" -> {
            size = parts.getOrNull(1)?.toIntOrNull() ?: throw invalid(label, "has an unreadable LUT_3D_SIZE")
            if (size !in 2..MAX_SIZE) {
              throw invalid(label, "has LUT_3D_SIZE $size; it must be between 2 and $MAX_SIZE")
            }
            values = FloatArray(size * size * size * 3)
          }
          "DOMAIN_MIN" -> requireDomain(parts, listOf(0f, 0f, 0f), label)
          "DOMAIN_MAX" -> requireDomain(parts, listOf(1f, 1f, 1f), label)
          "LUT_3D_INPUT_RANGE" -> requireDomain(parts, listOf(0f, 1f), label)
          else -> {
            val triple = parts.mapNotNull { it.toFloatOrNull() }
            val isTriple = triple.size == 3 && parts.size == 3
            if (!isTriple) {
              throw invalid(label, "has an unreadable line: $line")
            }
            if (size == 0) {
              throw invalid(label, "has colour values before LUT_3D_SIZE")
            }
            if (count == values.size) {
              throw invalid(label, "has more than $size³ colour values")
            }
            triple.forEach { values[count++] = it }
          }
        }
      }
      if (size == 0) {
        throw invalid(label, "has no LUT_3D_SIZE")
      }
      if (count != values.size) {
        throw invalid(label, "has ${count / 3} colour values; LUT_3D_SIZE $size needs ${values.size / 3}")
      }
      return CubeLut(size, values)
    }

    /** Lookups map the 0–1 range stored in video, so other input domains are rejected rather than rescaled. */
    private fun requireDomain(parts: List<String>, expected: List<Float>, label: String) {
      val bounds = parts.drop(1).map { it.toFloatOrNull() }
      if (bounds != expected) {
        throw invalid(label, "uses ${parts.joinToString(" ")}; only 0-1 domains are supported")
      }
    }

    private fun invalid(label: String, problem: String) = VideoProcessingError.invalidOptions("$label $problem")

    private val WHITESPACE = Regex("\\s+")
    private const val BYTE_ORDER_MARK = "\uFEFF"
  }
}

private fun mix(from: Float, to: Float, amount: Float): Float = from + (to - from) * amount
