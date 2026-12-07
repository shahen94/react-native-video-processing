package com.shahenlibrary.videoprocessing

import android.content.Context
import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.Effect
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.Crop
import androidx.media3.effect.GaussianBlur
import androidx.media3.effect.GlEffect
import androidx.media3.effect.Presentation
import androidx.media3.effect.SingleColorLut
import com.facebook.react.bridge.ReadableMap
import kotlin.math.min
import kotlin.math.roundToInt

/** One stage from JS (`toNativeEffects`), in order. */
@OptIn(UnstableApi::class)
sealed interface EffectStage {
  class Gl(val effect: GlEffect) : EffectStage

  /** Standard deviation as a fraction of the frame's shorter side, so it needs the frame size. */
  class Blur(val radius: Double) : EffectStage

  /** Read with [withLutsLoaded] before building effects. */
  class Lut(val source: String, val label: String) : EffectStage
}

/** An effect whose values can change while its shader program runs, so a preview doesn't rebuild the pipeline. */
@OptIn(UnstableApi::class)
interface AdjustableEffect {
  /** Copies the values of `other`, or returns false if it isn't the same effect. */
  fun takeValuesFrom(other: GlEffect): Boolean
}

@OptIn(UnstableApi::class)
fun ReadableMap.effectStages(): List<EffectStage> {
  val array = if (hasKey("effects") && !isNull("effects")) getArray("effects") else null
  return (0 until (array?.size() ?: 0)).map { index ->
    val label = "effects[$index]"
    val map = array?.getMap(index) ?: throw VideoProcessingError.invalidOptions("$label is missing")
    when (map.getString("type")) {
      "colorMatrix" -> EffectStage.Gl(ColorMatrixEffect(map.matrix(label)))
      "shader" -> EffectStage.Gl(ShaderEffect.parse(map, label))
      "blur" -> EffectStage.Blur(map.getDouble("radius"))
      "lut" -> EffectStage.Lut(
        map.getString("source") ?: throw VideoProcessingError.invalidOptions("$label.source is missing"),
        label,
      )
      else -> throw VideoProcessingError.invalidOptions("$label.type must be colorMatrix, shader, blur or lut")
    }
  }
}

/** Reads and parses each LUT file. Blocks on file I/O, so call it off the main thread. */
@OptIn(UnstableApi::class)
fun List<EffectStage>.withLutsLoaded(context: Context, sourceResolver: SourceResolver): List<EffectStage> =
  map { stage ->
    if (stage !is EffectStage.Lut) {
      return@map stage
    }
    val text = readLut(context, sourceResolver.resolve(stage.source), stage.source)
    EffectStage.Gl(CubeLut.parse(text, stage.label).toSingleColorLut())
  }

/** The Media3 effects for a frame of this size, which the blur's radius is relative to. */
@OptIn(UnstableApi::class)
fun List<EffectStage>.glEffects(frameWidth: Int, frameHeight: Int): List<GlEffect> =
  map { stage ->
    when (stage) {
      is EffectStage.Gl -> stage.effect
      is EffectStage.Blur -> GaussianBlur(
        (stage.radius * min(frameWidth, frameHeight)).toFloat(),
        BLUR_STANDARD_DEVIATIONS,
      )
      is EffectStage.Lut -> throw IllegalStateException("LUT ${stage.source} was not loaded")
    }
  }

/** Crop, then the filters, then fitting into the output size. */
@OptIn(UnstableApi::class)
fun ProcessPlan.frameEffects(segment: PlannedSegment): List<Effect> {
  val crop = segment.request.crop?.let { toNdcCrop(it, segment.metadata.width, segment.metadata.height) }
  return listOfNotNull(crop) + effects.glEffects(segment.frameWidth, segment.frameHeight) + presentation()
}

@OptIn(UnstableApi::class)
fun ProcessPlan.presentation(): Presentation =
  Presentation.createForWidthAndHeight(width, height, Presentation.LAYOUT_SCALE_TO_FIT)

/** Gives running effects the values of `next`. Returns false if they need to be replaced instead. */
@OptIn(UnstableApi::class)
fun List<EffectStage>.adjustTo(next: List<EffectStage>): Boolean =
  size == next.size && zip(next).all { (current, new) -> current.adjustTo(new) }

@OptIn(UnstableApi::class)
private fun EffectStage.adjustTo(next: EffectStage): Boolean = when {
  this === next -> true
  this is EffectStage.Gl && next is EffectStage.Gl -> (effect as? AdjustableEffect)?.takeValuesFrom(next.effect) == true
  this is EffectStage.Blur && next is EffectStage.Blur -> radius == next.radius
  else -> false
}

/** Media3 crops in normalized device coordinates: -1..1 with the origin at the centre and y pointing up. */
@OptIn(UnstableApi::class)
private fun toNdcCrop(rect: CropRect, frameWidth: Int, frameHeight: Int): Crop {
  val left = rect.x * 2f / frameWidth - 1f
  val right = (rect.x + rect.width) * 2f / frameWidth - 1f
  val top = 1f - rect.y * 2f / frameHeight
  val bottom = 1f - (rect.y + rect.height) * 2f / frameHeight
  return Crop(left, right, bottom, top)
}

/** The single colour matrix a list holds when that's all it holds, which a Bitmap filter can apply. */
@OptIn(UnstableApi::class)
fun List<EffectStage>.onlyColorMatrix(): ColorMatrixEffect? =
  (singleOrNull() as? EffectStage.Gl)?.effect as? ColorMatrixEffect

/** Media3 truncates at 2 standard deviations by default; 3 matches Core Image's falloff on iOS. */
private const val BLUR_STANDARD_DEVIATIONS = 3f

/** Media3 stores a LUT as a size × size² texture, and 4096 is the largest side many GPUs support. */
private const val MAX_TEXTURE_LUT_SIZE = 64

private fun readLut(context: Context, uri: Uri, source: String): String {
  val text = try {
    context.contentResolver.openInputStream(uri)?.use { it.reader().readText() }
  } catch (error: Exception) {
    throw VideoProcessingError(VideoProcessingError.SOURCE, "Cannot read the LUT at $source", error)
  }
  return text ?: throw VideoProcessingError(VideoProcessingError.SOURCE, "Cannot read the LUT at $source")
}

@OptIn(UnstableApi::class)
private fun CubeLut.toSingleColorLut(): SingleColorLut {
  if (size > MAX_TEXTURE_LUT_SIZE) {
    return resampled(MAX_TEXTURE_LUT_SIZE).toSingleColorLut()
  }
  val cube = Array(size) { red ->
    Array(size) { green ->
      IntArray(size) { blue -> argb(index(red, green, blue)) }
    }
  }
  return SingleColorLut.createFromCube(cube)
}

private fun CubeLut.argb(index: Int): Int {
  fun channel(offset: Int) = (values[index + offset] * 255).roundToInt().coerceIn(0, 255)
  return (0xFF shl 24) or (channel(0) shl 16) or (channel(1) shl 8) or channel(2)
}

private fun ReadableMap.matrix(label: String): FloatArray {
  val values = getArray("matrix")?.takeIf { it.size() == 20 }
    ?: throw VideoProcessingError.invalidOptions("$label.matrix must have 20 numbers")
  return FloatArray(values.size()) { values.getDouble(it).toFloat() }
}
