const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const FORMAT_VERSION = 1;
const PARAM_TYPES = ['float', 'vec2', 'vec3', 'vec4', 'mat4'];
const RESERVED_NAMES = [
  'uImage',
  'uResolution',
  'uPixel',
  'uTime',
  'uFlipY',
  'vUv',
];

const glslang = tool('glslang');
const spirvCross = tool('spirv-cross');

/**
 * Translates a `vec4 effect(sampler2D image, vec2 uv)` shader into the sources each platform runs.
 * It's wrapped into a Vulkan GLSL 450 fragment shader, compiled to SPIR-V with glslang, and
 * converted by SPIRV-Cross into GLSL ES 1.00 (Android) and MSL (iOS).
 */
async function compileShader(source, filename) {
  const { body, params } = extractParams(source, filename);
  const name = path.basename(filename, path.extname(filename));

  const spirv = await toSpirv(wrap(body, params), filename);
  const glsl = await fromSpirv(spirv, [
    '--es',
    '--version',
    '100',
    '--flatten-ubo',
  ]);
  const msl = await fromSpirv(spirv, [
    '--msl',
    '--msl-version',
    '20100',
    '--msl-decoration-binding',
  ]);
  await checkAndroidLimits(glsl, filename);
  const layout = paramLayout(JSON.parse(await fromSpirv(spirv, ['--reflect'])));

  return {
    id: `${name}-${createHash('sha256').update(glsl).update(msl).digest('hex').slice(0, 12)}`,
    formatVersion: FORMAT_VERSION,
    glsl,
    msl,
    params: layout.params,
    paramsSize: layout.size,
  };
}

/** Moves `uniform` declarations out of the source, keeping its line numbers for diagnostics. */
function extractParams(source, filename) {
  const code = withoutComments(source);
  const isEffectDefined = /\bvec4\s+effect\s*\(/.test(code);
  if (!isEffectDefined) {
    throw new ShaderError(
      'the shader must define vec4 effect(sampler2D image, vec2 uv)',
      filename
    );
  }

  const params = [];
  const body = code.replace(
    /\buniform\b([^;]*);?/g,
    (declaration, rest, at) => {
      const line = code.slice(0, at).split('\n').length;
      const match = rest.match(
        /^\s+(?:(?:lowp|mediump|highp)\s+)?(\w+)\s+(\w+(?:\s*,\s*\w+)*)\s*$/
      );
      const isSupported = match !== null && PARAM_TYPES.includes(match[1]);
      if (!isSupported) {
        throw new ShaderError(
          `a uniform must be a single ${PARAM_TYPES.join(', ')} value`,
          filename,
          line
        );
      }
      for (const name of match[2].split(',').map((part) => part.trim())) {
        if (RESERVED_NAMES.includes(name)) {
          throw new ShaderError(
            `${name} is built in, so it can't be declared`,
            filename,
            line
          );
        }
        params.push({ name, type: match[1] });
      }
      return declaration.replace(/[^\n]/g, ' ');
    }
  );
  return { body, params };
}

/**
 * Frame values are set by native code for every frame; Params holds the shader's own parameters,
 * packed in std140 by JS. Bindings match the buffer, texture and sampler indices native code uses.
 * `texture` and `texture2D` go through sampleImage, which accounts for Android's flipped textures.
 */
function wrap(body, params) {
  const paramsBlock =
    params.length > 0
      ? `layout(set = 0, binding = 2, std140) uniform Params {\n${params
          .map(({ name, type }) => `  ${type} ${name};`)
          .join('\n')}\n};\n`
      : '';
  return `#version 450
layout(set = 0, binding = 0) uniform sampler2D uImage;
layout(set = 0, binding = 1, std140) uniform Frame {
  vec2 uResolution;
  vec2 uPixel;
  float uTime;
  float uFlipY;
};
${paramsBlock}layout(location = 0) in vec2 vUv;
layout(location = 0) out vec4 fragColor;

vec4 sampleImage(sampler2D image, vec2 uv) {
  vec2 clamped = clamp(uv, 0.0, 1.0);
  return texture(image, vec2(clamped.x, mix(clamped.y, 1.0 - clamped.y, uFlipY)));
}
#define texture(image, uv) sampleImage(image, uv)
#define texture2D(image, uv) sampleImage(image, uv)

#line 1
${body}
void main() {
  fragColor = effect(uImage, vUv);
}
`;
}

async function toSpirv(source, filename) {
  const result = await glslang(
    [
      '-V',
      '--target-env',
      'vulkan1.0',
      '-S',
      'frag',
      '-o',
      'out.spv',
      'in.frag',
    ],
    { 'in.frag': source },
    'out.spv'
  );
  if (result.exitCode !== 0) {
    throw glslangError(result.log, filename);
  }
  return result.output;
}

async function fromSpirv(spirv, args) {
  const result = await spirvCross(['in.spv', ...args], { 'in.spv': spirv });
  if (result.exitCode !== 0) {
    throw new Error(`SPIRV-Cross failed\n${result.log}`);
  }
  return `${result.log}\n`;
}

/** Android runs GLSL ES 1.00, where GPUs may reject loops that aren't bounded by a constant. */
async function checkAndroidLimits(glsl, filename) {
  const { log: limits } = await glslang(['-c'], {});
  const strictLimits = limits.replace(
    /^(nonInductiveForLoops|whileLoops|doWhileLoops) 1$/gm,
    '$1 0'
  );
  const result = await glslang(['limits.conf', 'in.frag'], {
    'limits.conf': strictLimits,
    'in.frag': glsl,
  });
  if (result.exitCode !== 0) {
    const problems = errorLines(result.log).map(({ message }) => message);
    throw new ShaderError(
      `the shader can't run on Android (loops need constant bounds): ${problems.join('; ')}`,
      filename
    );
  }
}

function paramLayout(reflection) {
  const block = (reflection.ubos ?? []).find((ubo) => ubo.name === 'Params');
  if (!block) {
    return { params: [], size: 0 };
  }
  const members = reflection.types[block.type].members;
  return {
    params: members.map(({ name, type, offset }) => ({ name, type, offset })),
    size: Math.ceil(block.block_size / 16) * 16,
  };
}

function glslangError(log, filename) {
  const [first, ...others] = errorLines(log);
  if (!first) {
    return new ShaderError(log.trim(), filename);
  }
  const more = others.map(
    ({ line, message }) => `\n  line ${line}: ${message}`
  );
  return new ShaderError(first.message + more.join(''), filename, first.line);
}

function errorLines(log) {
  return [...log.matchAll(/^ERROR: [^:\n]*:(\d+): (.*)$/gm)]
    .map(([, line, message]) => ({
      line: Number(line),
      message: message.replace(/^'' : /, '').trim(),
    }))
    .filter(({ message }) => message !== 'compilation terminated');
}

function withoutComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (comment) =>
    comment.replace(/[^\n]/g, ' ')
  );
}

