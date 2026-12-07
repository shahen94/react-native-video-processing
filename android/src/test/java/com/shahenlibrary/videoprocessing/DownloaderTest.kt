package com.shahenlibrary.videoprocessing

import java.io.File
import java.net.ServerSocket
import java.util.concurrent.Callable
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class DownloaderTest {
  @get:Rule val folder = TemporaryFolder()

  private val requests = AtomicInteger()
  private val release = CountDownLatch(1)
  private val body = ByteArray(300_000) { (it % 251).toByte() }
  @Volatile private var status = "200 OK"
  private val server = ServerSocket(0).also { serve(it) }
  private val url = "http://127.0.0.1:${server.localPort}/clips/clip.mp4?token=a.b"

  @After
  fun stopServer() = server.close()

  @Test
  fun parallelCallersShareOneDownload() {
    val downloader = Downloader(folder.root)

    val files = inParallel(8) { downloader.download(url) }

    assertEquals(1, requests.get())
    assertEquals(1, files.toSet().size)
    assertArrayEquals(body, files.first().readBytes())
    assertEquals("mp4", files.first().extension)
    assertEquals(listOf(files.first()), folder.root.listFiles()!!.toList())
  }

  @Test
  fun laterCallersGetTheStoredFile() {
    release.countDown()
    val downloader = Downloader(folder.root)

    assertEquals(downloader.download(url), downloader.download(url))
    assertEquals(1, requests.get())
  }

  @Test
  fun downloadsAgainWhenTheFileWasDeleted() {
    release.countDown()
    val downloader = Downloader(folder.root)

    downloader.download(url).delete()

    assertArrayEquals(body, downloader.download(url).readBytes())
    assertEquals(2, requests.get())
  }

  @Test
  fun parallelCallersShareAFailureAndTheNextCallRetries() {
    status = "503 Unavailable"
    val downloader = Downloader(folder.root)

    val codes = inParallel(4) {
      assertThrows(VideoProcessingError::class.java) { downloader.download(url) }.code
    }

    assertEquals(List(4) { VideoProcessingError.SOURCE }, codes)
    assertEquals(1, requests.get())
    assertEquals(emptyList<File>(), folder.root.listFiles()!!.toList())

    status = "200 OK"
    assertArrayEquals(body, downloader.download(url).readBytes())
  }

  /** Holds the server's reply back until every caller has had time to ask for the file. */
  private fun <T> inParallel(count: Int, work: () -> T): List<T> {
    val pool = Executors.newFixedThreadPool(count)
    try {
      val results = List(count) { pool.submit(Callable(work)) }
      Thread.sleep(300)
      release.countDown()
      return results.map { it.get() }
    } finally {
      pool.shutdownNow()
    }
  }

  private fun serve(socket: ServerSocket) = thread(isDaemon = true) {
    while (!socket.isClosed) {
      val client = runCatching { socket.accept() }.getOrNull() ?: break
      thread(isDaemon = true) {
        client.use {
          val reader = it.getInputStream().bufferedReader()
          while (!reader.readLine().isNullOrEmpty()) Unit
          requests.incrementAndGet()
          release.await()
          val output = it.getOutputStream()
          output.write("HTTP/1.1 $status\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n".toByteArray())
          output.write(body)
          output.flush()
        }
      }
    }
  }
}
