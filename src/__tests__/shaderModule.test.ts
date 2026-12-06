import { toNativeShader, type ShaderModule } from '../effects/shaderModule';

const BASE = {
  id: 'test-0123456789ab',
  formatVersion: 1,
  glsl: 'glsl source',
  msl: 'msl source',
} as const;

/** Layout spirv-cross reflects for `vec3 uA; float uB; vec2 uC; mat4 uM;`. */
const PACKED: ShaderModule = {
  ...BASE,
  params: [
    { name: 'uA', type: 'vec3', offset: 0 },
    { name: 'uB', type: 'float', offset: 12 },
    { name: 'uC', type: 'vec2', offset: 16 },
    { name: 'uM', type: 'mat4', offset: 32 },
  ],
  paramsSize: 96,
};

const MATRIX = Array.from({ length: 16 }, (_, i) => 100 + i);

describe('toNativeShader', () => {
  it('passes the sources through and sends no params for a shader without any', () => {
    const shader = toNativeShader({ ...BASE, params: [], paramsSize: 0 });
    expect(shader).toEqual({ ...BASE, params: [] });
  });

  it('packs values at their std140 offsets', () => {
    const { params } = toNativeShader(PACKED, {
      uA: [1, 2, 3],
      uB: 4,
      uC: [5, 6],
      uM: MATRIX,
    });
    expect(params).toEqual([1, 2, 3, 4, 5, 6, 0, 0, ...MATRIX]);
  });

  it('rejects a format it does not know', () => {
    expect(() =>
      toNativeShader({ ...BASE, formatVersion: 2, params: [], paramsSize: 0 })
    ).toThrow(
      expect.objectContaining({
        code: 'E_INVALID_OPTIONS',
        message: expect.stringContaining('format 2'),
      })
    );
  });

  it.each<[string, Record<string, number | number[]>, string]>([
    [
      'a missing value',
      { uA: [1, 2, 3], uC: [5, 6], uM: MATRIX },
      'needs a value for uB',
    ],
    [
      'the wrong length',
      { uA: [1, 2], uB: 4, uC: [5, 6], uM: MATRIX },
      'uA is a vec3 and takes 3 numbers, got 2',
    ],
    [
      'an unknown parameter',
      { uA: [1, 2, 3], uB: 4, uC: [5, 6], uM: MATRIX, uZ: 1 },
      'has no parameter uZ',
    ],
  ])('rejects %s', (_, values, message) => {
    expect(() => toNativeShader(PACKED, values)).toThrow(
      expect.objectContaining({
        code: 'E_INVALID_OPTIONS',
        message: expect.stringContaining(message),
      })
    );
  });
});
