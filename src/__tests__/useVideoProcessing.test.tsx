import { act, renderHook } from '@testing-library/react-native';
import NativeVideoProcessing from '../NativeVideoProcessing';
import { presets } from '../filters';
import type { VideoSource } from '../types';
import { useVideoProcessing } from '../useVideoProcessing';

jest.mock('../NativeVideoProcessing', () => ({
  __esModule: true,
  default: {
    process: jest.fn(async () => ({ uri: 'file:///out.mp4' })),
    cancel: jest.fn(),
    onProgress: jest.fn(() => ({ remove: jest.fn() })),
  },
}));

const native = NativeVideoProcessing as unknown as jest.Mocked<
  typeof NativeVideoProcessing
>;
const CLIP = 'file:///clip.mp4';
const OUTRO = 'file:///outro.mp4';

async function renderEdit(source: VideoSource = CLIP) {
  const hook = await renderHook(
    (props: { source: VideoSource }) => useVideoProcessing(props.source),
    { initialProps: { source } }
  );
  return {
    ...hook,
    spec: () => hook.result.current[0].toSpec(),
    uri: () => hook.result.current[1],
    edit: () => hook.result.current[2],
  };
}

beforeEach(() => jest.clearAllMocks());

it('starts with the unedited video and no exported file', async () => {
  const { spec, uri } = await renderEdit();

  expect(spec()).toEqual({ clips: [{ source: CLIP }] });
  expect(uri()).toBeNull();
});

it('builds the same spec whatever order the methods are called in', async () => {
  const { spec, edit } = await renderEdit();

  await act(async () => {
    edit()
      .compress({ width: 720, bitrate: 2_000_000 })
      .filter(presets.noir, { type: 'vignette', amount: 0.5 })
      .append(OUTRO, (clip) => clip.trim(0, 2))
      .removeAudio()
      .crop({ x: 0, y: 0, width: 100, height: 100 })
      .trim(2, 8);
  });

  expect(spec()).toEqual({
    clips: [
      {
        source: CLIP,
        startTime: 2,
        endTime: 8,
        crop: { x: 0, y: 0, width: 100, height: 100 },
      },
      { source: OUTRO, startTime: 0, endTime: 2 },
    ],
    filters: [...presets.noir, { type: 'vignette', amount: 0.5 }],
    width: 720,
    bitrate: 2_000_000,
    removeAudio: true,
  });
});

it('replaces what a method set before, as a trimmer or slider needs', async () => {
  const { spec, edit } = await renderEdit();

  await act(async () => {
    edit().trim(2, 8).filter({ type: 'invert' }).resize({ width: 720 });
    edit().trim(1, 9).filter({ type: 'sepia' }).resize({ height: 480 });
  });

  expect(spec()).toEqual({
    clips: [{ source: CLIP, startTime: 1, endTime: 9 }],
    filters: [{ type: 'sepia' }],
    height: 480,
  });
});

it('can undo each change, or all of them', async () => {
  const { spec, edit } = await renderEdit();

  await act(async () => {
    edit().reverse().removeAudio().filter(presets.warm).compress({ width: 9 });
    edit().reverse(false).removeAudio(false).filter().compress();
  });
  expect(spec()).toEqual({ clips: [{ source: CLIP }] });

  await act(async () => {
    edit().trim(1, 2).append(OUTRO).reset();
  });
  expect(spec()).toEqual({ clips: [{ source: CLIP }] });
});

it('applies a later trim to both halves of a boomerang', async () => {
  const { spec, edit } = await renderEdit();

  await act(async () => {
    edit().boomerang().append(OUTRO).trim(0, 1);
  });

  expect(spec()).toEqual({
    clips: [
      { source: CLIP, startTime: 0, endTime: 1 },
      { source: CLIP, startTime: 0, endTime: 1, reverse: true },
      { source: OUTRO },
    ],
    removeAudio: true,
  });
});

it('throws for invalid values and keeps the edit', async () => {
  const { spec, edit } = await renderEdit();
  await act(async () => {
    edit().trim(1, 3);
  });

  expect(() => edit().trim(3, 1)).toThrow(
    expect.objectContaining({ code: 'E_INVALID_OPTIONS' })
  );
  await act(async () => {
    edit().filter({ type: 'invert' });
  });

  expect(spec().clips).toEqual([{ source: CLIP, startTime: 1, endTime: 3 }]);
});

it('exports changes made just before, and sets the uri', async () => {
  const { uri, edit } = await renderEdit();

  await act(async () => {
    edit().compress({ width: 320 });
    const result = await edit().export();
    expect(result).toEqual({ uri: 'file:///out.mp4' });
  });

  expect(native.process.mock.calls[0]![2]).toEqual({ width: 320 });
  expect(uri()).toBe('file:///out.mp4');
});

it('clears the uri when the edit changes after an export', async () => {
  const { uri, edit } = await renderEdit();
  await act(async () => {
    await edit().export();
  });

  await act(async () => {
    edit().trim(1);
  });

  expect(uri()).toBeNull();
});

it('ignores the file of an export that the edit has moved on from', async () => {
  let finish = (_result: { uri: string }) => {};
  native.process.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    })
  );
  const { uri, edit } = await renderEdit();

  await act(async () => {
    const exporting = edit().export();
    edit().trim(1);
    finish({ uri: 'file:///stale.mp4' });
    await expect(exporting).resolves.toEqual({ uri: 'file:///stale.mp4' });
  });

  expect(uri()).toBeNull();
});

it('rejects a failed export and leaves the uri empty', async () => {
  native.process.mockRejectedValueOnce(new Error('no space'));
  const { uri, edit } = await renderEdit();

  await act(async () => {
    await expect(edit().export()).rejects.toThrow('no space');
  });

  expect(uri()).toBeNull();
});

it('keeps the same methods between renders and starts again for a new source', async () => {
  const { spec, uri, edit, rerender } = await renderEdit({ uri: CLIP });
  const first = edit();
  await act(async () => {
    first.trim(1, 2);
    await first.export();
  });

  await rerender({ source: { uri: CLIP } });
  expect(edit()).toBe(first);
  expect(uri()).toBe('file:///out.mp4');

  await rerender({ source: { uri: OUTRO } });
  expect(spec()).toEqual({ clips: [{ source: { uri: OUTRO } }] });
  expect(uri()).toBeNull();
});
