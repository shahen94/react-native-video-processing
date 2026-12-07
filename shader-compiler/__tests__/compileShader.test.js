import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import grain from '../../src/effects/generated/grain';
import vignette from '../../src/effects/generated/vignette';
import { compileShader } from '../index';

const SHADERS = join(__dirname, '../../src/effects/shaders');

const effect = (body, declarations = '') =>
  `${declarations}\nvec4 effect(sampler2D image, vec2 uv) {\n${body}\n}`;

describe('compileShader', () => {
  it.each([
    ['grain', grain],
    ['vignette', vignette],
  ])('compiles %s to the committed module', async (name, committed) => {
    const file = join(SHADERS, `${name}.frag`);
    expect(await compileShader(readFileSync(file, 'utf8'), file)).toEqual(
      committed
    );
  });

  it('turns uniforms into params with std140 offsets', async () => {
    const shader = await compileShader(
      effect(
        '  return uM * vec4(uA * uB, uC.x + uD);',
        `uniform vec3 uA; // uniform float uCommentedOut;
uniform highp float uB, uD;
uniform vec2 uC;
uniform mat4 uM;`
      ),
      'params.frag'
    );
    expect(shader.params).toEqual([
      { name: 'uA', type: 'vec3', offset: 0 },
      { name: 'uB', type: 'float', offset: 12 },
      { name: 'uD', type: 'float', offset: 16 },
      { name: 'uC', type: 'vec2', offset: 24 },
      { name: 'uM', type: 'mat4', offset: 32 },
    ]);
    expect(shader.paramsSize).toBe(96);
  });

  it.each([
    [
      'a compile error, with the line in the file',
      effect('  return vec4(uMissing);', 'uniform float uA;'),
      "bad.frag:3: 'uMissing' : undeclared identifier",
    ],
    [
      'a file without an effect function',
      'void main() {}',
      'bad.frag: the shader must define vec4 effect(sampler2D image, vec2 uv)',
    ],
    [
      'an unsupported uniform type',
      effect('  return vec4(1.0);', 'uniform sampler2D uOther;'),
      'bad.frag:1: a uniform must be a single float, vec2, vec3, vec4, mat4 value',
    ],
    [
      'a uniform array',
      effect('  return vec4(1.0);', '\nuniform float uA[4];'),
      'bad.frag:2: a uniform must be a single',
    ],
    [
      'a built-in name',
      effect('  return vec4(uTime);', 'uniform float uTime;'),
      "bad.frag:1: uTime is built in, so it can't be declared",
    ],
    [
      'a loop Android GPUs may reject',
      effect(
        '  float c = 0.0;\n  for (int i = 0; i < int(uTime); i++) { c += 0.1; }\n  return vec4(c);'
      ),
      "bad.frag: the shader can't run on Android (loops need constant bounds)",
    ],
  ])('rejects %s', async (_, source, message) => {
    await expect(compileShader(source, 'bad.frag')).rejects.toThrow(message);
  });

  it("leaves the host's exit code alone when a shader fails", async () => {
    const before = process.exitCode;
    await expect(
      compileShader(effect('  return 1;'), 'bad.frag')
    ).rejects.toThrow();
    expect(process.exitCode).toBe(before);
  });
});
