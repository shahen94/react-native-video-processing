package com.shahenlibrary.videoprocessing

import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.GlEffect
import com.facebook.react.bridge.ReadableMap

/** The stages from JS (`toNativeEffects`), in order: merged colour matrices and translated shaders. */
@OptIn(UnstableApi::class)
fun ReadableMap.frameEffects(): List<GlEffect> {
  val array = if (hasKey("effects") && !isNull("effects")) getArray("effects") else null
  return (0 until (array?.size() ?: 0)).map { index ->
    val label = "effects[$index]"
    val map = array?.getMap(index) ?: throw VideoProcessingError.invalidOptions("$label is missing")
    when (map.getString("type")) {
      "colorMatrix" -> ColorMatrixEffect(map.matrix(label))
      "shader" -> ShaderEffect.parse(map, label)
      else -> throw VideoProcessingError.invalidOptions("$label.type must be colorMatrix or shader")
    }
  }
}

private fun ReadableMap.matrix(label: String): FloatArray {
  val values = getArray("matrix")
  if (values == null || values.size() != 20) {
    throw VideoProcessingError.invalidOptions("$label.matrix must have 20 numbers")
  }
  return FloatArray(values.size()) { values.getDouble(it).toFloat() }
}
