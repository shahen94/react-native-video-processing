import { filterMatrix, presets, toNativeEffects } from '../filters';
import { toNativeOutput, toNativeThumbnailOptions } from '../validation';
import type { ShaderModule } from '../effects/shaderModule';
import type { Filter } from '../types';

const IDENTITY = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];

const CUSTOM: ShaderModule = {
  id: 'custom-0123456789ab',
  formatVersion: 1,
  glsl: 'glsl source',
  msl: 'msl source',
  params: [{ name: 'uAmount', type: 'float', offset: 0 }],
  paramsSize: 16,
};

function apply(matrix: number[], [r, g, b]: number[]): number[] {
  return [0, 1, 2].map(
    (row) =>
      matrix[row * 5]! * r! +
      matrix[row * 5 + 1]! * g! +
      matrix[row * 5 + 2]! * b! +
      matrix[row * 5 + 4]!
  );
}

function expectMatrixClose(actual: number[], expected: number[]) {
  expect(actual).toHaveLength(20);
  actual.forEach((value, i) => expect(value).toBeCloseTo(expected[i]!, 6));
}

describe('filterMatrix', () => {
  it('is the identity without filters', () => {
    expect(filterMatrix([])).toEqual(IDENTITY);
  });

  it.each<[string, Filter]>([
    ['brightness', { type: 'brightness', amount: 0 }],
    ['contrast', { type: 'contrast', amount: 0 }],
    ['saturation', { type: 'saturation', amount: 0 }],
    ['hue', { type: 'hue', degrees: 0 }],
    ['full hue turn', { type: 'hue', degrees: 360 }],
    ['grayscale', { type: 'grayscale', amount: 0 }],
    ['sepia', { type: 'sepia', amount: 0 }],
    ['invert', { type: 'invert', amount: 0 }],
  ])('leaves video unchanged for a neutral %s', (_name, filter) => {
    expectMatrixClose(filterMatrix([filter]), IDENTITY);
  });

  it('scales channels for brightness', () => {
    expect(
      apply(filterMatrix([{ type: 'brightness', amount: 0.2 }]), [0.5, 0.25, 0])
    ).toEqual([0.6, 0.3, 0]);
  });

  it('stretches around mid grey for contrast', () => {
    const matrix = filterMatrix([{ type: 'contrast', amount: 0.5 }]);
    expect(apply(matrix, [0.5, 0.5, 0.5])).toEqual([0.5, 0.5, 0.5]);
    expect(apply(matrix, [1, 0, 0.75])).toEqual([1.25, -0.25, 0.875]);
  });

  it('turns colours grey with grayscale, the same as fully desaturating', () => {
    const grayscale = filterMatrix([{ type: 'grayscale' }]);
    expectMatrixClose(
      grayscale,
      filterMatrix([{ type: 'saturation', amount: -1 }])
    );
    const [r, g, b] = apply(grayscale, [0.8, 0.2, 0.4]);
    expect(r).toBeCloseTo(g!, 6);
    expect(g).toBeCloseTo(b!, 6);
    expect(r).toBeCloseTo(0.213 * 0.8 + 0.715 * 0.2 + 0.072 * 0.4, 6);
  });

  it('flips channels with invert', () => {
    expect(apply(filterMatrix([{ type: 'invert' }]), [1, 0.25, 0])).toEqual([
      0, 0.75, 1,
    ]);
  });

  it('uses the W3C sepia matrix', () => {
    const [r, g, b] = apply(filterMatrix([{ type: 'sepia' }]), [1, 1, 1]);
    expect(r).toBeCloseTo(0.393 + 0.769 + 0.189, 6);
    expect(g).toBeCloseTo(0.349 + 0.686 + 0.168, 6);
    expect(b).toBeCloseTo(0.272 + 0.534 + 0.131, 6);
  });

  it('keeps luminance when rotating hue', () => {
    const luma = ([r, g, b]: number[]) => 0.213 * r! + 0.715 * g! + 0.072 * b!;
    const colour = [0.9, 0.3, 0.1];
    expect(
      luma(apply(filterMatrix([{ type: 'hue', degrees: 120 }]), colour))
    ).toBeCloseTo(luma(colour), 4);
  });

  it('applies filters in order', () => {
    const brighterThenContrast = filterMatrix([
      { type: 'brightness', amount: 0.2 },
      { type: 'contrast', amount: 0.5 },
    ]);
    const contrastThenBrighter = filterMatrix([
      { type: 'contrast', amount: 0.5 },
      { type: 'brightness', amount: 0.2 },
    ]);
    expect(apply(brighterThenContrast, [0, 0, 0])[0]).toBeCloseTo(-0.25, 6);
    expect(apply(contrastThenBrighter, [0, 0, 0])[0]).toBeCloseTo(-0.3, 6);
  });

  it('leaves alpha untouched', () => {
    expect(filterMatrix(presets.vintage).slice(15)).toEqual([0, 0, 0, 1, 0]);
  });

  it.each<[string, Filter]>([
    ['an adjustment above 1', { type: 'brightness', amount: 1.5 }],
    ['an adjustment below -1', { type: 'contrast', amount: -2 }],
    ['a strength above 1', { type: 'sepia', amount: 1.2 }],
    ['a negative strength', { type: 'grayscale', amount: -0.1 }],
    ['a NaN hue', { type: 'hue', degrees: Number.NaN }],
    ['an unknown type', { type: 'blur', amount: 1 } as unknown as Filter],
  ])('rejects %s with E_INVALID_OPTIONS', (_name, filter) => {
    expect(() => filterMatrix([filter])).toThrow(
      expect.objectContaining({ code: 'E_INVALID_OPTIONS' })
    );
  });

  it('names the failing filter', () => {
    expect(() =>
      filterMatrix([{ type: 'grayscale' }, { type: 'brightness', amount: 3 }])
    ).toThrow('filters[1].amount must be between -1 and 1');
  });
});

