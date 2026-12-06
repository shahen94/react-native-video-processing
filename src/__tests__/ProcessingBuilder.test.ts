import NativeVideoProcessing from '../NativeVideoProcessing';
import { ProcessingBuilder } from '../ProcessingBuilder';
import { filterMatrix, presets } from '../filters';
import { process } from '../VideoProcessing';

jest.mock('../NativeVideoProcessing', () => ({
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
    onProgress: jest.fn(() => ({ remove: jest.fn() })),
  },
}));

const native = NativeVideoProcessing as unknown as jest.Mocked<
  typeof NativeVideoProcessing
>;
const CLIP = 'file:///clip.mp4';
const OUTRO = 'file:///outro.mp4';

beforeEach(() => jest.clearAllMocks());

describe('building an edit', () => {
  it('starts with one clip and no output options', () => {
    expect(new ProcessingBuilder(CLIP).toSpec()).toEqual({
      clips: [{ source: CLIP }],
    });
  });

  it('combines clip and output methods into one spec', () => {
    const spec = new ProcessingBuilder(CLIP)
      .trim(2, 8)
      .crop({ x: 0, y: 280, width: 1080, height: 1080 })
      .append(OUTRO, (clip) => clip.trim(0, 2))
      .filter(presets.noir)
      .filter({ type: 'contrast', amount: 0.1 })
      .resize({ width: 720 })
      .bitrate(2_000_000)
      .toSpec();

    expect(spec).toEqual({
      clips: [
        {
          source: CLIP,
          startTime: 2,
          endTime: 8,
          crop: { x: 0, y: 280, width: 1080, height: 1080 },
        },
        { source: OUTRO, startTime: 0, endTime: 2 },
      ],
      filters: [...presets.noir, { type: 'contrast', amount: 0.1 }],
      width: 720,
      bitrate: 2_000_000,
    });
  });

  it('applies clip methods to the most recently added clip', () => {
    const spec = new ProcessingBuilder(CLIP).append(OUTRO).trim(1, 2).toSpec();

    expect(spec.clips).toEqual([
      { source: CLIP },
      { source: OUTRO, startTime: 1, endTime: 2 },
    ]);
  });
});

describe('trim', () => {
  it('narrows an earlier trim', () => {
    expect(
      new ProcessingBuilder(CLIP).trim(2, 8).trim(1, 3).toSpec().clips[0]
    ).toEqual({
      source: CLIP,
      startTime: 3,
      endTime: 5,
    });
  });

  it('keeps the earlier end when the new one is open', () => {
    expect(
      new ProcessingBuilder(CLIP).trim(2, 8).trim(1).toSpec().clips[0]
    ).toEqual({
      source: CLIP,
      startTime: 3,
      endTime: 8,
    });
  });

  it.each([
    [
      'past the current range',
      () => new ProcessingBuilder(CLIP).trim(2, 8).trim(1, 7),
    ],
    [
      'starting past the current range',
      () => new ProcessingBuilder(CLIP).trim(2, 8).trim(6),
    ],
    [
      'with the end before the start',
      () => new ProcessingBuilder(CLIP).trim(3, 1),
    ],
    ['with a negative start', () => new ProcessingBuilder(CLIP).trim(-1)],
  ])('rejects a trim %s', (_name, build) => {
    expect(build).toThrow(
      expect.objectContaining({ code: 'E_INVALID_OPTIONS' })
    );
  });
});

describe('crop', () => {
  it('narrows an earlier crop', () => {
    const clip = new ProcessingBuilder(CLIP)
      .crop({ x: 100, y: 50, width: 800, height: 600 })
      .crop({ x: 10, y: 20, width: 200, height: 100 })
      .toSpec().clips[0];

    expect(clip?.crop).toEqual({ x: 110, y: 70, width: 200, height: 100 });
  });

  it('rejects a crop outside the earlier crop', () => {
    expect(() =>
      new ProcessingBuilder(CLIP)
        .crop({ x: 0, y: 0, width: 400, height: 400 })
        .crop({ x: 300, y: 0, width: 200, height: 100 })
    ).toThrow(expect.objectContaining({ code: 'E_INVALID_OPTIONS' }));
  });
});

describe('other methods', () => {
  it('toggles reverse', () => {
    const builder = new ProcessingBuilder(CLIP).reverse();
    expect(builder.toSpec().clips[0]?.reverse).toBe(true);
    expect(builder.reverse().toSpec().clips[0]?.reverse).toBe(false);
  });

  it('builds a boomerang from the current clip, silently', () => {
    expect(
      new ProcessingBuilder(CLIP).trim(0, 1.5).boomerang().toSpec()
    ).toEqual({
      clips: [
        { source: CLIP, startTime: 0, endTime: 1.5 },
        { source: CLIP, startTime: 0, endTime: 1.5, reverse: true },
      ],
      removeAudio: true,
    });
  });

  it('replaces an earlier resize', () => {
    const spec = new ProcessingBuilder(CLIP)
      .resize({ width: 720 })
      .resize({ height: 480 })
      .toSpec();
    expect(spec).toEqual({ clips: [{ source: CLIP }], height: 480 });
  });

  it.each([
    ['an empty resize', () => new ProcessingBuilder(CLIP).resize({})],
    ['a zero bitrate', () => new ProcessingBuilder(CLIP).bitrate(0)],
  ])('rejects %s', (_name, build) => {
    expect(build).toThrow(
      expect.objectContaining({ code: 'E_INVALID_OPTIONS' })
    );
  });
});

