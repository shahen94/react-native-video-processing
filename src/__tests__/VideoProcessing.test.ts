import NativeVideoProcessing from '../NativeVideoProcessing';
import {
  boomerang,
  compress,
  crop,
  getThumbnail,
  getThumbnails,
  merge,
  process,
  reverse,
  trim,
} from '../VideoProcessing';

type MockProgressEvent = { jobId: string; progress: number };
type MockProgressListener = (progressEvent: MockProgressEvent) => void;

jest.mock('../NativeVideoProcessing', () => {
  const listeners = new Set<MockProgressListener>();
  return {
    __esModule: true,
    default: {
      getVideoInfo: jest.fn(async (uri: string) => ({ uri, duration: 10 })),
      getThumbnails: jest.fn(async (_uri: string, times: number[]) =>
        times.map((time) => ({
          uri: `file:///thumb-${time}.jpg`,
          time,
          width: 1,
          height: 1,
        }))
      ),
      process: jest.fn(async () => ({ uri: 'file:///out.mp4' })),
      cancel: jest.fn(),
      onProgress: jest.fn((listener) => {
        listeners.add(listener);
        return { remove: () => listeners.delete(listener) };
      }),
      __emitProgress: (progressEvent: MockProgressEvent) =>
        listeners.forEach((listener) => listener(progressEvent)),
      __listenerCount: () => listeners.size,
    },
  };
});

const native = NativeVideoProcessing as unknown as jest.Mocked<
  typeof NativeVideoProcessing
> & {
  __emitProgress: (progressEvent: MockProgressEvent) => void;
  __listenerCount: () => number;
};

function lastProcessCall() {
  const [jobId, segments, output] = native.process.mock.calls.at(-1)!;
  return { jobId, segments, output };
}

beforeEach(() => jest.clearAllMocks());

describe('operations map onto segments', () => {
  it('trim sends one segment with the time range', async () => {
    await trim('/videos/a.mp4', { startTime: 1, endTime: 2.5, width: 640 });

    expect(lastProcessCall().segments).toEqual([
      { source: 'file:///videos/a.mp4', startTime: 1, endTime: 2.5 },
    ]);
    expect(lastProcessCall().output).toEqual({ width: 640 });
  });

  it('crop rounds the rect and keeps the optional range', async () => {
    await crop(
      'file:///a.mp4',
      { x: 10.4, y: 0, width: 199.6, height: 100 },
      { endTime: 3 }
    );

    expect(lastProcessCall().segments).toEqual([
      {
        source: 'file:///a.mp4',
        endTime: 3,
        crop: { x: 10.4, y: 0, width: 200, height: 100 },
      },
    ]);
  });

  it('compress sends output options only', async () => {
    await compress(
      { uri: 'file:///a.mp4' },
      { height: 720, bitrate: 2_000_000, removeAudio: true }
    );

    expect(lastProcessCall().segments).toEqual([{ source: 'file:///a.mp4' }]);
    expect(lastProcessCall().output).toEqual({
      height: 720,
      bitrate: 2_000_000,
      removeAudio: true,
    });
  });

  it('merge sends one segment per source in order', async () => {
    await merge(['file:///a.mp4', 'file:///b.mp4']);

    expect(lastProcessCall().segments).toEqual([
      { source: 'file:///a.mp4' },
      { source: 'file:///b.mp4' },
    ]);
  });

  it('reverse flags the segment', async () => {
    await reverse('file:///a.mp4');

    expect(lastProcessCall().segments).toEqual([
      { source: 'file:///a.mp4', reverse: true },
    ]);
  });

  it('boomerang plays forwards then backwards, silently', async () => {
    await boomerang('file:///a.mp4', { startTime: 1, endTime: 2 });

    expect(lastProcessCall().segments).toEqual([
      { source: 'file:///a.mp4', startTime: 1, endTime: 2 },
      { source: 'file:///a.mp4', startTime: 1, endTime: 2, reverse: true },
    ]);
    expect(lastProcessCall().output).toEqual({ removeAudio: true });
  });
});

