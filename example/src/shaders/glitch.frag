uniform float uAmount;

const float TICKS_PER_SECOND = 12.0;

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// Slides about `share` of the rows sideways, choosing different rows each tick.
float tear(float y, float rows, float share, float tick) {
  float row = floor(y * rows);
  float isTorn = step(1.0 - share, hash(vec2(row, tick)));
  return isTorn * (hash(vec2(tick, row + 7.0)) - 0.5);
}

vec4 effect(sampler2D image, vec2 uv) {
  float tick = floor(uTime * TICKS_PER_SECOND);
  float burst = uAmount * mix(0.25, 1.0, step(0.5, hash(vec2(floor(tick / 4.0), 3.0))));

  float shift = tear(uv.y, 7.0, 0.35 * burst, tick) * 0.4;
  shift += tear(uv.y, 45.0, 0.3 * burst, tick) * 0.15;
  vec2 torn = vec2(fract(uv.x + shift * burst), uv.y);

  vec2 split = vec2(0.025 * burst * (0.5 + hash(vec2(tick, 11.0))), 0.0);
  vec4 colour = sampleImage(image, torn);
  colour.r = sampleImage(image, torn + split).r;
  colour.b = sampleImage(image, torn - split).b;

  float scanline = 1.0 - 0.25 * uAmount * step(0.5, fract(uv.y * 90.0));
  float noise = (hash(floor(uv * uResolution * 0.5) + tick * 17.0) - 0.5) * 0.25 * burst;
  return vec4(colour.rgb * scanline + noise, colour.a);
}
