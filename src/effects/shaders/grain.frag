uniform float uAmount;

// Dave Hoskins' hash: no sin(), so it stays stable on mediump-only GPUs.
float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec4 effect(sampler2D image, vec2 uv) {
  vec4 colour = sampleImage(image, uv);
  vec2 pixel = floor(uv * uResolution);
  float noise = hash(pixel + uTime * vec2(113.0, 71.0)) - 0.5;
  return vec4(colour.rgb + noise * uAmount * 0.5, colour.a);
}