describe('validation', () => {
  it.each([
    ['an empty source', () => trim('  ', {})],
    [
      'an end before the start',
      () => trim('file:///a.mp4', { startTime: 3, endTime: 2 }),
    ],
    ['a negative start', () => trim('file:///a.mp4', { startTime: -1 })],
    ['a NaN time', () => trim('file:///a.mp4', { endTime: Number.NaN })],
    [
      'a zero-sized crop',
      () => crop('file:///a.mp4', { x: 0, y: 0, width: 0, height: 10 }),
    ],
    [
      'a non-positive output width',
      () => compress('file:///a.mp4', { width: -10 }),
    ],
    ['no segments', () => process([])],
  ])('rejects %s with E_INVALID_OPTIONS', async (_name, run) => {
    await expect(run()).rejects.toMatchObject({ code: 'E_INVALID_OPTIONS' });
    expect(native.process).not.toHaveBeenCalled();
  });
});

describe('jobs', () => {
  it('forwards progress for its own job only and unsubscribes afterwards', async () => {
    const onProgress = jest.fn();
    native.process.mockImplementationOnce(async (jobId: string) => {
      native.__emitProgress({ jobId: 'some-other-job', progress: 0.9 });
      native.__emitProgress({ jobId, progress: 0.5 });
      return { uri: 'file:///out.mp4' };
    });

    await compress('file:///a.mp4', { onProgress });

    expect(onProgress.mock.calls).toEqual([[0.5]]);
    expect(native.__listenerCount()).toBe(0);
  });

  it('cancels the native job when the signal aborts', async () => {
    const controller = new AbortController();
    native.process.mockImplementationOnce(async () => {
      controller.abort();
      throw Object.assign(new Error('cancelled'), { code: 'E_CANCELLED' });
    });

    await expect(
      compress('file:///a.mp4', { signal: controller.signal })
    ).rejects.toMatchObject({
      code: 'E_CANCELLED',
    });
    expect(native.cancel).toHaveBeenCalledWith(lastProcessCall().jobId);
  });

  it('does not start when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(
      compress('file:///a.mp4', { signal: controller.signal })
    ).rejects.toMatchObject({
      code: 'E_CANCELLED',
    });
    expect(native.process).not.toHaveBeenCalled();
  });

  it('gives every job a distinct id', async () => {
    await Promise.all([compress('file:///a.mp4'), compress('file:///b.mp4')]);

    const [first, second] = native.process.mock.calls.map(([jobId]) => jobId);
    expect(first).not.toEqual(second);
  });
});

describe('thumbnails', () => {
  it('spreads a count across the whole video when no end is given', async () => {
    const thumbnails = await getThumbnails(
      'file:///a.mp4',
      { count: 4 },
      { maxHeight: 100 }
    );

    expect(native.getVideoInfo).toHaveBeenCalledWith('file:///a.mp4');
    expect(thumbnails.map((t) => t.time)).toEqual([1.25, 3.75, 6.25, 8.75]);
    expect(native.getThumbnails).toHaveBeenCalledWith(
      'file:///a.mp4',
      [1.25, 3.75, 6.25, 8.75],
      {
        format: 'jpeg',
        maxHeight: 100,
        quality: 0.8,
      }
    );
  });

  it('does not fetch info when the range is known', async () => {
    await getThumbnails('file:///a.mp4', {
      count: 2,
      startTime: 2,
      endTime: 4,
    });

    expect(native.getVideoInfo).not.toHaveBeenCalled();
    expect(native.getThumbnails.mock.calls[0]![1]).toEqual([2.5, 3.5]);
  });

  it('getThumbnail asks for a single exact time', async () => {
    const thumbnail = await getThumbnail('file:///a.mp4', 3, { format: 'png' });

    expect(thumbnail.time).toBe(3);
    expect(native.getThumbnails.mock.calls[0]![2]).toMatchObject({
      format: 'png',
    });
  });

  it('rejects an out-of-range quality', async () => {
    await expect(
      getThumbnail('file:///a.mp4', 0, { quality: 2 })
    ).rejects.toMatchObject({
      code: 'E_INVALID_OPTIONS',
    });
  });
});
