package com.shahenlibrary.videoprocessing

/**
 * A 3D colour lookup table from an Adobe `.cube` file: [size]³ RGB triples in file order, with red
 * varying fastest, then green, then blue. Kept free of Android types so plain unit tests run it.
 */
class CubeLut(val size: Int, val values: FloatArray) {
  /** The RGB triple for lattice point ([red], [green], [blue]). */
  fun index(red: Int, green: Int, blue: Int): Int = (red + size * (green + size * blue)) * 3

  companion object {
    const val MAX_SIZE = 64

    fun parse(text: String, label: String): CubeLut {
      var size = 0
      var values = FloatArray(0)
      var count = 0
      text.lineSequence().forEach { rawLine ->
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
          "DOMAIN_MIN" -> requireDomain(parts, 0f, label)
          "DOMAIN_MAX" -> requireDomain(parts, 1f, label)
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
    private fun requireDomain(parts: List<String>, expected: Float, label: String) {
      val bounds = parts.drop(1).map { it.toFloatOrNull() }
      val isExpected = bounds.size == 3 && bounds.all { it == expected }
      if (!isExpected) {
        throw invalid(label, "uses ${parts[0]} ${parts.drop(1).joinToString(" ")}; only 0–1 domains are supported")
      }
    }

    private fun invalid(label: String, problem: String) = VideoProcessingError.invalidOptions("$label $problem")

    private val WHITESPACE = Regex("\\s+")
  }
}
