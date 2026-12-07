// Reads through texture(), which ported shaders use, so it has to agree with sampleImage().
vec4 effect(sampler2D image, vec2 uv) {
  return texture(image, vec2(uv.x, 1.0 - uv.y));
}
