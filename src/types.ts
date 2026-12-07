import type { ShaderModule, ShaderParams } from './effects/shaderModule';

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
  /** Applied to the thumbnail exactly as `process` applies them to video, for filter previews. */
  filters?: Filter[];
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

/**
 * Filters applied to every frame. The colour filters follow CSS filter
 * semantics: `amount` 0 leaves the video unchanged; adjustments run from -1
 * to 1, the others from 0 to 1.
 */
export type Filter =
  | { type: 'brightness'; amount: number }
  | { type: 'contrast'; amount: number }
  | { type: 'saturation'; amount: number }
  | { type: 'hue'; degrees: number }
  | { type: 'grayscale'; amount?: number }
  | { type: 'sepia'; amount?: number }
  | { type: 'invert'; amount?: number }
  /**
   * Darkens towards the corners. `amount` 0–1 is how dark the corners get;
   * `radius` 0–1 (default 0.5) is where the darkening starts, as a fraction
   * of the way from the centre to the corners.
   */
  | { type: 'vignette'; amount: number; radius?: number }
  /** Animated film grain. `amount` 0–1. */
  | { type: 'grain'; amount: number }
  /**
   * Gaussian blur. `radius` is the standard deviation as a fraction of the
   * frame's shorter side, from 0 to 0.1.
   */
  | { type: 'blur'; radius: number }
  /** A 3D colour lookup table from a `.cube` file, up to 65 points per side. */
  | { type: 'lut'; source: VideoSource }
  /**
   * Your own effect, imported from a `.frag` file. `params` needs a value for
   * every `uniform` the shader declares.
   */
  | { type: 'shader'; shader: ShaderModule; params?: ShaderParams };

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
  /** Colour filters, applied in order to every segment after cropping. */
  filters?: Filter[];
};

export type JobOptions = {
  /** Called with values between 0 and 1. */
  onProgress?: (progress: number) => void;
  /** Aborting rejects the job with `E_CANCELLED` and deletes partial output. */
  signal?: AbortSignal;
};

export type ProcessOptions = OutputOptions & JobOptions;

/**
 * A whole edit as plain data: the clips to play back to back plus the output
 * options. JSON-serialisable when every source is a string or `{ uri }`.
 */
export type ProcessingSpec = OutputOptions & {
  clips: Segment[];
};

export type ProcessResult = {
  /** `file://` URI of an H.264/AAC MP4 in the app's cache directory. */
  uri: string;
};

export type VideoProcessingErrorCode =
  'E_INVALID_OPTIONS' | 'E_SOURCE' | 'E_CANCELLED' | 'E_PROCESSING';
