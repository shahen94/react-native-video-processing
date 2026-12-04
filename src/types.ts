/**
 * A local file URI/path, a remote http(s) URL (downloaded before processing),
 * an Android `content://` URI, an object with a `uri`, or a `require()`d asset.
 */
export type VideoSource = string | { uri: string } | number;

export type VideoInfo = {
  uri: string;
  /** Seconds. */
  duration: number;
  /** Display width, with rotation already applied. */
  width: number;
  /** Display height, with rotation already applied. */
  height: number;
  /** Rotation stored in the file's metadata, in degrees (0, 90, 180, 270). */
  rotation: number;
  frameRate: number;
  /** Bits per second; 0 when the container doesn't report it. */
  bitrate: number;
  /** Bytes; 0 for sources without a known size. */
  fileSize: number;
  hasAudio: boolean;
  /** e.g. `avc1`, `hvc1` on iOS; `video/avc`, `video/hevc` on Android. */
  videoCodec: string;
};

export type ThumbnailFormat = 'jpeg' | 'png';

export type ThumbnailOptions = {
  maxWidth?: number;
  maxHeight?: number;
  format?: ThumbnailFormat;
  /** JPEG quality between 0 and 1. Defaults to 0.8. */
  quality?: number;
};

export type ThumbnailTimes =
  { times: number[] } | { count: number; startTime?: number; endTime?: number };

export type Thumbnail = {
  uri: string;
  time: number;
  width: number;
  height: number;
};

export type TimeRange = {
  /** Seconds. Defaults to the start of the video. */
  startTime?: number;
  /** Seconds. Defaults to the end of the video. */
  endTime?: number;
};

/** In display pixels of the source, origin top-left. */
export type CropRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type Segment = TimeRange & {
  source: VideoSource;
  crop?: CropRect;
  /** Play this segment backwards. Reversed segments are silent. */
  reverse?: boolean;
};

export type OutputOptions = {
  /**
   * Bounding box for the output. The aspect ratio of the first segment is
   * kept; pass one side to scale by it alone. Defaults to the first
   * segment's size.
   */
  width?: number;
  height?: number;
  /**
   * Video bits per second. Defaults to the source's bitrate scaled to the
   * output size, capped at 0.1 bits per pixel per frame (about 6 Mbps for
   * 1080p30), so camera footage shrinks and small files are not inflated.
   */
  bitrate?: number;
  removeAudio?: boolean;
};

export type JobOptions = {
  /** Called with values between 0 and 1. */
  onProgress?: (progress: number) => void;
  /** Aborting rejects the job with `E_CANCELLED` and deletes partial output. */
  signal?: AbortSignal;
};

export type ProcessOptions = OutputOptions & JobOptions;

export type ProcessResult = {
  /** `file://` URI of an H.264/AAC MP4 in the app's cache directory. */
  uri: string;
};

export type VideoProcessingErrorCode =
  'E_INVALID_OPTIONS' | 'E_SOURCE' | 'E_CANCELLED' | 'E_PROCESSING';
