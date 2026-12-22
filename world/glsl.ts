/** Shared GLSL. Everything in the world is lit by the same few functions, so they live in one place. */

export const COMMON = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;
#define PI 3.14159265359
#define sat(x) clamp(x, 0.0, 1.0)

float h11(float p) { p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 h22(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
vec3 h32(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }

/** Value noise with its exact gradient: (value, d/dx, d/dy). */
vec3 noised(vec2 x) {
  vec2 i = floor(x), f = fract(x);
  vec2 u = f * f * f * (f * (f * 6. - 15.) + 10.);
  vec2 du = 30. * f * f * (f * (f - 2.) + 1.);
  float a = h21(i), b = h21(i + vec2(1, 0)), c = h21(i + vec2(0, 1)), d = h21(i + vec2(1, 1));
  float k1 = b - a, k2 = c - a, k3 = a - b - c + d;
  return vec3(a + k1 * u.x + k2 * u.y + k3 * u.x * u.y, du * (vec2(k1, k2) + k3 * u.yx));
}
float noise(vec2 x) { return noised(x).x; }
const mat2 R2 = mat2(.8, -.6, .6, .8);
float fbm(vec2 p) { float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * noise(p); p = R2 * p * 2.03; a *= .5; } return s; }

/** Interleaved gradient noise, used to hide marching steps. */
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
`;

/** The snowfield continues past the simulated patch, so its broad shape has to be a plain function. */
export const LAND = /* glsl */ `
/** Broad drifts: (height, dh/dx, dh/dz). */
vec3 drifts(vec2 p) {
  vec3 a = noised(p * .043 + 3.1);
  vec3 b = noised(R2 * p * .105 + 17.);
  vec3 c = noised(R2 * R2 * p * .26 + 41.);
  // calmer where the work happens, bolder further out
  float r = dot(p, p); float far = r / (r + 1500.); vec2 dfar = 2. * p * 1500. / ((r + 1500.) * (r + 1500.));
  float A = .62 + 3.3 * far;
  float h = a.x * A + b.x * .40 * A + c.x * .06;
  vec2 g = a.yz * A * .043 + (b.yz * R2) * .40 * A * .105 + (c.yz * R2 * R2) * .06 * .26 + (a.x + b.x * .40) * 3.3 * dfar;
  return vec3(h - .47 - 2.3 * far, g - 2.3 * dfar);
}
`;

/**
 * One sky for everything: the dome, the fog and the light that falls into shadows all read it,
 * which is what makes the ridge sit in the air instead of on top of it.
 */
export const SKY = /* glsl */ `
uniform vec3 uMoonDir;   // where the light comes from
uniform vec3 uMoonAt;    // where the disc hangs in the sky
uniform vec3 uMoonCol;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform float uGlow;
uniform vec4 uDawn;   // at sunrise: which way the edge of the sunlight slopes (x, z), how high it is, how soft. No edge if that is 0.

/** 1 where the sun has arrived. It comes down from the peaks, then across the plain. */
float sunlit(vec3 P) {
  if (uDawn.w <= 0.) return 1.;
  return smoothstep(-uDawn.w, uDawn.w, P.y + dot(P.xz, uDawn.xy) - uDawn.z + (noise(P.xz * .11) - .5) * .9);
}

vec3 skyBase(vec3 d) {
  float up = max(d.y, 0.);
  vec3 c = mix(uHorizon, uZenith, 1. - exp(-up * 4.2));
  float mu = max(dot(d, uMoonAt), 0.);
  c += uMoonCol * uGlow * (.050 * pow(mu, 6.) + .085 * pow(mu, 42.) + .26 * pow(mu, 420.));
  return c;
}
`;

/** The world's distance is kept in its alpha channel. Floating things are drawn afterwards and give way to whatever is nearer. */
export const AIR = /* glsl */ `
uniform sampler2D uWorld;
uniform vec2 uRes;
bool hidden(float distance) { return textureLod(uWorld, gl_FragCoord.xy / uRes, 0.).a < distance; }
/** 0 where something floating at this distance touches the world, 1 with this much room behind it. Steam has no edge where it meets a wall. */
float clear(float distance, float room) { return clamp((textureLod(uWorld, gl_FragCoord.xy / uRes, 0.).a - distance) / room, 0., 1.); }
`;
