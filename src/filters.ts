import { invalidOptions } from './errors';
import grainShader from './effects/generated/grain';
import vignetteShader from './effects/generated/vignette';
import {
  toNativeShader,
  type NativeShader,
  type ShaderModule,
} from './effects/shaderModule';
import { resolveSource } from './source';
import type { Filter, VideoSource } from './types';

/** Ready-made looks. They are plain filter lists, so they can be extended or combined. */
export const presets = {
  vintage: [
    { type: 'sepia', amount: 0.35 },
    { type: 'contrast', amount: -0.1 },
    { type: 'saturation', amount: -0.2 },
    { type: 'brightness', amount: 0.05 },
  ],
  noir: [{ type: 'grayscale' }, { type: 'contrast', amount: 0.35 }],
  fade: [
    { type: 'contrast', amount: -0.25 },
    { type: 'brightness', amount: 0.05 },
    { type: 'saturation', amount: -0.15 },
  ],
  vivid: [
    { type: 'saturation', amount: 0.35 },
    { type: 'contrast', amount: 0.15 },
  ],
  warm: [
    { type: 'sepia', amount: 0.2 },
    { type: 'saturation', amount: 0.15 },
    { type: 'brightness', amount: 0.03 },
  ],
} satisfies Record<string, Filter[]>;

const MAX_BLUR_RADIUS = 0.1;

const IDENTITY: Affine = [
  [1, 0, 0, 0],
  [0, 1, 0, 0],
  [0, 0, 1, 0],
];

/**
 * Combines colour filters, in order, into one colour matrix: 4 rows (R, G, B,
 * A) of 5 numbers, row-major, where the fifth number is an offset in 0–1
 * units. Values are gamma-encoded RGB, as stored in the video, like CSS
 * filters. Vignette, grain, blur, LUTs and shaders have no matrix and are rejected.
 */
export function filterMatrix(filters: Filter[]): number[] {
  return toMatrix(
    filters
      .map((filter, index) => filterAffine(filter, `filters[${index}]`))
      .reduce(compose, IDENTITY)
  );
}

/**
 * The stages native code runs, in order. Each run of adjacent colour filters
 * becomes one matrix, so a long colour preset still costs a single pass.
 */
export function toNativeEffects(filters: Filter[]): NativeEffect[] {
  const effects: NativeEffect[] = [];
  let colours: Affine | undefined;
  filters.forEach((filter, index) => {
    const label = `filters[${index}]`;
    const stage = passStage(filter, label);
    if (stage === undefined) {
      colours = compose(colours ?? IDENTITY, filterAffine(filter, label));
      return;
    }
    if (colours) {
      effects.push({ type: 'colorMatrix', matrix: toMatrix(colours) });
      colours = undefined;
    }
    if (stage) {
      effects.push(stage);
    }
  });
  if (colours) {
    effects.push({ type: 'colorMatrix', matrix: toMatrix(colours) });
  }
  return effects;
}

/** A stage of its own for non-colour filters, `null` for one with no effect, `undefined` for colour filters. */
function passStage(
  filter: Filter,
  label: string
): NativeEffect | null | undefined {
  switch (filter.type) {
    case 'vignette':
      return {
        type: 'shader',
        ...toNativeShader(vignetteShader, {
          uAmount: unitInterval(filter.amount, `${label}.amount`),
          uRadius: unitInterval(filter.radius ?? 0.5, `${label}.radius`),
        }),
      };
    case 'grain':
      return {
        type: 'shader',
        ...toNativeShader(grainShader, {
          uAmount: unitInterval(filter.amount, `${label}.amount`),
        }),
      };
    case 'blur': {
      const radius = blurRadius(filter.radius, `${label}.radius`);
      return radius > 0 ? { type: 'blur', radius } : null;
    }
    case 'lut':
      return { type: 'lut', source: lutSource(filter.source, label) };
    case 'shader':
      return {
        type: 'shader',
        ...toNativeShader(shaderModule(filter.shader, label), filter.params),
      };
    default:
      return undefined;
  }
}

function blurRadius(value: number, name: string): number {
  const radius = finite(value, name);
  if (radius < 0 || radius > MAX_BLUR_RADIUS) {
    throw invalidOptions(`${name} must be between 0 and ${MAX_BLUR_RADIUS}`);
  }
  return radius;
}

function lutSource(source: VideoSource, label: string): string {
  try {
    return resolveSource(source);
  } catch {
    throw invalidOptions(
      `${label}.source must be a .cube file URI, path or asset`
    );
  }
}

/** Without the Metro setup, importing a `.frag` file gives something other than a compiled shader. */
function shaderModule(shader: ShaderModule, label: string): ShaderModule {
  const isCompiled =
    typeof shader?.glsl === 'string' && typeof shader.msl === 'string';
  if (!isCompiled) {
    throw invalidOptions(
      `${label}.shader must be imported from a .frag file, with withShaders in metro.config.js`
    );
  }
  return shader;
}

