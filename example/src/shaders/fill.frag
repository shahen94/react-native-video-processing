uniform vec3 uColour;
uniform float uStrength;

vec4 effect(sampler2D image, vec2 uv) {
  return vec4(uColour * uStrength, 1.0);
}
