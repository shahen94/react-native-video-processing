vec4 effect(sampler2D image, vec2 uv) {
  vec4 colour = sampleImage(image, uv);
  return vec4(1.0 - colour.rgb, colour.a);
}
