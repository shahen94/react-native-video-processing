import { Platform } from 'react-native';
import {
  boomerang,
  compress,
  crop,
  filterMatrix,
  getThumbnail,
  getThumbnails,
  getVideoInfo,
  merge,
  presets,
  ProcessingBuilder,
  reverse,
  trim,
  type Filter,
  type VideoInfo,
  type VideoSource,
} from 'react-native-video-processing';
import NativeVideoProcessing from '../../src/NativeVideoProcessing';
import {
  toNativeShader,
  type NativeShader,
} from '../../src/effects/shaderModule';
import { toNativeOutput, toNativeSegment } from '../../src/validation';
import {
  averageColour,
  luminanceSpread,
  readPng,
  SAMPLE_RADIUS,
  type Png,
  type Rgb,
} from './pixels';
import fillShader from './shaders/fill.frag';
import flipShader from './shaders/flip.frag';
import invertShader from './shaders/invert.frag';
import timeShader from './shaders/time.frag';
import uvShader from './shaders/uv.frag';

const landscape = require('../assets/fixtures/landscape.mp4');
const portrait = require('../assets/fixtures/portrait.mp4');
const silent = require('../assets/fixtures/silent.mp4');
const patches = require('../assets/fixtures/patches.mp4');
const rotateLut = require('../assets/fixtures/rotate.cube');

const DURATION_TOLERANCE = 0.15;
const BITRATE_TOLERANCE = 1.3;
const CASE_TIMEOUT_MS = 120_000;
const COLOUR_TOLERANCE = 8;
/** Grain is noise the encoder can't predict; at the default bitrate it smooths most of it away. */
const GRAIN_BITRATE = 4_000_000;
const MIN_GRAIN_SPREAD = 4;
/** Every patch centre is halfway from the frame's centre to a corner. */
const VIGNETTE: Filter = { type: 'vignette', amount: 0.6, radius: 0 };
/** σ = 0.04 × the 240 px shorter side of the patches clip. */
const BLUR: Filter = { type: 'blur', radius: 0.04 };
const BLUR_SIGMA_PX = 9.6;
/** The red patch's right and bottom edges, and a point about one σ inside each. */
const BLUR_SAMPLES = [
  { point: [150, 60], across: 'green', axis: 'x', edge: 160 },
  { point: [80, 110], across: 'blue', axis: 'y', edge: 120 },
] as const;
const PATCH_CENTRES = {
  red: [80, 60],
  green: [240, 60],
  blue: [80, 180],
  grey: [240, 180],
} as const;

class SkipCase extends Error {}

/**
 * Runs every public API against the bundled fixtures and checks the output
 * the way a user would see it: real files, read back through getVideoInfo.
 */
