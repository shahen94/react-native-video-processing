export function timeToOffset(
  time: number,
  duration: number,
  trackWidth: number
): number {
  if (duration <= 0) {
    return 0;
  }
  return (time / duration) * trackWidth;
}

export function offsetToTime(
  offset: number,
  duration: number,
  trackWidth: number
): number {
  if (trackWidth <= 0) {
    return 0;
  }
  return (offset / trackWidth) * duration;
}

export function moveStart(
  range: TrimRange,
  startTime: number,
  limits: RangeLimits
): TrimRange {
  const { minDuration, maxDuration } = effectiveLimits(limits);
  const earliest = Math.max(0, range.endTime - maxDuration);
  const latest = range.endTime - minDuration;
  return { ...range, startTime: clamp(startTime, earliest, latest) };
}

export function moveEnd(
  range: TrimRange,
  endTime: number,
  limits: RangeLimits
): TrimRange {
  const { duration, minDuration, maxDuration } = effectiveLimits(limits);
  const earliest = range.startTime + minDuration;
  const latest = Math.min(duration, range.startTime + maxDuration);
  return { ...range, endTime: clamp(endTime, earliest, latest) };
}

/** Fits a requested range inside the video and the min/max length rules. */
export function initialRange(
  requested: Partial<TrimRange>,
  limits: RangeLimits
): TrimRange {
  const { duration, minDuration, maxDuration } = effectiveLimits(limits);
  const startTime = clamp(requested.startTime ?? 0, 0, duration - minDuration);
  const longestEnd = Math.min(duration, startTime + maxDuration);
  const endTime = clamp(
    requested.endTime ?? longestEnd,
    startTime + minDuration,
    longestEnd
  );
  return { startTime, endTime };
}

export function thumbnailCount(
  trackWidth: number,
  thumbnailWidth: number
): number {
  if (trackWidth <= 0 || thumbnailWidth <= 0) {
    return 0;
  }
  return Math.ceil(trackWidth / thumbnailWidth);
}

function effectiveLimits({
  duration,
  minDuration,
  maxDuration,
}: RangeLimits): RangeLimits {
  const safeDuration = Math.max(0, duration);
  const safeMin = clamp(minDuration, 0, safeDuration);
  const safeMax = clamp(maxDuration, safeMin, safeDuration);
  return { duration: safeDuration, minDuration: safeMin, maxDuration: safeMax };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type TrimRange = {
  startTime: number;
  endTime: number;
};

export type RangeLimits = {
  duration: number;
  minDuration: number;
  maxDuration: number;
};
