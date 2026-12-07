import CryptoKit
import Foundation

/// Turns what JS sends into a local file URL. Remote URLs are downloaded once per process because
/// AVAssetReader cannot read over the network.
final class SourceResolver {
  static let shared = SourceResolver()

  private let session: URLSession
  private let lock = NSLock()
  private var downloads: [String: URL] = [:]
  private let activeDownloads = SharedTasks<URL>()

  init(session: URLSession = .shared) {
    self.session = session
  }

  func resolve(_ source: String) async throws -> URL {
    if source.hasPrefix("/") {
      return URL(fileURLWithPath: source)
    }
    guard let url = URL(string: source), let scheme = url.scheme?.lowercased() else {
      throw VideoProcessingError.source("Not a valid URI: \(source)")
    }
    switch scheme {
    case "file":
      return url
    case "http", "https":
      return try await download(url)
    default:
      throw VideoProcessingError.source("Unsupported source scheme '\(scheme)'. Pass a file:// or http(s):// URI.")
    }
  }

  private func download(_ url: URL) async throws -> URL {
    let key = url.absoluteString
    return try await activeDownloads.value(for: key) { [self] in
      if let cached = cachedDownload(for: key) {
        return cached
      }
      let target = try await fetch(url)
      lock.withLock { downloads[key] = target }
      return target
    }
  }

  private func fetch(_ url: URL) async throws -> URL {
    let key = url.absoluteString
    let directory = try cacheDirectory("rnvp-sources")
    let fileExtension = url.pathExtension.isEmpty ? "mp4" : url.pathExtension
    let target = directory.appendingPathComponent("\(sha1(key)).\(fileExtension)")
    do {
      let (temporary, response) = try await session.download(from: url)
      if let status = (response as? HTTPURLResponse)?.statusCode, !(200..<300).contains(status) {
        throw VideoProcessingError.source("Downloading \(key) failed with HTTP \(status)")
      }
      // rename() replaces an older copy atomically, so a job still reading that copy isn't disturbed.
      guard rename(temporary.path, target.path) == 0 else {
        throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO)
      }
      return target
    } catch let error as VideoProcessingError {
      throw error
    } catch {
      throw VideoProcessingError.source("Downloading \(key) failed: \(error.localizedDescription)", error)
    }
  }

  private func cachedDownload(for key: String) -> URL? {
    lock.withLock {
      guard let url = downloads[key], FileManager.default.fileExists(atPath: url.path) else {
        return nil
      }
      return url
    }
  }

  private func sha1(_ value: String) -> String {
    Insecure.SHA1.hash(data: Data(value.utf8)).map { String(format: "%02x", $0) }.joined()
  }
}

func cacheDirectory(_ name: String) throws -> URL {
  let caches = try FileManager.default.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
  let directory = caches.appendingPathComponent(name, isDirectory: true)
  try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
  return directory
}