export const cases: Case[] = [
  {
    name: 'getVideoInfo: landscape',
    run: async () => {
      const info = await getVideoInfo(landscape);
      expectDuration(info, 3);
      expectSize(info, 1280, 720);
      expect(info.hasAudio, 'has audio');
      expect(
        Math.abs(info.frameRate - 30) < 1,
        `frameRate ${info.frameRate} ≈ 30`
      );
      expect(info.fileSize > 0, 'fileSize > 0');
      return describe(info);
    },
  },
  {
    name: 'getVideoInfo: rotated portrait reports display size',
    run: async () => {
      const info = await getVideoInfo(portrait);
      expectSize(info, 720, 1280);
      expect(
        info.rotation % 180 === 90,
        `rotation ${info.rotation} is sideways`
      );
      return describe(info);
    },
  },
  {
    name: 'getVideoInfo: no audio track',
    run: async () => {
      const info = await getVideoInfo(silent);
      expectSize(info, 640, 480);
      expect(!info.hasAudio, 'has no audio');
      return describe(info);
    },
  },
  {
    name: 'getThumbnails: count, bounded size',
    run: async () => {
      const thumbnails = await getThumbnails(
        landscape,
        { count: 3 },
        { maxWidth: 320 }
      );
      expect(thumbnails.length === 3, `3 thumbnails, got ${thumbnails.length}`);
      for (const t of thumbnails) {
        expect(
          t.width <= 320 && t.width > t.height,
          `${t.width}x${t.height} fits 320 wide, landscape`
        );
        expect(t.uri.startsWith('file://'), 'file URI');
      }
      return thumbnails
        .map((t) => `${t.time.toFixed(2)}s ${t.width}x${t.height}`)
        .join(', ');
    },
  },
  {
    name: 'getThumbnail: rotated portrait is upright',
    run: async () => {
      const t = await getThumbnail(portrait, 1, {
        maxHeight: 400,
        format: 'png',
      });
      expect(t.height > t.width, `${t.width}x${t.height} is portrait`);
      expect(t.uri.endsWith('.png'), 'png file');
      return `${t.width}x${t.height}`;
    },
  },
  {
    name: 'getThumbnail: past the end returns the last frame',
    run: async () => {
      const t = await getThumbnail(landscape, 10);
      return `${t.width}x${t.height}`;
    },
  },
  {
    name: 'trim 1s–2.5s keeps size and audio',
    run: async () => {
      const info = await getVideoInfo(
        await trim(landscape, { startTime: 1, endTime: 2.5 })
      );
      expectDuration(info, 1.5);
      expectSize(info, 1280, 720);
      expect(info.hasAudio, 'has audio');
      return describe(info);
    },
  },
  {
    name: 'compress to 640 wide without audio',
    run: async () => {
      const info = await getVideoInfo(
        await compress(landscape, { width: 640, removeAudio: true })
      );
      expectSize(info, 640, 360);
      expect(!info.hasAudio, 'audio removed');
      expectDuration(info, 3);
      return describe(info);
    },
  },
  {
    name: 'crop landscape',
    run: async () => {
      const info = await getVideoInfo(
        await crop(landscape, { x: 100, y: 50, width: 400, height: 200 })
      );
      expectSize(info, 400, 200);
      return describe(info);
    },
  },
  {
    name: 'crop rotated portrait uses display coordinates',
    run: async () => {
      const info = await getVideoInfo(
        await crop(
          portrait,
          { x: 0, y: 0, width: 720, height: 640 },
          { endTime: 1 }
        )
      );
      expectSize(info, 720, 640);
      expectDuration(info, 1);
      return describe(info);
    },
  },
  {
    name: 'merge clips of different sizes, one silent',
    run: async () => {
      const info = await getVideoInfo(await merge([landscape, silent]));
      expectDuration(info, 5);
      expectSize(info, 1280, 720);
      expect(info.hasAudio, 'keeps audio');
      return describe(info);
    },
  },
  {
    name: 'reverse',
    run: async () => {
      const info = await getVideoInfo(await reverse(landscape));
      expectDuration(info, 3);
      expectSize(info, 1280, 720);
      expect(!info.hasAudio, 'reversed output is silent');
      return describe(info);
    },
  },
  {
    name: 'boomerang 0–1s',
    run: async () => {
      const info = await getVideoInfo(
        await boomerang(landscape, { endTime: 1 })
      );
      expectDuration(info, 2);
      return describe(info);
    },
  },
  {
    name: 'compress to 640 wide shrinks the file',
    run: async ({ isVirtualDevice }) => {
      skipOnVirtualDevice(isVirtualDevice);
      const source = await getVideoInfo(landscape);
      const output = await getVideoInfo(
        await compress(landscape, { width: 640, removeAudio: true })
      );
      const ratio = output.bitrate / source.bitrate;
      expect(
        ratio <= 0.5,
        `bitrate ${kbps(output.bitrate)} at most half of ${kbps(source.bitrate)}`
      );
      return `${kbps(source.bitrate)} → ${kbps(output.bitrate)}`;
    },
  },
  {
    name: 'an explicit bitrate is respected',
    run: async ({ isVirtualDevice }) => {
      skipOnVirtualDevice(isVirtualDevice);
      const target = 400_000;
      const output = await getVideoInfo(
        await compress(landscape, { bitrate: target, removeAudio: true })
      );
      expect(
        output.bitrate <= target * BITRATE_TOLERANCE,
        `bitrate ${kbps(output.bitrate)} within ${BITRATE_TOLERANCE}× of ${kbps(target)}`
      );
      return `target ${kbps(target)}, got ${kbps(output.bitrate)}`;
    },
  },
  {
    name: 'progress is reported up to 1',
    run: async () => {
      const values: number[] = [];
      await compress(landscape, {
        width: 320,
        onProgress: (p) => values.push(p),
      });
      expect(values.length > 0, 'got progress events');
      expect(
        values.every((v) => v >= 0 && v <= 1),
        'values within 0–1'
      );
      expect(
        values[values.length - 1]! > 0.95,
        `last value ${values[values.length - 1]} ≈ 1`
      );
      return `${values.length} events`;
    },
  },
  {
    name: 'abort rejects with E_CANCELLED',
    run: async () => {
      const controller = new AbortController();
      const job = merge([landscape, landscape, landscape], {
        signal: controller.signal,
      });
      controller.abort();
      const code = await job.then(
        () => 'resolved',
        (error) => error.code
      );
      expect(code === 'E_CANCELLED', `got ${code}`);
      return code;
    },
  },
  {
    name: 'crop outside the frame rejects with E_INVALID_OPTIONS',
    run: async () => {
      const code = await crop(landscape, {
        x: 1000,
        y: 0,
        width: 400,
        height: 100,
      }).then(
        () => 'resolved',
        (error) => error.code
      );
      expect(code === 'E_INVALID_OPTIONS', `got ${code}`);
      return code;
    },
  },
  {
    name: 'start past the end rejects with E_INVALID_OPTIONS',
    run: async () => {
      const code = await trim(landscape, { startTime: 30 }).then(
        () => 'resolved',
        (error) => error.code
      );
      expect(code === 'E_INVALID_OPTIONS', `got ${code}`);
      return code;
    },
  },
  {
    name: 'builder: trim, crop, filter and resize in one export',
    run: async () => {
      const output = await new ProcessingBuilder(landscape)
        .trim(0.5, 2.5)
        .crop({ x: 0, y: 0, width: 640, height: 360 })
        .filter(presets.noir)
        .resize({ width: 320 })
        .export();
      const info = await getVideoInfo(output);
      expectDuration(info, 2);
      expectSize(info, 320, 180);
      const frame = await readPng(
        (await getThumbnail(output, 1, { format: 'png' })).uri
      );
      const [r, g, b] = averageColour(frame, 40, 90).map(Math.round) as Rgb;
      const isGrey = Math.max(r, g, b) - Math.min(r, g, b) <= COLOUR_TOLERANCE;
      expect(isGrey, `noir frame ${r},${g},${b} is grey`);
      return describe(info);
    },
  },
  {
    name: 'builder: a JSON spec merges two trimmed clips',
    run: async () => {
      const stored = JSON.stringify(
        new ProcessingBuilder(landscape)
          .trim(0, 1)
          .append(silent, (clip) => clip.trim(0, 1))
          .toSpec()
      );
      const output = await ProcessingBuilder.fromSpec(
        JSON.parse(stored)
      ).export();
      const info = await getVideoInfo(output);
      expectDuration(info, 2);
      expectSize(info, 1280, 720);
      return describe(info);
    },
  },
  {
    name: 'filters: no filters keep the source colours',
    run: async ({ isVirtualDevice }) => {
      const isAndroidEmulator = isVirtualDevice && Platform.OS === 'android';
      if (isAndroidEmulator) {
        throw new SkipCase(
          'Skipped: the Android emulator decodes video to RGB as BT.601 whatever its colour tags say'
        );
      }
      const source = await patchColours(patches);
      const output = await exportedPatchColours([]);
      return checkColours(output, source);
    },
  },
  filterCase('brightness', [{ type: 'brightness', amount: 0.3 }]),
  filterCase('contrast', [{ type: 'contrast', amount: 0.4 }]),
  filterCase('saturation', [{ type: 'saturation', amount: -0.6 }]),
  filterCase('hue', [{ type: 'hue', degrees: 90 }]),
  filterCase('grayscale', [{ type: 'grayscale' }]),
  filterCase('sepia', [{ type: 'sepia' }]),
  filterCase('invert', [{ type: 'invert' }]),
  filterCase('vintage preset', presets.vintage),
  {
    name: 'filters: vignette darkens towards the corners',
    run: async () => {
      // Halfway to the corners, smoothstep(0, 1, 0.5) = 0.5, so the patches are scaled by 1 - 0.6 * 0.5.
      const unfiltered = await exportedPatchColours([]);
      const output = await exportedPatchColours([VIGNETTE]);
      const sameShade: Filter[] = [{ type: 'brightness', amount: -0.3 }];
      return checkColours(output, expectedColours(unfiltered, sameShade));
    },
  },
  {
    name: 'filters: grain adds noise and keeps the average',
    run: async () => {
      const unfiltered = await exportedPatchColours([]);
      const output = await compress(patches, {
        filters: [{ type: 'grain', amount: 0.5 }],
        removeAudio: true,
        bitrate: GRAIN_BITRATE,
      });
      const png = await readPng(
        (await getThumbnail(output, 1, { format: 'png' })).uri
      );
      const [x, y] = PATCH_CENTRES.grey;
      const average = averageColour(png, x, y).map(Math.round);
      const want = unfiltered.grey.map(Math.round);
      const isAverageKept = average.every(
        (value, channel) => Math.abs(value - want[channel]!) <= COLOUR_TOLERANCE
      );
      expect(isAverageKept, `grey ${average.join(',')} ≈ ${want.join(',')}`);
      const spread = luminanceSpread(png, x, y);
      expect(
        spread >= MIN_GRAIN_SPREAD,
        `grey spread ${spread.toFixed(1)} ≥ ${MIN_GRAIN_SPREAD}`
      );
      return `grey ${average.join(',')}, spread ${spread.toFixed(1)}`;
    },
  },
  {
    name: 'filters: blur falls off like a Gaussian of its radius',
    run: async () => {
      const unfiltered = await exportedPatchColours([]);
      const png = await exportedFrame([BLUR]);
      const report: string[] = [];
      for (const { point, across, axis, edge } of BLUR_SAMPLES) {
        const [x, y] = point;
        const share = edgeShare(axis === 'x' ? x : y, edge, BLUR_SIGMA_PX);
        const want = unfiltered.red.map(
          (red, channel) => red + (unfiltered[across][channel]! - red) * share
        );
        const got = averageColour(png, x, y).map(Math.round);
        const isClose = got.every(
          (value, channel) =>
            Math.abs(value - want[channel]!) <= COLOUR_TOLERANCE
        );
        expect(
          isClose,
          `${axis} edge ${got.join(',')} ≈ ${want.map(Math.round).join(',')}`
        );
        report.push(`${axis} ${got.join(',')}`);
      }
      return report.join('  ');
    },
  },
  {
    name: 'filters: a LUT maps colours through the .cube file',
    run: async () => {
      const unfiltered = await exportedPatchColours([]);
      const output = await exportedPatchColours([
        { type: 'lut', source: rotateLut },
      ]);
      const rotated = Object.fromEntries(
        Object.entries(unfiltered).map(([patch, [r, g, b]]) => [
          patch,
          [g, b, r],
        ])
      ) as PatchColours;
      return checkColours(output, rotated);
    },
  },
  {
    name: 'filters: a missing LUT file rejects with E_SOURCE',
    run: async () => {
      const filters: Filter[] = [
        { type: 'lut', source: 'file:///missing/look.cube' },
      ];
      const exportCode = await errorCode(compress(patches, { filters }));
      expect(exportCode === 'E_SOURCE', `export got ${exportCode}`);
      const thumbnailCode = await errorCode(
        getThumbnail(patches, 0, { filters })
      );
      expect(thumbnailCode === 'E_SOURCE', `thumbnail got ${thumbnailCode}`);
      return exportCode;
    },
  },
  {
    name: 'filters: thumbnails run blur and LUTs like the export',
    run: async () => {
      const filters: Filter[] = [{ type: 'lut', source: rotateLut }, BLUR];
      const preview = await patchColours(patches, filters);
      const exported = await exportedPatchColours(filters);
      return checkColours(preview, exported);
    },
  },
  {
    name: 'filters: thumbnails run shader filters like the export',
    run: async () => {
      const preview = await patchColours(patches, [VIGNETTE]);
      const exported = await exportedPatchColours([VIGNETTE]);
      return checkColours(preview, exported);
    },
  },
  {
    name: 'filters: thumbnails preview the same colours',
    run: async () => {
      const filters: Filter[] = [{ type: 'invert' }];
      const source = await patchColours(patches);
      const preview = await patchColours(patches, filters);
      return checkColours(preview, expectedColours(source, filters));
    },
  },
  {
    name: 'shaders: invert matches the JS maths',
    run: async () => {
      const unfiltered = await exportedPatchColours([]);
      const output = await exportedPatchColours([
        { type: 'shader', shader: invertShader },
      ]);
      return checkColours(
        output,
        expectedColours(unfiltered, [{ type: 'invert' }])
      );
    },
  },
  {
    name: 'shaders: uv runs from the top left',
    run: async () => {
      const output = await exportedPatchColours([
        { type: 'shader', shader: uvShader },
      ]);
      return checkColours(output, {
        red: [64, 64, 0],
        green: [191, 64, 0],
        blue: [64, 191, 0],
        grey: [191, 191, 0],
      });
    },
  },
  {
    name: 'shaders: parameters reach the shader',
    run: async () => {
      const output = await exportedPatchColours([
        {
          type: 'shader',
          shader: fillShader,
          params: { uColour: [0.2, 0.4, 0.6], uStrength: 0.5 },
        },
      ]);
      const fill: Rgb = [25.5, 51, 76.5];
      return checkColours(output, {
        red: fill,
        green: fill,
        blue: fill,
        grey: fill,
      });
    },
  },
  {
    name: 'shaders: texture() reads the frame the right way up',
    run: async () => {
      const filters: Filter[] = [{ type: 'shader', shader: flipShader }];
      const unfiltered = await exportedPatchColours([]);
      const exported = await exportedPatchColours(filters);
      checkColours(exported, {
        red: unfiltered.blue,
        green: unfiltered.grey,
        blue: unfiltered.red,
        grey: unfiltered.green,
      });
      return checkColours(await patchColours(patches, filters), exported);
    },
  },
  {
    name: 'shaders: uTime is the output time',
    run: async () => {
      const { uri: output } = await compress(patches, {
        filters: [{ type: 'shader', shader: timeShader }],
      });
      const report: string[] = [];
      for (const seconds of [0.5, 1.5]) {
        const colours = await patchColours(output, undefined, seconds);
        const red = (seconds / 2) * 255;
        checkColours(colours, {
          red: [red, 0, 0],
          green: [red, 0, 0],
          blue: [red, 0, 0],
          grey: [red, 0, 0],
        });
        report.push(`${seconds}s red ${Math.round(colours.red[0])}`);
      }
      return report.join(', ');
    },
  },
  {
    name: 'shaders: native code rejects an unknown format',
    run: async () => {
      const shader = { ...toNativeShader(invertShader), formatVersion: 2 };
      const code = await exportWithShaders(patches, [shader]).then(
        () => 'resolved',
        (error) => error.code
      );
      expect(code === 'E_INVALID_OPTIONS', `got ${code}`);
      return code;
    },
  },
];

