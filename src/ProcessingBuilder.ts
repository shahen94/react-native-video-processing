import { invalidOptions } from './errors';
import { getThumbnail, getVideoInfo, process } from './VideoProcessing';
import type {
  CropRect,
  Filter,
  JobOptions,
  ProcessResult,
  ProcessingSpec,
  Segment,
  Thumbnail,
  ThumbnailOptions,
  VideoSource,
} from './types';

/**
 * Builds an edit step by step and runs it in a single encode. Every method
 * returns a new builder, so a base edit can be branched freely.
 *
 * Clip methods (`trim`, `crop`, `reverse`) change the most recently added
 * clip. Output methods (`filter`, `resize`, `bitrate`, `removeAudio`) apply
 * to the whole result. Frames always go through crop, then filters, then
 * scaling, whatever order the methods are called in.
 */
export class ProcessingBuilder {
  private readonly spec: ProcessingSpec;

  constructor(source: VideoSource) {
    this.spec = { clips: [{ source }] };
  }

  /** Starts from a plain-object edit, such as one stored as JSON. */
  static fromSpec(spec: ProcessingSpec): ProcessingBuilder {
    const hasClips = Array.isArray(spec?.clips) && spec.clips.length > 0;

    if (!hasClips) {
      throw invalidOptions('spec.clips must contain at least one clip');
    }

    return withSpec(copySpec(spec));
  }

  /** Keeps `startTime` to `endTime` of the current clip, relative to any earlier trim. */
  trim(startTime: number, endTime?: number): ProcessingBuilder {
    return this.updateLastClip((clip) => narrowRange(clip, startTime, endTime));
  }

  /** Crops the current clip, relative to any earlier crop. Display pixels, origin top-left. */
  crop(rect: CropRect): ProcessingBuilder {
    return this.updateLastClip((clip) => narrowCrop(clip, rect));
  }

  /** Plays the current clip backwards. Reversed clips are silent. */
  reverse(): ProcessingBuilder {
    return this.updateLastClip((clip) => ({ ...clip, reverse: !clip.reverse }));
  }

  /** Adds a clip after the others, optionally trimmed, cropped or reversed. */
  append(
    source: VideoSource,
    configure?: (clip: ClipBuilder) => ClipBuilder
  ): ProcessingBuilder {
    const clip = configure
      ? configure(new ClipBuilder({ source })).toClip()
      : { source };

    return withSpec({ ...this.spec, clips: [...this.spec.clips, clip] });
  }

  /** Appends the current clip played backwards. The output is silent. */
  boomerang(): ProcessingBuilder {
    const last = this.lastClip();

    return withSpec({
      ...this.spec,
      clips: [...this.spec.clips, { ...last, reverse: !last.reverse }],
      removeAudio: true,
    });
  }

  /** Adds colour filters, applied in order. Accepts presets as well as single filters. */
  filter(...filters: Array<Filter | Filter[]>): ProcessingBuilder {
    return withSpec({
      ...this.spec,
      filters: [...(this.spec.filters ?? []), ...filters.flat()],
    });
  }

  /** Fits the output inside this box, keeping the aspect ratio and never upscaling. */
  resize(size: { width?: number; height?: number }): ProcessingBuilder {
    const { width, height } = size;
    const hasSize = width !== undefined || height !== undefined;

    if (!hasSize) {
      throw invalidOptions('resize needs a width, a height or both');
    }

    const next: ProcessingSpec = { ...this.spec };

    delete next.width;
    delete next.height;

    if (width !== undefined) {
      next.width = positive(width, 'resize width');
    }
    if (height !== undefined) {
      next.height = positive(height, 'resize height');
    }
    return withSpec(next);
  }

  bitrate(bitsPerSecond: number): ProcessingBuilder {
    return withSpec({
      ...this.spec,
      bitrate: positive(bitsPerSecond, 'bitrate'),
    });
  }

  removeAudio(): ProcessingBuilder {
    return withSpec({ ...this.spec, removeAudio: true });
  }

  /** The edit as plain data, accepted by `process(spec)` and `ProcessingBuilder.fromSpec`. */
  toSpec(): ProcessingSpec {
    return copySpec(this.spec);
  }