describe('presets', () => {
  it.each(Object.entries(presets))(
    '%s builds a valid matrix',
    (_name, filters) => {
      expect(filterMatrix(filters)).toHaveLength(20);
    }
  );

  it('noir is black and white', () => {
    const [r, g, b] = apply(filterMatrix(presets.noir), [0.9, 0.2, 0.4]);
    expect(r).toBeCloseTo(g!, 6);
    expect(g).toBeCloseTo(b!, 6);
  });
});

describe('toNativeEffects', () => {
  it('merges adjacent colour filters into one matrix', () => {
    expect(toNativeEffects(presets.noir)).toEqual([
      { type: 'colorMatrix', matrix: filterMatrix(presets.noir) },
    ]);
  });

  it('keeps the order around shader filters', () => {
    const effects = toNativeEffects([
      { type: 'sepia' },
      { type: 'invert' },
      { type: 'vignette', amount: 0.4 },
      { type: 'contrast', amount: 0.2 },
      { type: 'grain', amount: 0.3 },
    ]);
    expect(effects.map(stageName)).toEqual([
      'colorMatrix',
      'vignette',
      'colorMatrix',
      'grain',
    ]);
    expect(effects[0]).toEqual({
      type: 'colorMatrix',
      matrix: filterMatrix([{ type: 'sepia' }, { type: 'invert' }]),
    });
    expect(effects[2]).toEqual({
      type: 'colorMatrix',
      matrix: filterMatrix([{ type: 'contrast', amount: 0.2 }]),
    });
  });

  it('packs the vignette amount and radius, with radius 0.5 by default', () => {
    const [custom] = toNativeEffects([
      { type: 'vignette', amount: 0.4, radius: 0.2 },
    ]);
    const [fallback] = toNativeEffects([{ type: 'vignette', amount: 0.4 }]);
    expect(custom).toMatchObject({ type: 'shader', params: [0.4, 0.2, 0, 0] });
    expect(fallback).toMatchObject({ params: [0.4, 0.5, 0, 0] });
  });

  it('packs the grain amount', () => {
    const [grain] = toNativeEffects([{ type: 'grain', amount: 0.3 }]);
    expect(grain).toMatchObject({ type: 'shader', params: [0.3, 0, 0, 0] });
  });

  it.each<[string, Filter, string]>([
    [
      'a vignette amount above 1',
      { type: 'vignette', amount: 1.5 },
      'filters[0].amount must be between 0 and 1',
    ],
    [
      'a negative vignette radius',
      { type: 'vignette', amount: 0.5, radius: -0.1 },
      'filters[0].radius must be between 0 and 1',
    ],
    [
      'a missing grain amount',
      { type: 'grain' } as unknown as Filter,
      'filters[0].amount must be a finite number',
    ],
  ])('rejects %s', (_, filter, message) => {
    expect(() => toNativeEffects([filter])).toThrow(
      expect.objectContaining({ code: 'E_INVALID_OPTIONS', message })
    );
  });

  it('sends blur as its own stage, splitting the colour filters around it', () => {
    const effects = toNativeEffects([
      { type: 'sepia' },
      { type: 'blur', radius: 0.02 },
      { type: 'invert' },
    ]);
    expect(effects.map(stageName)).toEqual([
      'colorMatrix',
      'blur',
      'colorMatrix',
    ]);
    expect(effects[1]).toEqual({ type: 'blur', radius: 0.02 });
  });

  it('drops a blur with no radius', () => {
    expect(toNativeEffects([{ type: 'blur', radius: 0 }])).toEqual([]);
  });

  it('rejects a blur radius above 0.1', () => {
    expect(() => toNativeEffects([{ type: 'blur', radius: 0.2 }])).toThrow(
      expect.objectContaining({
        code: 'E_INVALID_OPTIONS',
        message: 'filters[0].radius must be between 0 and 0.1',
      })
    );
  });

  it('resolves a LUT source like a video source', () => {
    expect(
      toNativeEffects([{ type: 'lut', source: '/luts/teal orange.cube' }])
    ).toEqual([{ type: 'lut', source: 'file:///luts/teal%20orange.cube' }]);
  });

  it('rejects a LUT without a source', () => {
    expect(() => toNativeEffects([{ type: 'lut', source: ' ' }])).toThrow(
      expect.objectContaining({
        code: 'E_INVALID_OPTIONS',
        message: 'filters[0].source must be a .cube file URI, path or asset',
      })
    );
  });

  it('packs the params of a custom shader', () => {
    const [effect] = toNativeEffects([
      { type: 'shader', shader: CUSTOM, params: { uAmount: 0.6 } },
    ]);
    expect(effect).toEqual({
      type: 'shader',
      id: CUSTOM.id,
      formatVersion: 1,
      glsl: CUSTOM.glsl,
      msl: CUSTOM.msl,
      params: [0.6, 0, 0, 0],
    });
  });

  it.each<[string, Filter, string]>([
    [
      'a .frag import that Metro did not compile',
      { type: 'shader', shader: 7 as unknown as ShaderModule },
      'filters[0].shader must be imported from a .frag file',
    ],
    [
      'a missing param',
      { type: 'shader', shader: CUSTOM },
      'needs a value for uAmount',
    ],
    [
      'a param that is not a number',
      { type: 'shader', shader: CUSTOM, params: { uAmount: NaN } },
      'uAmount must be made of finite numbers',
    ],
  ])('rejects %s', (_, filter, message) => {
    expect(() => toNativeEffects([filter])).toThrow(
      expect.objectContaining({
        code: 'E_INVALID_OPTIONS',
        message: expect.stringContaining(message),
      })
    );
  });

  it('labels errors with the position in the whole list', () => {
    expect(() =>
      toNativeEffects([
        { type: 'grain', amount: 0.2 },
        { type: 'brightness', amount: 3 },
      ])
    ).toThrow(
      expect.objectContaining({
        message: 'filters[1].amount must be between -1 and 1',
      })
    );
  });
});

