import { invalidOptions } from './errors';
import { toNativeEffects, type NativeEffect } from './filters';
import { resolveSource } from './source';
import type {
  CropRect,
  Filter,
  OutputOptions,
  Segment,
  ThumbnailOptions,
  ThumbnailTimes,
  TimeRange,
} from './types';

export function toNativeSegment(
  segment: Segment,
  index: number
): NativeSegment {
  const label = `segments[${index}]`;
  const native: NativeSegment = { source: resolveSource(segment.source) };

  Object.assign(native, toNativeTimeRange(segment, label));
  if (segment.crop) {
    native.crop = toNativeCrop(segment.crop, `${label}.crop`);
  }
  if (segment.reverse) {
    native.reverse = true;
  }
  return native;
}

export function toNativeOutput(options: OutputOptions = {}): NativeOutput {
  const output: NativeOutput = {};

  if (options.width !== undefined) {
    output.width = positiveInteger(options.width, 'width');
  }
  if (options.height !== undefined) {
    output.height = positiveInteger(options.height, 'height');
  }
  if (options.bitrate !== undefined) {
    output.bitrate = positiveInteger(options.bitrate, 'bitrate');
  }
  if (options.removeAudio) {
    output.removeAudio = true;
  }
  const effects = toEffects(options.filters);
  if (effects) {
    output.effects = effects;
  }
  return output;
}

export function toNativeThumbnailOptions(
  options: ThumbnailOptions = {}
): NativeThumbnailOptions {
  const native: NativeThumbnailOptions = { format: options.format ?? 'jpeg' };

  if (native.format !== 'jpeg' && native.format !== 'png') {
    throw invalidOptions(`format must be 'jpeg' or 'png'`);
  }
  if (options.maxWidth !== undefined) {
    native.maxWidth = positiveInteger(options.maxWidth, 'maxWidth');
  }
  if (options.maxHeight !== undefined) {
    native.maxHeight = positiveInteger(options.maxHeight, 'maxHeight');
  }
  const quality = options.quality ?? 0.8;
  const isQualityInRange =
    isFiniteNumber(quality) && quality >= 0 && quality <= 1;
  if (!isQualityInRange) {
    throw invalidOptions('quality must be between 0 and 1');
  }
  native.quality = quality;
  const effects = toEffects(options.filters);
  if (effects) {
    native.effects = effects;
  }
  return native;
}

export function thumbnailTimes(
  spec: ThumbnailTimes,
  duration?: number
): number[] {
  if ('times' in spec) {
    if (spec.times.length === 0) {
      throw invalidOptions('times must not be empty');
    }
    return spec.times.map((time, i) => nonNegative(time, `times[${i}]`));
  }

  const count = positiveInteger(spec.count, 'count');
  const range = toNativeTimeRange(spec, 'thumbnails');
  const startTime = range.startTime ?? 0;
  const endTime = range.endTime ?? duration;
  if (endTime === undefined) {
    throw invalidOptions('endTime is required when the duration is unknown');
  }
  return evenlySpacedTimes(startTime, endTime, count);
}

/** Picks the middle of each of `count` equal buckets, so no frame lands on the very last instant. */
export function evenlySpacedTimes(
  startTime: number,
  endTime: number,
  count: number
): number[] {
  const bucket = (endTime - startTime) / count;
  return Array.from(
    { length: count },
    (_, i) => startTime + bucket * (i + 0.5)
  );
}

function toEffects(filters: Filter[] | undefined): NativeEffect[] | undefined {
  if (filters === undefined) {
    return undefined;
  }
  if (!Array.isArray(filters)) {
    throw invalidOptions('filters must be an array');
  }
  return filters.length > 0 ? toNativeEffects(filters) : undefined;
}

function toNativeTimeRange(range: TimeRange, label: string): TimeRange {
  const native: TimeRange = {};

  if (range.startTime !== undefined) {
    native.startTime = nonNegative(range.startTime, `${label}.startTime`);
  }
  if (range.endTime !== undefined) {
    native.endTime = nonNegative(range.endTime, `${label}.endTime`);
  }
  const isRangeEmpty =
    native.startTime !== undefined &&
    native.endTime !== undefined &&
    native.endTime <= native.startTime;
  if (isRangeEmpty) {
    throw invalidOptions(`${label}.endTime must be greater than startTime`);
  }
  return native;
}

function toNativeCrop(crop: CropRect, label: string): CropRect {
  return {
    x: nonNegative(crop.x, `${label}.x`),
    y: nonNegative(crop.y, `${label}.y`),
    width: positiveInteger(crop.width, `${label}.width`),
    height: positiveInteger(crop.height, `${label}.height`),
  };
}

function nonNegative(value: number, name: string): number {
  if (!isFiniteNumber(value) || value < 0) {
    throw invalidOptions(`${name} must be a finite number >= 0`);
  }
  return value;
}

function positiveInteger(value: number, name: string): number {
  if (!isFiniteNumber(value) || value <= 0) {
    throw invalidOptions(`${name} must be a number > 0`);
  }
  return Math.max(1, Math.round(value));
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type NativeSegment = {
  source: string;
  startTime?: number;
  endTime?: number;
  crop?: CropRect;
  reverse?: boolean;
};

export type NativeOutput = {
  width?: number;
  height?: number;
  bitrate?: number;
  removeAudio?: boolean;
  /** Filters as ordered native stages; see toNativeEffects. */
  effects?: NativeEffect[];
};

export type NativeThumbnailOptions = Omit<ThumbnailOptions, 'filters'> & {
  effects?: NativeEffect[];
};
