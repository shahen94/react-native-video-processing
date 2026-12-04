package com.shahenlibrary.videoprocessing

import com.google.gson.JsonElement
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

/** Runs the cases in test/plan-cases.json, which the iOS tests run too. */
class PlanMathTest {
  private val cases: JsonObject = JsonParser.parseString(File(casesPath()).readText()).asJsonObject

  @Test
  fun outputSize() = forEachCase("outputSize") { case ->
    val (frameWidth, frameHeight) = case.ints("frame")
    val max = case.getAsJsonArray("max").map { it.intOrNull() }
    val expected = case.ints("expected")

    val (width, height) = PlanMath.outputSize(frameWidth, frameHeight, max[0], max[1])

    assertEquals(case.label(), expected, listOf(width, height))
  }

  @Test
  fun defaultBitrate() = forEachCase("defaultBitrate") { case ->
    val source = case.getAsJsonObject("source")
    val (outputWidth, outputHeight) = case.ints("output")

    val bitrate = PlanMath.defaultBitrate(
      sourceBitrate = source.get("bitrate").asDouble,
      sourceWidth = source.get("width").asInt,
      sourceHeight = source.get("height").asInt,
      sourceFrameRate = source.get("frameRate").asDouble,
      outputWidth = outputWidth,
      outputHeight = outputHeight,
    )

    assertEquals(case.label(), case.get("expected").asInt, bitrate)
  }

  @Test
  fun timeRange() = forEachCase("timeRange") { case ->
    val start = case.get("start").doubleOrNull()
    val end = case.get("end").doubleOrNull()
    val durationUs = (case.get("duration").asDouble * 1_000_000).toLong()
    val compute = { PlanMath.timeRangeUs("segments[0]", start, end, durationUs) }

    if (case.has("error")) {
      val error = assertThrows(case.label(), VideoProcessingError::class.java) { compute() }
      assertEquals(case.label(), case.get("error").asString, error.code)
    } else {
      val (startUs, endUs) = compute()
      val expected = case.getAsJsonArray("expected").map { it.asDouble }
      assertEquals(case.label(), expected, listOf(startUs / 1_000_000.0, endUs / 1_000_000.0))
    }
  }

  @Test
  fun crop() = forEachCase("crop") { case ->
    val (x, y, width, height) = case.ints("crop")
    val (frameWidth, frameHeight) = case.ints("frame")
    val check = { PlanMath.checkCrop("segments[0]", CropRect(x, y, width, height), frameWidth, frameHeight) }

    if (case.has("error")) {
      val error = assertThrows(case.label(), VideoProcessingError::class.java) { check() }
      assertEquals(case.label(), case.get("error").asString, error.code)
    } else {
      check()
    }
  }

  private fun forEachCase(group: String, assertCase: (JsonObject) -> Unit) {
    cases.getAsJsonArray(group).forEach { assertCase(it.asJsonObject) }
  }

  private fun JsonObject.label(): String = get("name").asString

  private fun JsonObject.ints(key: String): List<Int> = getAsJsonArray(key).map { it.asInt }

  private fun JsonElement.intOrNull(): Int? = if (isJsonNull) null else asInt

  private fun JsonElement.doubleOrNull(): Double? = if (isJsonNull) null else asDouble

  private fun casesPath(): String =
    System.getProperty("planCasesPath") ?: "../test/plan-cases.json"
}
