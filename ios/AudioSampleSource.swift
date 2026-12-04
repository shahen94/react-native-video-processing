import AVFoundation

/// Supplies PCM for every segment in order. Each segment yields exactly its duration's worth of
/// samples, using silence where there is no forward audio, so merged segments never drift apart.
final class AudioSampleSource {
  static let sampleRate = 44_100
  static let channelCount = 2
  private static let bytesPerFrame = channelCount * MemoryLayout<Int16>.size
  private static let silenceChunkFrames = 4_096

  static let readerSettings: [String: Any] = [
    AVFormatIDKey: kAudioFormatLinearPCM,
    AVSampleRateKey: sampleRate,
    AVNumberOfChannelsKey: channelCount,
    AVLinearPCMBitDepthKey: 16,
    AVLinearPCMIsFloatKey: false,
    AVLinearPCMIsBigEndianKey: false,
    AVLinearPCMIsNonInterleaved: false,
  ]

  private let segments: [PlannedSegment]
  private let isCancelled: () -> Bool
  private let formatDescription: CMAudioFormatDescription
  private var segmentIndex = -1
  private var segmentStartFrame: Int64 = 0
  private var segmentFrameCount: Int64 = 0
  private var emittedFrames: Int64 = 0
  private var reader: AVAssetReader?
  private var output: AVAssetReaderTrackOutput?
  private var pendingSample: CMSampleBuffer?

  init(plan: ProcessPlan, isCancelled: @escaping () -> Bool) throws {
    segments = plan.segments
    self.isCancelled = isCancelled
    formatDescription = try Self.makeFormatDescription()
  }

  func next() throws -> CMSampleBuffer? {
    while true {
      if isCancelled() {
        throw VideoProcessingError.cancelled
      }
      if emittedFrames >= segmentFrameCount {
        guard try advanceSegment() else {
          return nil
        }
      }
      if let sample = try nextSourceSample() {
        return sample
      }
      return try silence(frames: min(Int64(Self.silenceChunkFrames), segmentFrameCount - emittedFrames))
    }
  }

  private func advanceSegment() throws -> Bool {
    reader?.cancelReading()
    reader = nil
    output = nil
    pendingSample = nil
    segmentStartFrame += segmentFrameCount
    segmentIndex += 1
    guard segmentIndex < segments.count else {
      return false
    }

    let segment = segments[segmentIndex]
    segmentFrameCount = Self.frames(segment.timeRange.duration)
    emittedFrames = 0
    let isAudible = !segment.request.reverse
    if isAudible, let track = segment.metadata.audioTrack {
      (reader, output) = try makeReader(segment, track: track)
    }
    return true
  }

  /// The next decoded buffer, cut to the segment's range; nil once the source audio runs out.
  private func nextSourceSample() throws -> CMSampleBuffer? {
    guard let output else {
      return nil
    }
    let segment = segments[segmentIndex]
    let rangeStartFrame = Self.frames(segment.timeRange.start)

    while let sample = pendingSample ?? output.copyNextSampleBuffer() {
      pendingSample = nil
      let sampleFrame = Self.frames(CMSampleBufferGetPresentationTimeStamp(sample)) - rangeStartFrame
      let sampleCount = Int64(CMSampleBufferGetNumSamples(sample))
      let firstWanted = max(emittedFrames, sampleFrame)
      let lastWanted = min(segmentFrameCount, sampleFrame + sampleCount)
      if lastWanted <= firstWanted {
        if sampleFrame >= segmentFrameCount { break }
        continue
      }
      if firstWanted > emittedFrames {
        pendingSample = sample
        return try silence(frames: firstWanted - emittedFrames)
      }
      return try slice(sample, from: firstWanted - sampleFrame, count: lastWanted - firstWanted)
    }
    if reader?.status == .failed {
      throw VideoProcessingError.processing("Audio decoding failed", reader?.error)
    }
    self.output = nil
    return nil
  }

  private func slice(_ sample: CMSampleBuffer, from offset: Int64, count: Int64) throws -> CMSampleBuffer {
    var sliced: CMSampleBuffer?
    let status = CMSampleBufferCopySampleBufferForRange(
      allocator: kCFAllocatorDefault,
      sampleBuffer: sample,
      sampleRange: CFRange(location: CFIndex(offset), length: CFIndex(count)),
      sampleBufferOut: &sliced
    )
    guard status == noErr, let sliced else {
      throw VideoProcessingError.processing("Cannot cut audio (\(status))")
    }
    return try retime(sliced, frames: count)
  }

