const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { compileShader } = require('./index');

const COMPILER_FILES = [
  'index.js',
  'metro-transformer.js',
  'wasm/glslang.wasm',
  'wasm/spirv-cross.wasm',
];

async function transform(
  config,
  projectRoot,
  filename,
  data,
  options,
  ...rest
) {
  const upstream = require(config.shaderUpstreamTransformerPath);
  if (!filename.endsWith('.frag')) {
    return upstream.transform(
      config,
      projectRoot,
      filename,
      data,
      options,
      ...rest
    );
  }
  const shader = await compileShader(data.toString('utf8'), filename);
  const code = `module.exports = { __esModule: true, default: ${JSON.stringify(shader)} };`;
  return upstream.transform(
    config,
    projectRoot,
    filename,
    Buffer.from(code),
    options,
    ...rest
  );
}

/** Metro caches transformed files, so a new compiler has to change the key. */
function getCacheKey(config, ...rest) {
  const upstream = require(config.shaderUpstreamTransformerPath);
  const hash = createHash('sha1');
  for (const file of COMPILER_FILES) {
    hash.update(readFileSync(path.join(__dirname, file)));
  }
  const upstreamKey = upstream.getCacheKey?.(config, ...rest) ?? '';
  return `${upstreamKey}$${hash.digest('hex')}`;
}

module.exports = { transform, getCacheKey };
