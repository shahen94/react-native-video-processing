#!/usr/bin/env node
/**
 * Translates effect shaders into the sources each platform runs.
 *
 *   node scripts/build-shaders.mjs <shader directory> <output directory>
 *
 * Each `<name>.frag` holds a `vec4 effect(sampler2D image, vec2 uv)` function. Parameters are
 * declared in `params.json` next to the shaders, as `{ "<name>": { "uName": "vec3" } }`. The
 * function is wrapped into a Vulkan GLSL 450 fragment shader, compiled to SPIR-V with glslang,
 * and converted by SPIRV-Cross into GLSL ES 1.00 (Android) and MSL (iOS). The output directory
 * gets one `<name>.ts` module per shader.
 *
 * The tools are found on PATH, or through the GLSLANG and SPIRV_CROSS environment variables.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, relative } from 'node:path';
import prettier from 'prettier';

const FORMAT_VERSION = 1;
const PARAM_TYPES = new Set(['float', 'vec2', 'vec3', 'vec4', 'mat4']);

const [shaderDirectory, outputDirectory] = process.argv.slice(2);
if (!shaderDirectory || !outputDirectory) {
  console.error(
    'Usage: node scripts/build-shaders.mjs <shader directory> <output directory>'
  );
  process.exit(1);
}

const glslang = process.env.GLSLANG ?? 'glslang';
const spirvCross = process.env.SPIRV_CROSS ?? 'spirv-cross';
const paramsFile = join(shaderDirectory, 'params.json');
const declaredParams = existsSync(paramsFile)
  ? JSON.parse(readFileSync(paramsFile, 'utf8'))
  : {};
const shaderFiles = readdirSync(shaderDirectory)
  .filter((file) => file.endsWith('.frag'))
  .sort();

mkdirSync(outputDirectory, { recursive: true });
const workDirectory = mkdtempSync(join(tmpdir(), 'rnvp-shaders-'));
try {
  for (const file of shaderFiles) {
    const name = basename(file, '.frag');
    const sourcePath = join(shaderDirectory, file);
    const params = paramDeclarations(name, declaredParams[name] ?? {});
    const module = translate(name, sourcePath, params, workDirectory);
    const outputPath = join(outputDirectory, `${name}.ts`);
    writeFileSync(
      outputPath,
      await formatted(moduleSource(module, relative(process.cwd(), sourcePath)), outputPath)
    );
    console.log(`${sourcePath} → ${join(outputDirectory, `${name}.ts`)}`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  rmSync(workDirectory, { recursive: true, force: true });
}

function translate(name, sourcePath, params, directory) {
  const wrappedPath = join(directory, `${name}.frag`);
  const spirvPath = join(directory, `${name}.spv`);
  writeFileSync(wrappedPath, wrap(readFileSync(sourcePath, 'utf8'), params));

  run(
    glslang,
    ['-V', '--target-env', 'vulkan1.0', '-S', 'frag', '-o', spirvPath, wrappedPath],
    { from: wrappedPath, to: sourcePath }
  );
  const glsl = run(spirvCross, [
    spirvPath,
    '--es',
    '--version',
    '100',
    '--flatten-ubo',
  ]);
  const msl = run(spirvCross, [
    spirvPath,
    '--msl',
    '--msl-version',
    '20100',
    '--msl-decoration-binding',
  ]);
  const reflection = JSON.parse(run(spirvCross, [spirvPath, '--reflect']));
  const layout = paramLayout(reflection);

  return {
    id: `${name}-${createHash('sha256').update(glsl).update(msl).digest('hex').slice(0, 12)}`,
    formatVersion: FORMAT_VERSION,
    glsl,
    msl,
    params: layout.params,
    paramsSize: layout.size,
  };
}

/**
 * Frame values are set by native code for every frame; Params holds the shader's own parameters,
 * packed in std140 by JS. Bindings match the buffer, texture and sampler indices native code uses.
 */
function wrap(source, params) {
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

#line 1
${source}
void main() {
  fragColor = effect(uImage, vUv);
}
`;
}

function paramDeclarations(shader, declared) {
  return Object.entries(declared).map(([name, type]) => {
    const isKnownType = PARAM_TYPES.has(type);
    if (!isKnownType) {
      throw new Error(`${shader}: parameter ${name} has unsupported type ${type}`);
    }
    return { name, type };
  });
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

/** `rename` points diagnostics about the wrapped temporary file at the user's source file. */
function run(command, args, rename) {
  try {
    return execFileSync(command, args, { encoding: 'utf8', stdio: 'pipe' });
  } catch (error) {
    const output = `${error.stdout ?? ''}${error.stderr ?? ''}`.trim();
    const diagnostics = rename ? output.split(rename.from).join(rename.to) : output;
    throw new Error(`${basename(command)} failed\n${diagnostics || error.message}`);
  }
}

/** Generated files go through the project's Prettier config, so lint and the CI diff agree. */
async function formatted(source, filepath) {
  const config = await prettier.resolveConfig(filepath);
  return prettier.format(source, { ...config, filepath });
}

function moduleSource(module, sourcePath) {
  return `// Generated by scripts/build-shaders.mjs from ${sourcePath}. Do not edit.
export default ${JSON.stringify(module, null, 2)} as const;
`;
}
