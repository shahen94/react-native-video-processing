import { join } from 'node:path';
import { withShaders } from '../metro';

const UPSTREAM = join(__dirname, '../__fixtures__/upstream-transformer.js');

const config = withShaders({
  transformerPath: UPSTREAM,
  transformer: { babelTransformerPath: 'babel' },
  resolver: { sourceExts: ['js', 'ts'], assetExts: ['png'] },
});
const transformer = require(config.transformerPath);

const transform = (filename, source) =>
  transformer.transform(
    config.transformer,
    '/app',
    filename,
    Buffer.from(source),
    {
      type: 'module',
    }
  );

describe('withShaders', () => {
  it('adds .frag and keeps the rest of the config', () => {
    expect(config.resolver).toEqual({
      sourceExts: ['js', 'ts', 'frag'],
      assetExts: ['png'],
    });
    expect(config.transformer.babelTransformerPath).toBe('babel');
  });

  it('hands other files to the transformer the app already had', async () => {
    expect(await transform('App.js', 'const a = 1;')).toEqual({
      filename: 'App.js',
      code: 'const a = 1;',
    });
  });

  it('turns a .frag file into a module exporting the compiled shader', async () => {
    const { code } = await transform(
      'look.frag',
      'vec4 effect(sampler2D image, vec2 uv) { return vec4(1.0); }'
    );
    const loaded = { exports: {} };
    // eslint-disable-next-line no-new-func
    new Function('module', code)(loaded);
    expect(loaded.exports.default).toMatchObject({
      id: expect.stringMatching(/^look-[0-9a-f]{12}$/),
      formatVersion: 1,
      params: [],
    });
  });

  it("extends the upstream transformer's cache key", () => {
    expect(transformer.getCacheKey(config.transformer)).toMatch(
      /^upstream-key\$[0-9a-f]{40}$/
    );
  });
});
