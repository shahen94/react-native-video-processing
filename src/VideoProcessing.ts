import NativeVideoProcessing from './NativeVideoProcessing';
import { VideoProcessingError, invalidOptions } from './errors';
import { resolveSource } from './source';
import {
  thumbnailTimes,
  toNativeOutput,
  toNativeSegment,
  toNativeThumbnailOptions,
} from './validation';
import type {
  CropRect,
  JobOptions,
  ProcessOptions,
  ProcessingSpec,
  ProcessResult,
  Segment,
  Thumbnail,
  ThumbnailOptions,
  ThumbnailTimes,
  TimeRange,
  VideoInfo,
  VideoSource,
} from './types';

export async function getVideoInfo(source: VideoSource): Promise<VideoInfo> {
  return NativeVideoProcessing.getVideoInfo(resolveSource(source));
}

export async function getThumbnails(
  source: VideoSource,
  spec: ThumbnailTimes,
  options?: ThumbnailOptions
): Promise<Thumbnail[]> {
  const uri = resolveSource(source);
  const isDurationNeeded = !('times' in spec) && spec.endTime === undefined;
  const duration = isDurationNeeded
    ? (await NativeVideoProcessing.getVideoInfo(uri)).duration
    : undefined;
  const times = thumbnailTimes(spec, duration);
  const thumbnails = await NativeVideoProcessing.getThumbnails(
    uri,
    times,
    toNativeThumbnailOptions(options)
  );
  return [...thumbnails];
}

export async function getThumbnail(
  source: VideoSource,
  time: number = 0,
  options?: ThumbnailOptions
): Promise<Thumbnail> {
  const [thumbnail] = await getThumbnails(source, { times: [time] }, options);
  return thumbnail!;
}

/** Runs segments back to back into a single output. Every other operation is built on this. */
export function process(
  spec: ProcessingSpec,
  options?: JobOptions
): Promise<ProcessResult>;
export function process(
  segments: Segment[],
  options?: ProcessOptions
): Promise<ProcessResult>;
export async function process(
  input: ProcessingSpec | Segment[],
  options: ProcessOptions = {}
): Promise<ProcessResult> {
  if (!Array.isArray(input)) {
    const { clips, ...output } = input ?? {};
    if (!Array.isArray(clips)) {
      throw invalidOptions('spec.clips must be an array of clips');
    }
    return process(clips, { ...output, ...options });
  }
  const segments = input;
  if (segments.length === 0) {
    throw invalidOptions('at least one segment is required');
  }
  const nativeSegments = segments.map(toNativeSegment);
  const output = toNativeOutput(options);
  return runJob(nativeSegments, output, options);
}

export function trim(
  source: VideoSource,
  options: TimeRange & ProcessOptions
): Promise<ProcessResult> {
  const { startTime, endTime, ...rest } = options;
  return process([{ source, startTime, endTime }], rest);
}

export function crop(
  source: VideoSource,
  rect: CropRect,
  options: TimeRange & ProcessOptions = {}
): Promise<ProcessResult> {
  const { startTime, endTime, ...rest } = options;
  return process([{ source, startTime, endTime, crop: rect }], rest);
}

export function compress(
  source: VideoSource,
  options: ProcessOptions = {}
): Promise<ProcessResult> {
  return process([{ source }], options);
}

export function merge(
  sources: VideoSource[],
  options: ProcessOptions = {}
): Promise<ProcessResult> {
  return process(
    sources.map((source) => ({ source })),
    options
  );
}

export function reverse(
  source: VideoSource,
  options: TimeRange & ProcessOptions = {}
): Promise<ProcessResult> {
  const { startTime, endTime, ...rest } = options;
  return process([{ source, startTime, endTime, reverse: true }], rest);
}

/** The clip forwards then backwards. The output is silent. */
export function boomerang(
  source: VideoSource,
  options: TimeRange & ProcessOptions = {}
): Promise<ProcessResult> {
  const { startTime, endTime, ...rest } = options;
  const range = { source, startTime, endTime };
  return process([range, { ...range, reverse: true }], {
    ...rest,
    removeAudio: true,
  });
}

let jobCounter = 0;

async function runJob(
  segments: object[],
  output: object,
  { onProgress, signal }: ProcessOptions
): Promise<ProcessResult> {
  if (signal?.aborted) {
    throw new VideoProcessingError('E_CANCELLED', 'The job was aborted');
  }

  jobCounter += 1;
  const jobId = `job-${Date.now()}-${jobCounter}`;
  const progressSubscription = onProgress
    ? NativeVideoProcessing.onProgress((event) => {
        if (event.jobId === jobId) {
          onProgress(event.progress);
        }
      })
    : undefined;
  const cancel = () => NativeVideoProcessing.cancel(jobId);
  signal?.addEventListener('abort', cancel);

  try {
    return await NativeVideoProcessing.process(jobId, segments, output);
  } finally {
    progressSubscription?.remove();
    signal?.removeEventListener('abort', cancel);
  }
}