/** Runs a command-line tool built to WebAssembly, with its files in memory. */
function tool(name) {
  let compiled;
  return async (args, files, outputFile) => {
    compiled ??= WebAssembly.compile(
      readFileSync(path.join(__dirname, 'wasm', `${name}.wasm`))
    );
    const wasmModule = await compiled;
    const lines = [];
    const instance = await require(`./wasm/${name}.js`)({
      print: (line) => lines.push(line),
      printErr: (line) => lines.push(line),
      instantiateWasm: (imports, onInstance) => {
        WebAssembly.instantiate(wasmModule, imports).then(onInstance);
        return {};
      },
    });
    for (const [file, contents] of Object.entries(files)) {
      instance.FS.writeFile(file, contents);
    }
    const exitCode = runMain(instance, args);
    const hasOutput = exitCode === 0 && outputFile !== undefined;
    return {
      exitCode,
      log: lines.join('\n'),
      output: hasOutput ? instance.FS.readFile(outputFile) : undefined,
    };
  };
}

/** Emscripten reports the tool's exit code on the host process, which here is Metro. */
function runMain(instance, args) {
  const hostExitCode = process.exitCode;
  try {
    return instance.callMain(args);
  } catch (error) {
    if (error.name !== 'ExitStatus') {
      throw error;
    }
    return error.status;
  } finally {
    process.exitCode = hostExitCode;
  }
}

class ShaderError extends Error {
  constructor(message, filename, line) {
    const location = line === undefined ? filename : `${filename}:${line}`;
    super(`${location}: ${message}`);
    this.name = 'ShaderError';
    this.filename = filename;
    this.lineNumber = line;
  }
}

module.exports = { compileShader };
