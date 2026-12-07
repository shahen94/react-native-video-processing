package com.shahenlibrary.videoprocessing

import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutionException
import java.util.concurrent.FutureTask

/** Downloads each URL once per process. Callers asking for a URL that's already downloading share that download. */
class Downloader(private val directory: File) {
  private val finished = ConcurrentHashMap<String, File>()
  private val active = ConcurrentHashMap<String, FutureTask<File>>()

  fun download(url: String): File {
    val own = FutureTask { cached(url) ?: fetch(url).also { finished[url] = it } }
    val running = active.putIfAbsent(url, own)
    if (running == null) {
      try {
        own.run()
      } finally {
        active.remove(url, own)
      }
    }
    try {
      return (running ?: own).get()
    } catch (error: ExecutionException) {
      throw error.cause ?: error
    }
  }

  private fun cached(url: String): File? = finished[url]?.takeIf { it.exists() }

  private fun fetch(url: String): File {
    var partial: File? = null
    var connection: HttpURLConnection? = null
    try {
      directory.mkdirs()
      val target = File(directory, sha1(url) + extensionOf(url))
      partial = File.createTempFile(target.name, ".part", directory)
      connection = URL(url).openConnection() as HttpURLConnection
      connection.connectTimeout = 15_000
      connection.readTimeout = 30_000
      if (connection.responseCode !in 200..299) {
        throw VideoProcessingError(
          VideoProcessingError.SOURCE,
          "Downloading $url failed with HTTP ${connection.responseCode}",
        )
      }
      connection.inputStream.use { input -> partial.outputStream().use { input.copyTo(it) } }
      if (!partial.renameTo(target)) {
        throw VideoProcessingError(VideoProcessingError.SOURCE, "Could not store download of $url")
      }
      return target
    } catch (error: VideoProcessingError) {
      throw error
    } catch (error: Exception) {
      throw VideoProcessingError(VideoProcessingError.SOURCE, "Downloading $url failed: ${error.message}", error)
    } finally {
      connection?.disconnect()
      partial?.delete()
    }
  }

  private fun extensionOf(url: String): String {
    val name = URL(url).path.substringAfterLast('/')
    val dot = name.lastIndexOf('.')
    return if (dot >= 0) name.substring(dot) else ".mp4"
  }

  private fun sha1(value: String): String =
    MessageDigest.getInstance("SHA-1").digest(value.toByteArray()).joinToString("") { "%02x".format(it) }
}
