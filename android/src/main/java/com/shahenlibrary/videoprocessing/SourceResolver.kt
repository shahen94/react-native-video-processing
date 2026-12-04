package com.shahenlibrary.videoprocessing

import android.content.Context
import android.net.Uri
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap

/**
 * Turns what JS sends into a [Uri] the platform media APIs can open. Remote URLs are downloaded
 * once per process, since MediaExtractor-based reversing and the Trimmer's repeated thumbnail
 * requests both need random access.
 */
class SourceResolver(private val context: Context) {
  private val downloads = ConcurrentHashMap<String, File>()

  fun resolve(source: String): Uri {
    val uri = Uri.parse(source)
    return when (uri.scheme?.lowercase()) {
      "file", "content", "android.resource" -> uri
      "http", "https" -> Uri.fromFile(download(source))
      null -> resolveSchemeless(source)
      else -> throw VideoProcessingError(VideoProcessingError.SOURCE, "Unsupported source scheme: $source")
    }
  }

  private fun resolveSchemeless(source: String): Uri {
    if (source.startsWith("/")) {
      return Uri.fromFile(File(source))
    }
    // Release builds resolve require()d assets to a bare res/raw resource name.
    val resourceId = context.resources.getIdentifier(source, "raw", context.packageName)
    if (resourceId == 0) {
      throw VideoProcessingError(VideoProcessingError.SOURCE, "No file or raw resource named $source")
    }
    return Uri.parse("android.resource://${context.packageName}/$resourceId")
  }

  private fun download(url: String): File {
    downloads[url]?.takeIf { it.exists() }?.let { return it }

    val directory = File(context.cacheDir, "rnvp-sources").apply { mkdirs() }
    val target = File(directory, sha1(url) + extensionOf(url))
    val partial = File(directory, target.name + ".part")
    val connection = URL(url).openConnection() as HttpURLConnection
    try {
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
    } catch (error: VideoProcessingError) {
      throw error
    } catch (error: Exception) {
      throw VideoProcessingError(VideoProcessingError.SOURCE, "Downloading $url failed: ${error.message}", error)
    } finally {
      connection.disconnect()
      partial.delete()
    }
    downloads[url] = target
    return target
  }

  private fun extensionOf(url: String): String {
    val path = Uri.parse(url).lastPathSegment ?: return ".mp4"
    val dot = path.lastIndexOf('.')
    return if (dot >= 0) path.substring(dot) else ".mp4"
  }

  private fun sha1(value: String): String =
    MessageDigest.getInstance("SHA-1").digest(value.toByteArray()).joinToString("") { "%02x".format(it) }
}
