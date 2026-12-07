uniform float uAmount;
uniform float uRadius;

vec4 effect(sampler2D image, vec2 uv) {
  vec4 colour = sampleImage(image, uv);
  // 0 at the centre, 1 in the corners, following the frame's shape.
  float distanceFromCentre = length(uv - 0.5) * 1.41421356;
  float shade = 1.0 - uAmount * smoothstep(uRadius, 1.0, distanceFromCentre);
  return vec4(colour.rgb * shade, colour.a);
}