  /**
   * A frame of the first clip with the builder's filters, for previews.
   * `time` is in seconds from the start of that clip. Crops aren't applied.
   */
  async thumbnail(
    time: number = 0,
    options: Omit<ThumbnailOptions, 'filters'> = {}
  ): Promise<Thumbnail> {
    const first = this.spec.clips[0]!;
    const start = first.startTime ?? 0;

    const end = first.reverse
      ? (first.endTime ?? (await getVideoInfo(first.source)).duration)
      : undefined;

    const sourceTime = end === undefined ? start + time : end - time;

    return getThumbnail(first.source, Math.max(start, sourceTime), {
      ...options,
      filters: this.spec.filters,
    });
  }

  /** Runs the edit. */
  export(options?: JobOptions): Promise<ProcessResult> {
    return process(this.spec, options);
  }

  private lastClip(): Segment {
    return this.spec.clips[this.spec.clips.length - 1]!;
  }

  private updateLastClip(
    update: (clip: Segment) => Segment
  ): ProcessingBuilder {
    const clips = [...this.spec.clips];
    clips[clips.length - 1] = update(this.lastClip());

    return withSpec({ ...this.spec, clips });
  }
}

/** The clip methods, for configuring a clip passed to `append`. */
export class ClipBuilder {
  private readonly clip: Segment;

  constructor(clip: Segment) {
    this.clip = clip;
  }

  trim(startTime: number, endTime?: number): ClipBuilder {
    return new ClipBuilder(narrowRange(this.clip, startTime, endTime));
  }

  crop(rect: CropRect): ClipBuilder {
    return new ClipBuilder(narrowCrop(this.clip, rect));
  }

  reverse(): ClipBuilder {
    return new ClipBuilder({ ...this.clip, reverse: !this.clip.reverse });
  }

  toClip(): Segment {
    return { ...this.clip };
  }
}

function withSpec(spec: ProcessingSpec): ProcessingBuilder {
  const builder = Object.create(
    ProcessingBuilder.prototype
  ) as ProcessingBuilder;

  Object.defineProperty(builder, 'spec', { value: spec });

  return builder;
}

function narrowRange(
  clip: Segment,
  startTime: number,
  endTime?: number
): Segment {
  nonNegative(startTime, 'trim start');

  if (endTime !== undefined) {
    nonNegative(endTime, 'trim end');

    if (endTime <= startTime) {
      throw invalidOptions('trim end must be after its start');
    }
  }

  const base = clip.startTime ?? 0;
  const start = base + startTime;
  const end = endTime === undefined ? clip.endTime : base + endTime;

  if (clip.endTime !== undefined) {
    const length = clip.endTime - base;
    const isInsideCurrentRange =
      start < clip.endTime && (end ?? 0) <= clip.endTime;

    if (!isInsideCurrentRange) {
      throw invalidOptions(
        `trim goes past the clip's current ${length}s range`
      );
    }
  }
  return { ...clip, startTime: start, endTime: end };
}

function narrowCrop(clip: Segment, rect: CropRect): Segment {
  nonNegative(rect.x, 'crop x');
  nonNegative(rect.y, 'crop y');
  positive(rect.width, 'crop width');
  positive(rect.height, 'crop height');

  const previous = clip.crop;

  if (!previous) {
    return { ...clip, crop: { ...rect } };
  }

  const isInsidePrevious =
    rect.x + rect.width <= previous.width &&
    rect.y + rect.height <= previous.height;

  if (!isInsidePrevious) {
    throw invalidOptions(
      `crop goes outside the clip's current ${previous.width}x${previous.height} crop`
    );
  }
  return {
    ...clip,
    crop: {
      x: previous.x + rect.x,
      y: previous.y + rect.y,
      width: rect.width,
      height: rect.height,
    },
  };
}

function copySpec(spec: ProcessingSpec): ProcessingSpec {
  const copy: ProcessingSpec = {
    ...spec,
    clips: spec.clips.map((clip) =>
      clip.crop ? { ...clip, crop: { ...clip.crop } } : { ...clip }
    ),
  };

  if (spec.filters) {
    copy.filters = spec.filters.map((filter) => ({ ...filter }));
  }

  return copy;
}

function nonNegative(value: number, name: string) {
  const isValid =
    typeof value === 'number' && Number.isFinite(value) && value >= 0;

  if (!isValid) {
    throw invalidOptions(`${name} must be a finite number >= 0`);
  }
}

function positive(value: number, name: string): number {
  const isValid =
    typeof value === 'number' && Number.isFinite(value) && value > 0;

  if (!isValid) {
    throw invalidOptions(`${name} must be a number > 0`);
  }

  return value;
}