  private func retime(_ sample: CMSampleBuffer, frames: Int64) throws -> CMSampleBuffer {
    var timing = CMSampleTimingInfo(
      duration: CMTime(value: 1, timescale: CMTimeScale(Self.sampleRate)),
      presentationTimeStamp: currentTime(),
      decodeTimeStamp: .invalid
    )
    var retimed: CMSampleBuffer?
    let status = CMSampleBufferCreateCopyWithNewTiming(
      allocator: kCFAllocatorDefault,
      sampleBuffer: sample,
      sampleTimingEntryCount: 1,
      sampleTimingArray: &timing,
      sampleBufferOut: &retimed
    )
    guard status == noErr, let retimed else {
      throw VideoProcessingError.processing("Cannot retime audio (\(status))")
    }
    emittedFrames += frames
    return retimed
  }

  private func silence(frames: Int64) throws -> CMSampleBuffer {
    let byteCount = Int(frames) * Self.bytesPerFrame
    var blockBuffer: CMBlockBuffer?
    var status = CMBlockBufferCreateWithMemoryBlock(
      allocator: kCFAllocatorDefault,
      memoryBlock: nil,
      blockLength: byteCount,
      blockAllocator: kCFAllocatorDefault,
      customBlockSource: nil,
      offsetToData: 0,
      dataLength: byteCount,
      flags: kCMBlockBufferAssureMemoryNowFlag,
      blockBufferOut: &blockBuffer
    )
    if status == noErr, let blockBuffer {
      status = CMBlockBufferFillDataBytes(with: 0, blockBuffer: blockBuffer, offsetIntoDestination: 0, dataLength: byteCount)
    }
    var sample: CMSampleBuffer?
    if status == noErr, let blockBuffer {
      status = CMAudioSampleBufferCreateReadyWithPacketDescriptions(
        allocator: kCFAllocatorDefault,
        dataBuffer: blockBuffer,
        formatDescription: formatDescription,
        sampleCount: CMItemCount(frames),
        presentationTimeStamp: currentTime(),
        packetDescriptions: nil,
        sampleBufferOut: &sample
      )
    }
    guard status == noErr, let sample else {
      throw VideoProcessingError.processing("Cannot create silence (\(status))")
    }
    emittedFrames += frames
    return sample
  }

  private func currentTime() -> CMTime {
    CMTime(value: segmentStartFrame + emittedFrames, timescale: CMTimeScale(Self.sampleRate))
  }

  private func makeReader(_ segment: PlannedSegment, track: AVAssetTrack) throws -> (AVAssetReader, AVAssetReaderTrackOutput) {
    do {
      let reader = try AVAssetReader(asset: segment.metadata.asset)
      let output = AVAssetReaderTrackOutput(track: track, outputSettings: Self.readerSettings)
      reader.add(output)
      reader.timeRange = segment.timeRange
      guard reader.startReading() else {
        throw VideoProcessingError.processing("Cannot decode audio", reader.error)
      }
      return (reader, output)
    } catch let error as VideoProcessingError {
      throw error
    } catch {
      throw VideoProcessingError.processing("Cannot decode audio", error)
    }
  }

  private static func frames(_ time: CMTime) -> Int64 {
    CMTimeConvertScale(time, timescale: CMTimeScale(sampleRate), method: .roundHalfAwayFromZero).value
  }

  private static func makeFormatDescription() throws -> CMAudioFormatDescription {
    var description = AudioStreamBasicDescription(
      mSampleRate: Float64(sampleRate),
      mFormatID: kAudioFormatLinearPCM,
      mFormatFlags: kLinearPCMFormatFlagIsSignedInteger | kLinearPCMFormatFlagIsPacked,
      mBytesPerPacket: UInt32(bytesPerFrame),
      mFramesPerPacket: 1,
      mBytesPerFrame: UInt32(bytesPerFrame),
      mChannelsPerFrame: UInt32(channelCount),
      mBitsPerChannel: 16,
      mReserved: 0
    )
    var format: CMAudioFormatDescription?
    let status = CMAudioFormatDescriptionCreate(
      allocator: kCFAllocatorDefault,
      asbd: &description,
      layoutSize: 0,
      layout: nil,
      magicCookieSize: 0,
      magicCookie: nil,
      extensions: nil,
      formatDescriptionOut: &format
    )
    guard status == noErr, let format else {
      throw VideoProcessingError.processing("Cannot describe the audio format (\(status))")
    }
    return format
  }
}
