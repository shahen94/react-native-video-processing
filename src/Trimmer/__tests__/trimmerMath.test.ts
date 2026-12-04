import {
  initialRange,
  moveEnd,
  moveStart,
  offsetToTime,
  thumbnailCount,
  timeToOffset,
} from '../trimmerMath';

const limits = { duration: 10, minDuration: 1, maxDuration: 5 };

describe('offsets', () => {
  it('maps time to pixels and back', () => {
    expect(timeToOffset(2.5, 10, 400)).toBe(100);
    expect(offsetToTime(100, 10, 400)).toBe(2.5);
  });

  it('returns 0 instead of dividing by zero', () => {
    expect(timeToOffset(2, 0, 400)).toBe(0);
    expect(offsetToTime(100, 10, 0)).toBe(0);
  });
});

describe('moveStart', () => {
  const range = { startTime: 2, endTime: 6 };

  it('moves freely inside the limits', () => {
    expect(moveStart(range, 3, limits)).toEqual({ startTime: 3, endTime: 6 });
  });

  it('stops minDuration before the end', () => {
    expect(moveStart(range, 5.8, limits)).toEqual({ startTime: 5, endTime: 6 });
  });

  it('stops maxDuration before the end', () => {
    expect(moveStart(range, 0, limits)).toEqual({ startTime: 1, endTime: 6 });
  });

  it('never goes below zero', () => {
    expect(moveStart({ startTime: 1, endTime: 3 }, -4, limits)).toEqual({
      startTime: 0,
      endTime: 3,
    });
  });
});

describe('moveEnd', () => {
  const range = { startTime: 2, endTime: 6 };

  it('stops minDuration after the start', () => {
    expect(moveEnd(range, 2.2, limits)).toEqual({ startTime: 2, endTime: 3 });
  });

  it('stops maxDuration after the start', () => {
    expect(moveEnd(range, 9, limits)).toEqual({ startTime: 2, endTime: 7 });
  });

  it('never passes the duration', () => {
    expect(moveEnd({ startTime: 8, endTime: 9 }, 12, limits)).toEqual({
      startTime: 8,
      endTime: 10,
    });
  });
});

describe('initialRange', () => {
  it('selects the longest allowed range from the start by default', () => {
    expect(initialRange({}, limits)).toEqual({ startTime: 0, endTime: 5 });
  });

  it('clamps a requested range into the limits', () => {
    expect(initialRange({ startTime: 9.8, endTime: 20 }, limits)).toEqual({
      startTime: 9,
      endTime: 10,
    });
  });

  it('treats an unlimited maxDuration as the whole video', () => {
    const unlimited = {
      duration: 10,
      minDuration: 0,
      maxDuration: Number.POSITIVE_INFINITY,
    };
    expect(initialRange({}, unlimited)).toEqual({ startTime: 0, endTime: 10 });
  });

  it('tolerates an unknown duration', () => {
    expect(
      initialRange({}, { duration: 0, minDuration: 1, maxDuration: 5 })
    ).toEqual({
      startTime: 0,
      endTime: 0,
    });
  });
});

describe('thumbnailCount', () => {
  it('covers the whole track', () => {
    expect(thumbnailCount(400, 56)).toBe(8);
  });

  it('is zero before layout', () => {
    expect(thumbnailCount(0, 56)).toBe(0);
  });
});
