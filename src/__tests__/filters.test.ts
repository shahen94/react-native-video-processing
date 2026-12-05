import { filterMatrix, presets } from '../filters';
import { toNativeOutput, toNativeThumbnailOptions } from '../validation';
import type { Filter } from '../types';

const IDENTITY = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];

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

describe('native options', () => {
  it('sends a colour matrix only when there are filters', () => {
    expect(toNativeOutput({ filters: [] })).toEqual({});
    expect(toNativeOutput({ filters: presets.noir }).colorMatrix).toEqual(
      filterMatrix(presets.noir)
    );
  });

  it('rejects filters that are not an array', () => {
    expect(() =>
      toNativeOutput({ filters: { type: 'invert' } as unknown as Filter[] })
    ).toThrow(expect.objectContaining({ code: 'E_INVALID_OPTIONS' }));
  });

  it('passes the same matrix to thumbnails', () => {
    const native = toNativeThumbnailOptions({ filters: [{ type: 'invert' }] });
    expect(native.colorMatrix).toEqual(filterMatrix([{ type: 'invert' }]));
    expect(native).not.toHaveProperty('filters');
  });
});
