import AVFoundation
import ImageIO

struct VideoMetadata {
  let url: URL
  let asset: AVURLAsset
  let videoTrack: AVAssetTrack
  let audioTrack: AVAssetTrack?
  let duration: CMTime
  /// Display size, after the track's rotation.
  let width: Int
  let height: Int
  let rotation: Int
  let orientation: CGImagePropertyOrientation
  let frameRate: Float
  let videoBitrate: Float
  let totalBitrate: Float
  let fileSize: Int64
  let videoCodec: String

  var hasAudio: Bool { audioTrack != nil }
}

enum MediaProbe {
  static func read(_ url: URL) async throws -> VideoMetadata {
    let asset = AVURLAsset(url: url, options: [AVURLAssetPreferPreciseDurationAndTimingKey: true])
    do {
      let (duration, tracks) = try await asset.load(.duration, .tracks)
      var videoTrack: AVAssetTrack?
      var audioTrack: AVAssetTrack?
      for track in tracks {
        if track.mediaType == .video, videoTrack == nil { videoTrack = track }
        if track.mediaType == .audio, audioTrack == nil { audioTrack = track }
      }
      guard let videoTrack else {
        throw VideoProcessingError.source("No video track in \(url.lastPathComponent)")
      }

      let (naturalSize, transform, frameRate, videoBitrate, formats) = try await videoTrack.load(
        .naturalSize, .preferredTransform, .nominalFrameRate, .estimatedDataRate, .formatDescriptions
      )
      let audioBitrate = try await audioTrack?.load(.estimatedDataRate) ?? 0
      let rotation = rotationDegrees(transform)
      let isSideways = rotation % 180 != 0

      return VideoMetadata(
        url: url,
        asset: asset,
        videoTrack: videoTrack,
        audioTrack: audioTrack,
        duration: duration,
        width: Int(isSideways ? naturalSize.height : naturalSize.width),
        height: Int(isSideways ? naturalSize.width : naturalSize.height),
        rotation: rotation,
        orientation: orientation(forRotation: rotation),
        frameRate: frameRate,
        videoBitrate: videoBitrate,
        totalBitrate: videoBitrate + audioBitrate,
        fileSize: fileSize(url),
        videoCodec: formats.first.map { fourCharCode(CMFormatDescriptionGetMediaSubType($0)) } ?? ""
      )
    } catch let error as VideoProcessingError {
      throw error
    } catch {
      throw VideoProcessingError.source("Cannot read \(url.lastPathComponent): \(error.localizedDescription)", error)
    }
  }

  private static func rotationDegrees(_ transform: CGAffineTransform) -> Int {
    let degrees = Int((atan2(transform.b, transform.a) * 180 / .pi).rounded())
    return ((degrees % 360) + 360) % 360
  }

  /// Core Image orientation that turns stored frames upright for a given track rotation.
  private static func orientation(forRotation rotation: Int) -> CGImagePropertyOrientation {
    switch rotation {
    case 90: return .right
    case 180: return .down
    case 270: return .left
    default: return .up
    }
  }

  private static func fileSize(_ url: URL) -> Int64 {
    let attributes = try? FileManager.default.attributesOfItem(atPath: url.path)
    return (attributes?[.size] as? NSNumber)?.int64Value ?? 0
  }

  private static func fourCharCode(_ code: FourCharCode) -> String {
    let bytes = [24, 16, 8, 0].map { UInt8((code >> $0) & 0xFF) }
    return String(bytes: bytes, encoding: .ascii)?.trimmingCharacters(in: .whitespaces) ?? ""
  }
}