describe('filterMatrix with shader filters', () => {
  it('rejects them, since they have no matrix', () => {
    expect(() => filterMatrix([{ type: 'vignette', amount: 0.3 }])).toThrow(
      expect.objectContaining({
        code: 'E_INVALID_OPTIONS',
        message:
          'filters[0] (vignette) is not a colour filter, so it has no matrix',
      })
    );
  });
});

describe('native options', () => {
  it('sends effects only when there are filters', () => {
    expect(toNativeOutput({ filters: [] })).toEqual({});
    expect(toNativeOutput({ filters: presets.noir }).effects).toEqual(
      toNativeEffects(presets.noir)
    );
  });

  it('rejects filters that are not an array', () => {
    expect(() =>
      toNativeOutput({ filters: { type: 'invert' } as unknown as Filter[] })
    ).toThrow(expect.objectContaining({ code: 'E_INVALID_OPTIONS' }));
  });

  it('passes the same effects to thumbnails', () => {
    const filters: Filter[] = [
      { type: 'invert' },
      { type: 'grain', amount: 0.2 },
    ];
    const native = toNativeThumbnailOptions({ filters });
    expect(native.effects).toEqual(toNativeEffects(filters));
    expect(native).not.toHaveProperty('filters');
  });
});

function stageName(effect: ReturnType<typeof toNativeEffects>[number]): string {
  return effect.type === 'shader' ? effect.id.split('-')[0]! : effect.type;
}