function toMatrix(affine: Affine): number[] {
  return [
    ...affine[0].slice(0, 3),
    0,
    affine[0][3],
    ...affine[1].slice(0, 3),
    0,
    affine[1][3],
    ...affine[2].slice(0, 3),
    0,
    affine[2][3],
    0,
    0,
    0,
    1,
    0,
  ];
}

function filterAffine(filter: Filter, label: string): Affine {
  switch (filter.type) {
    case 'brightness':
      return scale(1 + adjustment(filter.amount, label));
    case 'contrast':
      return contrast(1 + adjustment(filter.amount, label));
    case 'saturation':
      return saturate(1 + adjustment(filter.amount, label));
    case 'hue':
      return hueRotate(finite(filter.degrees, `${label}.degrees`));
    case 'grayscale':
      return saturate(1 - strength(filter.amount, label));
    case 'sepia':
      return sepia(strength(filter.amount, label));
    case 'invert':
      return invert(strength(filter.amount, label));
    case 'vignette':
    case 'grain':
    case 'blur':
    case 'lut':
    case 'shader':
      throw invalidOptions(
        `${label} (${filter.type}) is not a colour filter, so it has no matrix`
      );
    default:
      throw invalidOptions(
        `${label}.type must be one of brightness, contrast, saturation, hue, grayscale, sepia, invert, vignette, grain, blur, lut or shader`
      );
  }
}

/** Applies `first`, then `second`. */
function compose(first: Affine, second: Affine): Affine {
  return second.map((row) => {
    const column = (j: number) =>
      row[0]! * first[0]![j]! +
      row[1]! * first[1]![j]! +
      row[2]! * first[2]![j]!;
    return [column(0), column(1), column(2), column(3) + row[3]!];
  }) as Affine;
}

function scale(factor: number): Affine {
  return [
    [factor, 0, 0, 0],
    [0, factor, 0, 0],
    [0, 0, factor, 0],
  ];
}

function contrast(factor: number): Affine {
  const offset = 0.5 * (1 - factor);
  return [
    [factor, 0, 0, offset],
    [0, factor, 0, offset],
    [0, 0, factor, offset],
  ];
}

function saturate(s: number): Affine {
  return [
    [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s, 0],
    [0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s, 0],
    [0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s, 0],
  ];
}

function hueRotate(degrees: number): Affine {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return [
    [
      0.213 + cos * 0.787 - sin * 0.213,
      0.715 - cos * 0.715 - sin * 0.715,
      0.072 - cos * 0.072 + sin * 0.928,
      0,
    ],
    [
      0.213 - cos * 0.213 + sin * 0.143,
      0.715 + cos * 0.285 + sin * 0.14,
      0.072 - cos * 0.072 - sin * 0.283,
      0,
    ],
    [
      0.213 - cos * 0.213 - sin * 0.787,
      0.715 - cos * 0.715 + sin * 0.715,
      0.072 + cos * 0.928 + sin * 0.072,
      0,
    ],
  ];
}

function sepia(amount: number): Affine {
  const rest = 1 - amount;
  return [
    [0.393 + 0.607 * rest, 0.769 - 0.769 * rest, 0.189 - 0.189 * rest, 0],
    [0.349 - 0.349 * rest, 0.686 + 0.314 * rest, 0.168 - 0.168 * rest, 0],
    [0.272 - 0.272 * rest, 0.534 - 0.534 * rest, 0.131 + 0.869 * rest, 0],
  ];
}

function invert(amount: number): Affine {
  const factor = 1 - 2 * amount;
  return [
    [factor, 0, 0, amount],
    [0, factor, 0, amount],
    [0, 0, factor, amount],
  ];
}

function adjustment(amount: number, label: string): number {
  const value = finite(amount, `${label}.amount`);
  if (value < -1 || value > 1) {
    throw invalidOptions(`${label}.amount must be between -1 and 1`);
  }
  return value;
}

function strength(amount: number | undefined, label: string): number {
  return unitInterval(amount ?? 1, `${label}.amount`);
}

function unitInterval(value: number, name: string): number {
  const number = finite(value, name);
  if (number < 0 || number > 1) {
    throw invalidOptions(`${name} must be between 0 and 1`);
  }
  return number;
}

function finite(value: number, name: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw invalidOptions(`${name} must be a finite number`);
  }
  return value;
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type NativeEffect =
  /** 4x5 row-major; see filterMatrix. */
  | { type: 'colorMatrix'; matrix: number[] }
  | ({ type: 'shader' } & NativeShader)
  /** Standard deviation as a fraction of the frame's shorter side. */
  | { type: 'blur'; radius: number }
  /** A `.cube` file, resolved like a video source. */
  | { type: 'lut'; source: string };

/** Three rows (R, G, B) of [r, g, b, offset]. */
type Affine = [AffineRow, AffineRow, AffineRow];

type AffineRow = [number, number, number, number];
