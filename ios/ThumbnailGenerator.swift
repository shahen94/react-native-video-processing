import AVFoundation
import CoreImage
import UIKit

struct ThumbnailOptions {
  let maxWidth: Int?
  let maxHeight: Int?
  let isPNG: Bool
  let quality: Double
  var effects: [FrameEffect]

  init(_ dictionary: NSDictionary) throws {
    maxWidth = (dictionary["maxWidth"] as? NSNumber)?.intValue
    maxHeight = (dictionary["maxHeight"] as? NSNumber)?.intValue
    isPNG = dictionary["format"] as? String == "png"
    quality = (dictionary["quality"] as? NSNumber)?.doubleValue ?? 0.8
    effects = try FrameEffect.list(dictionary["effects"])
  }
}

enum ThumbnailGenerator {
  static func generate(_ metadata: VideoMetadata, times: [Double], options: ThumbnailOptions) async throws -> [[String: Any]] {
    let generator = AVAssetImageGenerator(asset: metadata.asset)
    generator.appliesPreferredTrackTransform = true
    generator.requestedTimeToleranceBefore = .zero
    generator.requestedTimeToleranceAfter = .zero
    generator.maximumSize = CGSize(width: options.maxWidth ?? 0, height: options.maxHeight ?? 0)

    let directory = try cacheDirectory("rnvp-thumbnails")
    let lastFrameTime = lastFrameSeconds(metadata)
    var thumbnails: [[String: Any]] = []

    let context = options.effects.isEmpty ? nil : CIContext.unmanaged()

    for time in times {
      let frameTime = min(time, lastFrameTime)
      var image = try await frame(generator, at: frameTime)
      if let context {
        image = try filtered(image, with: options.effects, at: frameTime, in: context)
      }
      let uiImage = UIImage(cgImage: image)
      guard let data = options.isPNG ? uiImage.pngData() : uiImage.jpegData(compressionQuality: options.quality) else {
        throw VideoProcessingError.processing("Could not encode the frame at \(time)s")
      }
      let file = directory.appendingPathComponent("\(UUID().uuidString).\(options.isPNG ? "png" : "jpg")")
      try data.write(to: file)
      thumbnails.append([
        "uri": file.absoluteString,
        "time": time,
        "width": image.width,
        "height": image.height,
      ])
    }
    return thumbnails
  }

  private static func filtered(_ image: CGImage, with effects: [FrameEffect], at time: Double, in context: CIContext) throws -> CGImage {
    let input = CIImage(cgImage: image)
    let colorSpace = image.colorSpace ?? CGColorSpaceCreateDeviceRGB()
    let filteredImage = try effects.apply(to: input, time: time)
    guard let output = context.createCGImage(filteredImage, from: input.extent, format: .RGBA8, colorSpace: colorSpace) else {
      throw VideoProcessingError.processing("Could not apply filters to the thumbnail")
    }
    return output
  }

  /// Zero tolerance fails at exactly the duration, so requests past the end get the final frame.
  private static func lastFrameSeconds(_ metadata: VideoMetadata) -> Double {
    let frameDuration = metadata.frameRate > 0 ? 1 / Double(metadata.frameRate) : 0.04
    return max(0, metadata.duration.seconds - frameDuration)
  }

  private static func frame(_ generator: AVAssetImageGenerator, at seconds: Double) async throws -> CGImage {
    let time = CMTime(seconds: seconds, preferredTimescale: 600)
    do {
      if #available(iOS 16, *) {
        return try await generator.image(at: time).image
      }
      return try generator.copyCGImage(at: time, actualTime: nil)
    } catch {
      throw VideoProcessingError.processing("No frame at \(seconds)s: \(error.localizedDescription)", error)
    }
  }
}
