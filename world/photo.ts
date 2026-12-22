/**
 * The film turns every colour into another one. This finds the light that comes out of it as the colour we want,
 * so a photograph in the world stays the photograph. It is the end of post.ts, backwards.
 */
export const UNGRADE = /* glsl */ `
/** want: the colour on screen. film: contrast and exposure of this shot. q: place on the screen, 0 in the middle, .5 at the edge. */
vec3 ungrade(vec3 want, vec2 film, vec2 q) {
  const vec3 LUM = vec3(.2126, .7152, .0722);
  vec3 c = want;
  for (int i = 0; i < 3; i++) c -= (mix(c, c * c * (3. - 2. * c), film.x) - want) / mix(vec3(1.), 6. * c * (1. - c), film.x);
  float l = dot(c, LUM); vec3 g = c;
  for (int i = 0; i < 3; i++) { g = c / mix(vec3(.955, .99, 1.055), vec3(1.022, 1.004, .965), smoothstep(.45, .92, l)); l = dot(g, LUM); }
  float keep = mix(.80, .97, smoothstep(.05, .42, l)); vec3 s = g;
  for (int i = 0; i < 3; i++) s = l + (g - l) / (keep * mix(1., .80, smoothstep(.0, .30, s.b - s.r)));
  vec3 y = pow(max(s, 0.), vec3(2.2));
  y = clamp(mat3(.84311, .04244, .04244, .07847, .87840, .07840, .07927, .07920, .87920) * y, 0., .97);
  vec3 a = 2.35 - 2.28 * y, b = .06 - .62 * y;
  vec3 x = max(mat3(1.19745, -.05255, -.05255, -.0976, 1.1524, -.0976, -.09885, -.09885, 1.15115) * ((sqrt(b * b + .64 * a * y) - b) / (2. * a)), 0.);
  // nothing in a picture gets so bright that it would glow over what is next to it. Each channel by itself, so white stays white
  x = min(x, .7) + .5 * (1. - exp(-max(x - .7, 0.) / .5));
  return x / (film.y * (1. - dot(q, q) * .55));
}
`;