export async function runSelfTest(
  environment: TestEnvironment,
  onResult: (result: CaseResult) => void
): Promise<CaseResult[]> {
  const results: CaseResult[] = [];
  for (const testCase of cases) {
    const started = Date.now();
    const result = await runCase(testCase, environment);
    results.push({ ...result, ms: Date.now() - started });
    const finished = results[results.length - 1]!;
    console.log(`SELFTEST_CASE ${JSON.stringify(finished)}`);
    onResult(finished);
  }
  return results;
}

async function runCase(
  testCase: Case,
  environment: TestEnvironment
): Promise<Omit<CaseResult, 'ms'>> {
  const { name } = testCase;
  try {
    const detail = await withTimeout(
      testCase.run(environment),
      CASE_TIMEOUT_MS
    );
    return { name, passed: true, skipped: false, detail };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    const skipped = error instanceof SkipCase;
    return { name, passed: skipped, skipped, detail };
  }
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out after ${ms / 1000} s`)),
      ms
    );
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

function skipOnVirtualDevice(isVirtualDevice: boolean) {
  if (isVirtualDevice) {
    throw new SkipCase(
      'Skipped: emulator and simulator encoders do not hold bitrate targets'
    );
  }
}

function kbps(bitsPerSecond: number): string {
  return `${Math.round(bitsPerSecond / 1000)} kbps`;
}

/**
 * Exports the patches clip with `filters` and checks every patch against the same matrix applied
 * in JS to an unfiltered export, so colour drift in decoding and encoding cancels out.
 */
function filterCase(name: string, filters: Filter[]): Case {
  return {
    name: `filters: ${name}`,
    run: async () => {
      const unfiltered = await exportedPatchColours([]);
      const output = await exportedPatchColours(filters);
      return checkColours(output, expectedColours(unfiltered, filters));
    },
  };
}

/** Shaders aren't public API yet, so these cases call the native module directly. */
async function exportWithShaders(
  source: VideoSource,
  shaders: NativeShader[]
): Promise<string> {
  const effects = shaders.map((shader) => ({ type: 'shader', ...shader }));
  const output = { ...toNativeOutput({ removeAudio: true }), effects };
  const segment = toNativeSegment({ source }, 0);
  const { uri } = await NativeVideoProcessing.process(
    `selftest-shaders-${Date.now()}`,
    [segment],
    output
  );
  return uri;
}

async function exportedPatchColours(filters: Filter[]): Promise<PatchColours> {
  return patchColours(await compress(patches, { filters, removeAudio: true }));
}

async function exportedFrame(filters: Filter[]): Promise<Png> {
  const output = await compress(patches, { filters, removeAudio: true });
  return readPng((await getThumbnail(output, 1, { format: 'png' })).uri);
}

/**
 * The share of the colour across `edge` that a Gaussian blur mixes into the
 * pixels averageColour samples around `centre`, each pixel's centre being at
 * its index + 0.5.
 */
function edgeShare(centre: number, edge: number, sigma: number): number {
  const offsets = Array.from(
    { length: 2 * SAMPLE_RADIUS + 1 },
    (_, i) => i - SAMPLE_RADIUS
  );
  const shares = offsets.map((offset) =>
    normalCdf((centre + offset + 0.5 - edge) / sigma)
  );
  return shares.reduce((sum, share) => sum + share, 0) / shares.length;
}

/** Abramowitz and Stegun 7.1.26: within 1.5e-7, far below one colour level. */
function normalCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const polynomial =
    t *
    (0.254829592 +
      t *
        (-0.284496736 +
          t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erf = 1 - polynomial * Math.exp(-x * x);
  return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

function errorCode(promise: Promise<unknown>): Promise<string> {
  return promise.then(
    () => 'resolved',
    (error) => error.code
  );
}

async function patchColours(
  source: VideoSource,
  filters?: Filter[],
  seconds = 1
): Promise<PatchColours> {
  const thumbnail = await getThumbnail(source, seconds, {
    format: 'png',
    filters,
  });
  const png = await readPng(thumbnail.uri);
  const entries = Object.entries(PATCH_CENTRES).map(([patch, [x, y]]) => [
    patch,
    averageColour(png, x, y),
  ]);
  return Object.fromEntries(entries) as PatchColours;
}

function expectedColours(
  source: PatchColours,
  filters: Filter[]
): PatchColours {
  const matrix = filterMatrix(filters);
  const transform = ([r, g, b]: Rgb): Rgb =>
    [0, 1, 2].map((row) => {
      const value =
        matrix[row * 5]! * r +
        matrix[row * 5 + 1]! * g +
        matrix[row * 5 + 2]! * b +
        matrix[row * 5 + 4]! * 255;
      return Math.min(255, Math.max(0, value));
    }) as Rgb;
  const entries = Object.entries(source).map(([patch, colour]) => [
    patch,
    transform(colour),
  ]);
  return Object.fromEntries(entries) as PatchColours;
}

function checkColours(actual: PatchColours, expected: PatchColours): string {
  const report: string[] = [];
  for (const patch of Object.keys(PATCH_CENTRES) as PatchName[]) {
    const got = actual[patch].map(Math.round);
    const want = expected[patch].map(Math.round);
    const isClose = got.every(
      (value, channel) => Math.abs(value - want[channel]!) <= COLOUR_TOLERANCE
    );
    expect(isClose, `${patch} ${got.join(',')} ≈ ${want.join(',')}`);
    report.push(`${patch} ${got.join(',')}`);
  }
  return report.join('  ');
}

function expect(condition: boolean, message: string): asserts condition {
  if (!condition) {
    throw new Error(`Expected ${message}`);
  }
}

function expectDuration(info: VideoInfo, seconds: number) {
  const isClose = Math.abs(info.duration - seconds) <= DURATION_TOLERANCE;
  expect(isClose, `duration ${info.duration.toFixed(3)}s ≈ ${seconds}s`);
}

function expectSize(info: VideoInfo, width: number, height: number) {
  const isExact = info.width === width && info.height === height;
  expect(isExact, `size ${info.width}x${info.height} = ${width}x${height}`);
}

function describe(info: VideoInfo): string {
  const audio = info.hasAudio ? 'audio' : 'no audio';
  return `${info.duration.toFixed(2)}s ${info.width}x${info.height} ${audio} ${info.videoCodec}`;
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type CaseResult = {
  name: string;
  passed: boolean;
  skipped: boolean;
  detail: string;
  ms: number;
};

export type TestEnvironment = {
  /**
   * The iOS Simulator and Android emulator use software encoders that don't
   * hold bitrate targets the way device hardware does, so size checks only
   * run on real devices. The Android emulator also ignores colour tags when
   * decoding, so the colour passthrough check skips it.
   */
  isVirtualDevice: boolean;
};

type Case = {
  name: string;
  run: (environment: TestEnvironment) => Promise<string>;
};

type PatchName = keyof typeof PATCH_CENTRES;

type PatchColours = Record<PatchName, Rgb>;
