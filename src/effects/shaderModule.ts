import { invalidOptions } from '../errors';

/** Native code rejects shader modules built for a format it doesn't know. */
export const SHADER_FORMAT_VERSION = 1;

/**
 * Packs parameter values into the std140 layout of the shader's `Params` block. Android uploads
 * the floats as a `vec4` array and iOS as a Metal buffer, so both read the same offsets.
 */
export function toNativeShader(
  module: ShaderModule,
  values: ShaderParams = {}
): NativeShader {
  const isSupportedFormat = module.formatVersion === SHADER_FORMAT_VERSION;
  if (!isSupportedFormat) {
    throw invalidOptions(
      `Shader ${module.id} uses format ${module.formatVersion}; this version supports ${SHADER_FORMAT_VERSION}`
    );
  }
  const params = new Array<number>(module.paramsSize / 4).fill(0);
  for (const param of module.params) {
    const value = values[param.name];
    if (value === undefined) {
      throw invalidOptions(
        `Shader ${module.id} needs a value for ${param.name}`
      );
    }
    const components = typeof value === 'number' ? [value] : value;
    const expected = COMPONENT_COUNTS[param.type];
    if (components.length !== expected) {
      throw invalidOptions(
        `${param.name} is a ${param.type} and takes ${expected} numbers, got ${components.length}`
      );
    }
    if (!components.every(Number.isFinite)) {
      throw invalidOptions(`${param.name} must be made of finite numbers`);
    }
    components.forEach((component, index) => {
      params[param.offset / 4 + index] = component;
    });
  }
  const unknown = Object.keys(values).filter(
    (name) => !module.params.some((param) => param.name === name)
  );
  if (unknown.length > 0) {
    throw invalidOptions(
      `Shader ${module.id} has no parameter ${unknown.join(', ')}`
    );
  }
  return {
    id: module.id,
    formatVersion: module.formatVersion,
    glsl: module.glsl,
    msl: module.msl,
    params,
  };
}

/** A mat4 is four std140 columns of 16 bytes each, so its components are contiguous. */
const COMPONENT_COUNTS: Record<ShaderParamType, number> = {
  float: 1,
  vec2: 2,
  vec3: 3,
  vec4: 4,
  mat4: 16,
};

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ShaderParamType = 'float' | 'vec2' | 'vec3' | 'vec4' | 'mat4';

/** Values by parameter name: a number for a `float`, an array for vectors and matrices. */
export type ShaderParams = Record<string, number | readonly number[]>;

/** A compiled shader, as `shader-compiler/index.js` returns it. */
export type ShaderModule = {
  readonly id: string;
  readonly formatVersion: number;
  /** GLSL ES 1.00 fragment shader for Android. */
  readonly glsl: string;
  /** Metal fragment shader for iOS. */
  readonly msl: string;
  readonly params: readonly {
    readonly name: string;
    readonly type: ShaderParamType;
    /** Byte offset in the std140 `Params` block. */
    readonly offset: number;
  }[];
  /** Byte size of the `Params` block, rounded up to 16. */
  readonly paramsSize: number;
};

export type NativeShader = {
  id: string;
  formatVersion: number;
  glsl: string;
  msl: string;
  /** The `Params` block as floats, in std140 layout. */
  params: number[];
};
