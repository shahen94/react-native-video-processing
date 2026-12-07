package com.shahenlibrary.videoprocessing

import android.content.Context
import android.net.Uri
import java.io.File

/**
 * Turns what JS sends into a [Uri] the platform media APIs can open. Remote URLs are downloaded
 * once per process, since MediaExtractor-based reversing and the Trimmer's repeated thumbnail
 * requests both need random access.
 */
class SourceResolver private constructor(private val context: Context) {
  private val downloader = Downloader(File(context.cacheDir, "rnvp-sources"))

  fun resolve(source: String): Uri {
    val uri = Uri.parse(source)
    return when (uri.scheme?.lowercase()) {
      "file", "content", "android.resource" -> uri
      "http", "https" -> Uri.fromFile(downloader.download(source))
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

  companion object {
    @Volatile
    private var instance: SourceResolver? = null

    /** One for the whole process, so the module and previews share downloads. */
    fun get(context: Context): SourceResolver =
      instance ?: synchronized(this) {
        instance ?: SourceResolver(context.applicationContext).also { instance = it }
      }
  }
}