describe('immutability', () => {
  it('leaves the builder unchanged when branching', () => {
    const base = new ProcessingBuilder(CLIP).trim(2, 8);
    const noir = base.filter(presets.noir);
    const vivid = base.filter(presets.vivid);

    expect(base.toSpec()).toEqual({
      clips: [{ source: CLIP, startTime: 2, endTime: 8 }],
    });
    expect(noir.toSpec().filters).toEqual(presets.noir);
    expect(vivid.toSpec().filters).toEqual(presets.vivid);
  });

  it('returns a copy from toSpec', () => {
    const builder = new ProcessingBuilder(CLIP).crop({
      x: 0,
      y: 0,
      width: 10,
      height: 10,
    });
    const spec = builder.toSpec();
    spec.clips[0]!.crop!.width = 999;
    spec.clips.push({ source: OUTRO });

    expect(builder.toSpec().clips).toEqual([
      { source: CLIP, crop: { x: 0, y: 0, width: 10, height: 10 } },
    ]);
  });
});

describe('plain-object specs', () => {
  it('round-trips through fromSpec and survives JSON', () => {
    const builder = new ProcessingBuilder(CLIP)
      .trim(1, 4)
      .filter(presets.warm)
      .resize({ width: 640 });
    const restored = ProcessingBuilder.fromSpec(
      JSON.parse(JSON.stringify(builder.toSpec()))
    );

    expect(restored.toSpec()).toEqual(builder.toSpec());
  });

  it('rejects a spec without clips', () => {
    expect(() => ProcessingBuilder.fromSpec({ clips: [] })).toThrow(
      expect.objectContaining({ code: 'E_INVALID_OPTIONS' })
    );
  });

  it('runs a spec through process the same way as segments and options', async () => {
    await process({
      clips: [{ source: CLIP, endTime: 2 }],
      width: 320,
      filters: presets.noir,
    });
    await process([{ source: CLIP, endTime: 2 }], {
      width: 320,
      filters: presets.noir,
    });

    const [first, second] = native.process.mock.calls;
    expect(first?.slice(1)).toEqual(second?.slice(1));
  });

  it('keeps the old process(segments) form working', async () => {
    await process([{ source: CLIP }]);
    expect(native.process.mock.calls[0]![1]).toEqual([{ source: CLIP }]);
  });
});

describe('export', () => {
  it('sends the segments and output to native code', async () => {
    const onProgress = jest.fn();
    const result = await new ProcessingBuilder(CLIP)
      .trim(1, 3)
      .filter({ type: 'invert' })
      .resize({ width: 320 })
      .removeAudio()
      .export({ onProgress });

    expect(result).toEqual({ uri: 'file:///out.mp4' });
    const [, segments, output] = native.process.mock.calls[0]!;
    expect(segments).toEqual([{ source: CLIP, startTime: 1, endTime: 3 }]);
    expect(output).toEqual({
      width: 320,
      removeAudio: true,
      effects: [
        { type: 'colorMatrix', matrix: filterMatrix([{ type: 'invert' }]) },
      ],
    });
    expect(native.onProgress).toHaveBeenCalled();
  });
});

describe('thumbnail', () => {
  it('previews the first clip with the filters, from its trimmed start', async () => {
    await new ProcessingBuilder(CLIP)
      .trim(2, 8)
      .filter(presets.noir)
      .thumbnail(1, { maxWidth: 200 });

    const [uri, times, options] = native.getThumbnails.mock.calls[0]!;
    expect(uri).toBe(CLIP);
    expect(times).toEqual([3]);
    expect(options).toMatchObject({
      maxWidth: 200,
      effects: [{ type: 'colorMatrix', matrix: filterMatrix(presets.noir) }],
    });
  });

  it('counts back from the end of a reversed clip', async () => {
    await new ProcessingBuilder(CLIP).trim(2, 8).reverse().thumbnail(1);
    expect(native.getThumbnails.mock.calls[0]![1]).toEqual([7]);
  });

  it('looks up the duration of a reversed clip without an end', async () => {
    await new ProcessingBuilder(CLIP).reverse().thumbnail(1);
    expect(native.getVideoInfo).toHaveBeenCalledWith(CLIP);
    expect(native.getThumbnails.mock.calls[0]![1]).toEqual([9]);
  });
});
