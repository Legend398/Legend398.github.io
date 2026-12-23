import * as THREE from "three";
import { AIR, COMMON, SKY } from "../glsl";
import { Beams, Glows, OVER } from "../lights";
import { Model, Props } from "../model";
import type { Uniforms } from "../passes";
import { Puffs, type Puff } from "../puffs";
import { Sign } from "../signs";
import { FOG } from "../terrain";
import { Trail } from "../trail";
import type { Air, Frame, Pose, Stage, V3 } from "../types";
import { clamp01, lerp, mixPose, smooth } from "../types";
import { LONG as BODY, Whale } from "../whale";
import { INK, phrase } from "../writing";

/**
 * A black sea with five dark lighthouses, and every one of them is a database. Somebody in a small boat holds up a lantern and asks; two of the five answer.
 * Each throws half of a word on a bank of mist, and only where both beams meet can anybody read it.
 * But two were just the start. Cold lines run on over the water to the other three, and wait.
 * The lantern goes up a second time, which is a yes, and the whole coast wakes.
 */

// ---- where everything is ---------------------------------------------------------------------------------------------

/** A lighthouse: x, z, size, and which way it is turned. */
type Tower = readonly [x: number, z: number, scale: number, turn: number];
type Over = readonly [up: number, cap: number, right: number];
type Place = {
  /** The two that answer, then the three that follow. */
  towers: readonly [Tower, Tower, Tower, Tower, Tower];
  /** Middle of the word, its baseline, how far out it hangs, and the height of its capitals. */
  word: readonly [x: number, y: number, z: number, cap: number];
  /** Half the width of the bank of mist, and how high it reaches. */
  mist: readonly [number, number];
  /** Where the name of the first begins and that of the second ends, and the height of their capitals. */
  names: readonly [V3, V3, number];
  /** How far above their lamps the other three have theirs, the height of those capitals, and how far to the right of the middle they stand. */
  over: readonly [Over, Over, Over];
  /** Where the whale comes out of the water and where it goes back in, seen from above, how high its back is in between, and how far it turns on its side. */
  leap: readonly [from: readonly [number, number], to: readonly [number, number], high: number, twist: number];
};
const WIDE: Place = {
  towers: [[-17, -27, 0.82, 0.5], [18, -31, 0.84, 0.25], [-36, -26, 0.9, 2.2], [34.5, -47, 0.95, 1.1], [-36, -58, 1, 0.4]],
  word: [0, 6.6, -38, 3.25], mist: [25, 15.5], names: [[-13.4, 1.5, -26.5], [15.2, 1.5, -30.5], 1.15], over: [[1.6, 1, 0], [2, 1.1, 0], [2.6, 1.25, 0]], leap: [[-13.5, -11.5], [12, -7.5], 7.4, 0.5],
};
/** On a phone everything stands closer together, and the word hangs above the lamps instead of between them. The three others stand between the two that answer: nobody would ever see them wake otherwise, nor on the project's own page, where words take up half of the picture. */
const TALL: Place = {
  towers: [[-7.7, -25, 0.58, 0.5], [8, -29, 0.6, 0.25], [-4.1, -19.5, 0.34, 2.2], [4.7, -24.5, 0.36, 1.1], [-0.7, -35, 0.4, 0.4]],
  word: [0, 12.4, -42, 3.1], mist: [16, 20], names: [[-6.3, 6.9, -25], [6.6, 5.5, -28.5], 0.84], over: [[0.85, 0.5, 0.4], [0.9, 0.56, -0.35], [1.5, 0.7, 0.45]], leap: [[-5.2, -22], [3.2, -0.8], 8.4, 0.45],
};

/**
 * While the whale is in the air nobody sees anything else, and the third lighthouse is out of the picture. It moves to where there is room for all five of them and their names.
 * On a phone the first two then have theirs in one line, right above the others.
 */
const AWAY = 0.8, WIDE_THEN: Place = { ...WIDE, names: [[-14, 1.5, -26.5], [15.2, 1.5, -30.5], 1], towers: [WIDE.towers[0], WIDE.towers[1], [-31, -34, 0.75, 2.2], WIDE.towers[3], WIDE.towers[4]] }, TALL_THEN: Place = { ...TALL, names: [[-6.6, 6.6, -25], [6.9, 7, -28.5], 0.68] };
/** In a window this much wider than high, that new place is in the picture even then. There it has it from the start. */
const BROAD = 1.62, WIDER: Place = { ...WIDE, towers: WIDE_THEN.towers };

const upright = (p: Place) => p.leap === TALL.leap;

/** Every lighthouse is a database, and these are the ones DVIndex works with. In the order of `towers`. */
const NAMES = ["MongoDB", "Snowflake", "PostgreSQL", "DuckDB", "SQLite"] as const;

/** The rock a lighthouse stands on, and how high its lamp is above the rock: stone tower, iron tower, square tower. */
const ROCK = 1.75, LAMP = [10.15, 10.35, 7.7] as const;
const lampOf = ([x, z, scale]: Tower, kind: 0 | 1 | 2): V3 => [x, (ROCK + LAMP[kind]) * scale, z];

/** The boat's course: straight out to sea. */
const START = 16, END = 0;
const TRAIL = new Trail([[0, 40], [0, 0], [0, -30]]);
const boatAt = (t: number) => lerp(START, END, clamp01(t * 1.04 - 0.02));
/** How deep it lies in the water, and how high above the water its floor is. */
const DRAFT = 0.25, FLOOR = 0.15;

// ---- the water -------------------------------------------------------------------------------------------------------

/** Travelling waves: direction in degrees, length, height, how much of it is left when the sea calms down. */
const WAVES = [[78, 19, 0.105, 0.42], [112, 11, 0.07, 0.27], [40, 6.3, 0.036, 0.16], [150, 3.9, 0.02, 0.12], [96, 2.3, 0.0115, 0.16]].map(([angle, length, height, calm], i) => {
  const k = (Math.PI * 2) / length, a = (angle * Math.PI) / 180;
  return { x: Math.cos(a) * k, z: Math.sin(a) * k, k, length, height, calm, speed: Math.sqrt(9.8 * k) * 0.72, phase: i * 1.9 };
});
const n = (x: number) => x.toFixed(5);
/** Height and slope of the sea. What is too fine to be seen from here is counted in `lost` instead: it makes the surface rough. */
const SWELL = /* glsl */ `
uniform float uCalm;
vec3 swell(vec2 p, float px, inout float lost) {
  vec3 s = vec3(0.); float a, f, h;
  ${WAVES.map((w) => `h = ${n(w.height)} * mix(1., ${n(w.calm)}, uCalm); a = dot(p, vec2(${n(w.x)}, ${n(w.z)})) - ${n(w.speed)} * uTime + ${n(w.phase)}; f = smoothstep(${n(w.length * 0.6)}, ${n(w.length * 0.12)}, px); s += h * vec3(sin(a), f * cos(a) * vec2(${n(w.x)}, ${n(w.z)})); lost += (1. - f * f) * h * h * ${n(w.k * w.k * 0.5)};`).join("\n  ")}
  return s;
}
`;
/** The same sea for whatever floats on it. */
function sea(x: number, z: number, time: number, calm: number, out: [number, number, number]) {
  out[0] = out[1] = out[2] = 0;
  for (const w of WAVES) {
    const a = x * w.x + z * w.z - w.speed * time + w.phase, h = w.height * lerp(1, w.calm, calm), c = h * Math.cos(a);
    out[0] += h * Math.sin(a);
    out[1] += c * w.x;
    out[2] += c * w.z;
  }
  return out;
}

/** The word as two lamps throw it: broken into pieces, every piece belonging to one of them. */
const WORD = phrase("dvindex", "DVIndex");
const SPAN = [-0.8, -0.6, WORD.length + 1.6, 2.2] as const;
const HALVES = /* glsl */ `
${INK}
uniform sampler2D uWords, uPieces; uniform vec4 uBox; uniform vec3 uLine;
uniform vec4 uWord;   // where it starts, its baseline, how far out, height of a capital
uniform vec3 uHalf;   // light of the first, light of the second, how loose the pieces are
/** Light of both lamps at p, in capital heights from the start of the word. */
vec2 halves(vec2 p, float soft) {
  vec2 q = (p - vec2(${n(SPAN[0])}, ${n(SPAN[1])})) / vec2(${n(SPAN[2])}, ${n(SPAN[3])});
  if (q.x < 0. || q.x > 1. || q.y < 0. || q.y > 1.) return vec2(0.);
  vec4 s = textureLod(uPieces, q, 0.);
  float d = ink(uWords, uBox, uLine, p + (s.xy - .5) * .9 * uHalf.z);
  float body = smoothstep(-soft, soft, d) * mix(1., smoothstep(.02, .16, s.w), sat(uHalf.z * 3.));
  return body * vec2(smoothstep(.65, .35, s.z), smoothstep(.35, .65, s.z)) * uHalf.xy;
}
`;
/** Pieces like broken glass: how far each has slipped, whose it is, and how far it is to its edge. */
function pieces() {
  const w = 1024, h = 224, cell = 0.46, data = new Uint8Array(w * h * 4);
  const hash = (x: number, y: number, k: number) => { const s = Math.sin(x * 127.1 + y * 311.7 + k * 74.7) * 43758.5453; return s - Math.floor(s); };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = (((i + 0.5) / w) * SPAN[2] + SPAN[0]) / cell, y = (((j + 0.5) / h) * SPAN[3] + SPAN[1]) / cell, cx = Math.floor(x), cy = Math.floor(y);
    let near = 9, next = 9, ax = 0, ay = 0;
    for (let v = cy - 1; v <= cy + 1; v++) for (let u = cx - 1; u <= cx + 1; u++) {
      const d = Math.hypot(u + 0.12 + 0.76 * hash(u, v, 1) - x, v + 0.12 + 0.76 * hash(u, v, 2) - y);
      if (d < near) { next = near; near = d; ax = u; ay = v; } else if (d < next) next = d;
    }
    const o = (j * w + i) * 4, whose = (ax + ay) & 1 ? 1 : 0;
    data[o] = hash(ax, ay, 3) * 255;
    data[o + 1] = hash(ax, ay, 4) * 255;
    data[o + 2] = (hash(ax, ay, 5) < 0.12 ? 1 - whose : whose) * 255;
    data[o + 3] = Math.min(1, (next - near) * 1.2) * 255;
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const FLOES = 12;
/** The parts of the whale the water knows about: how far each is from its nose, and how thick it is there. */
const BONES = [[0.07, 0.8], [0.2, 1.25], [0.34, 1.35], [0.48, 1.25], [0.64, 0.85], [0.84, 0.45]] as const, SPINE = BONES.length;
const WATER_VERT = /* glsl */ `
${COMMON}
in vec3 position;
uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition; uniform float uTime;
out vec3 vP;
${SWELL}
void main() {
  // a fan in front of the camera, finest at its feet
  vec2 f = -normalize(vec2(viewMatrix[0][2], viewMatrix[2][2])); float a = position.x * 1.4, r = .55 * (exp(position.y * 7.35) - 1.), none = 0.;
  vec2 d = f * cos(a) + vec2(-f.y, f.x) * sin(a), p = cameraPosition.xz + d * r - f * .5;
  vP = vec3(p.x, swell(p, 0., none).x * smoothstep(160., 40., r), p.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
}
`;
const WATER_FRAG = /* glsl */ `
${COMMON}
${SKY}
${FOG}
${SWELL}
${HALVES}
in vec3 vP;
layout(location = 0) out vec4 o;
uniform vec3 cameraPosition, uAmbient, uLanternCol, uWarm; uniform vec4 uLantern;
uniform vec4 uBoat;       // where, and which way its nose points
uniform vec4 uTower[5];   // x, z, height, how wide
uniform vec4 uFloe[${FLOES}]; // x, z, radius
uniform vec4 uRing[2];    // light running over the water: from where, how far it has got, how strong
uniform float uMirrored;  // how much of all that shines is seen again in the water
uniform vec4 uLampAt[5];  // the lamps, and how bright they are
uniform vec4 uBeam[5];    // which way they point, and how bright the shaft is
uniform vec3 uGot;        // how far the line to each of the last three towers has got, 0 to 1
uniform vec4 uFrom;       // where these lines leave, how far the yes has come after them, how bright they are
uniform vec4 uName[2]; uniform vec4 uNameBox[2]; uniform vec3 uNameLine[2]; uniform vec3 uNameOn; // start, power, height
uniform float uSpread; uniform vec3 uHand; // where the visitor points at the water, and how lively
uniform vec4 uWhale[${SPINE}]; uniform float uBorn; // a few places along its spine, and how thick it is there; and how bright it shines
uniform vec4 uShoal[2]; // light that swims: where, how far it reaches, how strong. The first is warm, the second cold
uniform vec4 uSplash[2]; // where it came out and where it went back in: where, how far the ring has got, how strong
uniform vec3 uCold; uniform vec2 uAlive; // the sea itself: how much of it shines when it is stirred, and how far the light of the whale has spread in it
float nv, rough;
/** How much of a light far away is thrown back at the eye: waves too small to see stretch it into a road. */
float glitter(vec3 N, vec3 V, vec3 L, float more) {
  vec3 H = normalize(L + V); float c = max(dot(N, H), .01), s = rough + more, t = (1. - c * c) / (c * c);
  return (.02 + .98 * pow(1. - sat(dot(H, V)), 5.)) * exp(-t / s) / (s * c * c * c * c) / (4. * max(nv, .10));
}
void main() {
  vec2 p = vP.xz, along = uBoat.zw, b = p - uBoat.xy; float bx = dot(b, along), bz = dot(b, vec2(-along.y, along.x));
  // no water inside the boat: this is the line along which the hull meets the surface
  float e0 = min(abs(bx) / 2.35, 1.), rim = .66 + .36 * pow(e0, 2.4), deep = (rim - .25) / (rim - .5 * pow(e0, 5.));
  if (deep < 1. && abs(bz) < .8 * pow(max(1. - pow(e0, 2.6), 0.), .75) * pow(1. - pow(deep, 3.226), .45) - .012) discard;
  vec3 V = cameraPosition - vP; float dist = length(V); V /= dist;
  float across = max(length(dFdx(p)), length(dFdy(p))), px = across * .5; rough = mix(.0009, .00022, uCalm);
  vec3 s = swell(p, px, rough); vec2 g = s.yz;
  // ripples on top of the waves, each going its own way
  float quiet = mix(1., .32, uCalm);
  for (int i = 0; i < 3; i++) {
    float f = i == 0 ? .85 : i == 1 ? 2.3 : 6.1, k = (i == 0 ? .050 : i == 1 ? .046 : .038) * quiet, seen = smoothstep(.75 / f, .14 / f, px);
    mat2 M = i == 0 ? R2 * R2 : i == 1 ? R2 : transpose(R2);
    vec3 r = noised(M * (p + .30 * sin(p.yx * 1.7 + uTime * .3 + float(i) * 2.) / f) * f + uTime * (i == 0 ? vec2(.21, .34) : i == 1 ? vec2(-.42, .37) : vec2(.6, -.9)) + float(i) * 17.);
    vec2 q = r.yz * M; g += q * k * seen; rough += (1. - seen * seen) * k * k * .55;
  }
  // gusts darken it in patches
  float gust = noise(p * .045 + uTime * .02) * .6 + noise(p * .13 - uTime * .03) * .4; rough *= .6 + gust * .9;
  // the wake: two lines that open behind the boat, and stirred water between them
  float back = -bx - 1.9, wake = 0.;
  if (back > 0. && back < 16.) {
    float arm = abs(bz) - .32 - back * .27, fade = smoothstep(16., 1., back) * smoothstep(0., .6, back);
    wake = exp(-arm * arm * mix(9., 1.6, sat(back / 9.))) * fade;
    g += vec2(-along.y, along.x) * sign(bz) * cos(arm * 7.) * wake * .05 * (1. - .85 * uCalm) + (noised(p * 3.1 - along * uTime * .6).yz) * .03 * (1. - .7 * uCalm) * fade * smoothstep(.2, -.4, arm);
  }
  // light that runs over the crests
  vec3 run = vec3(0.);
  for (int i = 0; i < 2; i++) {
    vec4 r = uRing[i]; if (r.w <= 0.) continue;
    vec2 e = p - r.xy; float d = length(e), x = d - r.z + (noise(p * .35 + float(i) * 9.) - .5) * min(r.z * .09, 1.2), wide = (i == 0 ? .40 : 3.) + r.z * .030;
    float front = exp(-x * x / (wide * wide)), after = smoothstep(-wide * 13., 0., x) * smoothstep(wide * .4, -wide * .9, x), lines = pow(.5 + .5 * sin(x * 3.2 / wide * .55), 6.) * after;
    float crest = .22 + 1.7 * smoothstep(-.06, .15, s.x + (noise(p * 1.7 + uTime * .3) - .5) * .16) * (.45 + 1.1 * noise(p * vec2(3.1, 5.2) - uTime * .6));
    if (i == 0) {
      g += e / max(d, .1) * (cos(x * 2.4 / wide) * (front * .13 + after * after * .035));
      run += uWarm * r.w * (front * (.35 + 2.1 * crest) + lines * .55 * crest + after * after * .025) / (1. + r.z * .012);
    } else run += uWarm * r.w * front * pow(sat(noise(p * vec2(.5, 1.7) + uTime * .4) * .62 + noise(p * vec2(1.3, 4.1) - uTime * .5) * .5), 7.) * 2.2;
  }
  // on to the other three: a cold line to each of them and round its rock. The yes runs along it, and then it is warm
  if (uFrom.w > .001) for (int i = 0; i < 3; i++) {
    float got = uGot[i]; if (got <= 0.) continue;
    vec4 w = uTower[2 + i]; vec2 to = w.xy - uFrom.xy, q = p - uFrom.xy; float l = length(to), round = 4.9 * w.w, thin = max(.085, px * 1.5); to /= l;
    float s1 = dot(q, to), bend = (noise(vec2(s1 * .30 - uTime * .22, float(i) * 7.3)) - .5) * .55 * smoothstep(0., 5., s1), off = dot(q, vec2(-to.y, to.x)) + bend, end = (l - round) * min(got * 1.25, 1.);
    float line = exp(-off * off / (thin * thin)) * smoothstep(2.3, 3.6, s1) * smoothstep(end + .1, end - .9, s1);
    vec2 e = p - w.xy; float d = length(e) - round, turn = acos(clamp(dot(e, -to) / max(length(e), .01), -1., 1.)) / 3.1416, ring = exp(-d * d / (thin * thin)) * smoothstep(-.02, .03, (got - .8) * 5. - turn);
    float yes = smoothstep(1.5, -1.5, length(q) - uFrom.z), soft = exp(-min(off * off, d * d) * 1.1) * .05 * smoothstep(3., 5., s1) * smoothstep(end + 1., end - 2., s1);
    run += mix(vec3(.34, .62, .86), uWarm * 2.4, yes) * uFrom.w * ((max(line, ring) * (.55 + .9 * smoothstep(-.05, .12, s.x)) * .085 / thin) + soft);
  }
  // rings where something heavy went through the surface
  float torn = 0.;
  for (int i = 0; i < 2; i++) {
    vec4 r = uSplash[i]; if (r.w <= .002) continue;
    vec2 e = p - r.xy; float d = length(e), x = d - r.z + (noise(p * .6 + float(i) * 5.) - .5) * 1.1, wide = .55 + r.z * .10, front = exp(-x * x / (wide * wide)), inside = smoothstep(wide, -wide, x);
    g += e / max(d, .2) * (cos(x * 2.6 / wide) * front * .30 + sin(d * 2.1 - uTime * 3.) * inside * .10 * exp(-d * .14)) * r.w * smoothstep(1.2, .1, px);
    torn += r.w * (front * .55 + inside * exp(-d * d / (6. + r.z * r.z * .35)) * 1.1);
  }
  if (uHand.z > .01) { vec2 e = p - uHand.xy; float d = length(e); if (d < 3.) g += e / max(d, .05) * cos(d * 9. - uTime * 6.) * .10 * uHand.z * smoothstep(3., .3, d) * smoothstep(.0, .3, d) * smoothstep(.3, .05, px); }
  vec3 N = normalize(vec3(-g.x, 1., -g.y)); nv = dot(N, V); if (nv < .02) { N = normalize(N + V * (.02 - nv)); nv = .02; }
  vec3 R = reflect(-V, N); R = normalize(vec3(R.x, abs(R.y) + .006, R.z));
  float fres = (.02 + .98 * pow(1. - nv, 5.)) / (1. + 5. * sqrt(rough));

  // what the water shows
  vec3 seen = skyBase(R);
  vec2 way = R.xz / max(length(R.xz), 1e-3); float climb = R.y / max(length(R.xz), 1e-3), blur = .05 + sqrt(rough) * 1.6;
  vec3 warm = vec3(0.); float dark = 0.;
  for (int i = 0; i < 5; i++) {
    vec4 w = uTower[i]; vec2 e = w.xy - p; float ahead = dot(e, way); if (ahead <= 0.) continue;
    float side = abs(e.x * way.y - e.y * way.x), high = ahead * climb, k = w.w, soft = .1 + ahead * blur * .22;
    float r = mix(1.25 * k, 3.3 * k, smoothstep(2.1 * k, .2 * k, high));
    dark = max(dark, smoothstep(r + soft, r - soft, side) * smoothstep(w.z + soft * 3., w.z - soft * 3., high));
  }
  seen = mix(seen, uHorizon * .10, dark * .9);
  if (R.z < -.01) {
    // the word, stretched and torn by the waves
    float far = (uWord.z - vP.z) / R.z; vec2 q = (vP.xy + R.xy * far - uWord.xy) / uWord.w, half2 = vec2(0.);
    if (far > 0. && uHalf.x + uHalf.y > .001) {
      float tall = sqrt(rough) * far * .75 / uWord.w;
      if (q.y > -1.2 - tall && q.y < 2.2 + tall) for (int i = -2; i <= 2; i++) half2 += halves(q + vec2(0., float(i) * tall * .42), .05 + tall * .5) * (i == 0 ? .30 : abs(i) == 1 ? .22 : .13);
      vec2 m = (q - vec2(${n(WORD.length / 2)}, .5)) / vec2(4.6, 1.9 + tall);
      warm += uWarm * (dot(half2, vec2(1.)) * 2.5 + exp(-dot(m, m)) * .05 * dot(uHalf.xy, vec2(1.)));
    }
    for (int i = 0; i < 2; i++) {
      float on = uNameOn[i]; if (on <= .001) continue;
      float to = (uName[i].z - vP.z) / R.z; vec2 k = (vP.xy + R.xy * to - uName[i].xy) / uNameOn.z; float tall = sqrt(rough) * to * 1.6 / uNameOn.z;
      if (to > 0. && k.x > -.4 && k.x < 13.3 && k.y > -.8 - tall && k.y < 1.8 + tall) for (int j = -1; j <= 1; j++) warm += uWarm * on * smoothstep(-.10 - tall * .3, .12 + tall * .3, ink(uWords, uNameBox[i], uNameLine[i], k + vec2(0., float(j) * tall * .6))) * .55;
    }
  }
  // the lamps and their shafts
  for (int i = 0; i < 5; i++) {
    vec3 A = uLampAt[i].xyz, L = A - vP; float d2 = dot(L, L); if (uLampAt[i].w <= .001) continue;
    warm += uWarm * min(uLampAt[i].w * glitter(N, V, L / sqrt(d2), .0003) * 2.6 / (d2 * .10 + 6.), 5.) / max(fres, .05);
    if (uBeam[i].w <= .001) continue;
    vec3 D = uBeam[i].xyz, w0 = vP - A; float bb = dot(R, D), dd = dot(R, w0), ee = dot(D, w0), den = max(1. - bb * bb, .02), u = max((bb * ee - dd) / den, 0.), v = clamp((ee - bb * dd) / den, 0., 46.);
    float off = length(w0 + R * u - D * v), wide = .5 + v * uSpread + u * blur * .3;
    warm += uWarm * uBeam[i].w * exp(-off * off / (wide * wide) * 1.6) * .15 * pow(1. - v / 50., 1.5) / sqrt(den) / (1. + v * .03);
    // where the light itself lies on the sea
    float s2 = dot(w0, D), far2 = length(w0 - D * s2), r = .5 + max(s2, 0.) * uSpread;
    if (s2 > 0.) run += uWarm * uBeam[i].w * exp(-far2 * far2 / (r * r)) / (1. + s2 * s2 * .0007) * (.010 + .8 * sat(dot(N, -D) - .02) * .5 + min(glitter(N, V, -D, .006) * .02, .5));
  }
  // the whale: seen from below in the water while it is in the air, and as light in the water while it is under it
  vec3 deep3 = vec3(0.);
  if (uBorn > .001) {
    float over = 0.;
    for (int i = 0; i < ${SPINE}; i++) {
      vec4 w = uWhale[i]; vec3 e = w.xyz - vP; float ahead = dot(e, R), wide = .15 + max(ahead, 0.) * blur * .5;
      if (ahead > 0. && w.y > -w.w) over = max(over, smoothstep(w.w + wide, w.w - wide, length(e - R * ahead)));
      float under = max(-w.y, 0.), r = w.w * 1.3 + under * .8; deep3 += uCold * exp(-dot(e.xz, e.xz) / (r * r)) * exp(-under * .30) * smoothstep(w.w * 1.2, -.3, w.y);
    }
    seen = mix(seen, vec3(.010, .020, .026) + uCold * .05 * uBorn, over * .9);
    deep3 *= uBorn * .16;
  }
  for (int i = 0; i < 2; i++) { vec4 r = uShoal[i]; if (r.w > .002) { vec2 e = p - r.xy; deep3 += (i == 0 ? uWarm * .9 : uCold) * r.w * exp(-dot(e, e) / (r.z * r.z)) * (.55 + .9 * noise(p * 1.3 + uTime * vec2(.5, -.4))); } }
  // the boat and whoever stands in it
  vec3 E = vec3(bx, vP.y - .35, bz) / vec2(2.35, .82).xyy, G = vec3(dot(R.xz, along), R.y, dot(R.xz, vec2(-along.y, along.x))) / vec2(2.35, .82).xyy; E.y *= .82 / .62; G.y *= .82 / .62;
  float at = max(-dot(E, G) / dot(G, G), 0.), miss = length(E + G * at), man = 0.;
  { vec2 e = uBoat.xy - p; float ahead = dot(e, way); if (ahead > 0.) man = smoothstep(.34, .20, abs(e.x * way.y - e.y * way.x)) * smoothstep(2.15, 1.9, ahead * climb); }
  float shut = max(smoothstep(1.12, .86, miss) * step(.0001, at), man);
  seen = mix(seen, vec3(.004, .005, .005), shut); warm *= (1. - shut * .96) * uMirrored;
  vec3 c = mix(vec3(.0012, .0060, .0075) + uAmbient * .055 * (1. + s.x * 3.), seen, fres) + warm * fres;
  // the moon's road, broken by every wave
  c += uMoonCol * min(glitter(N, V, uMoonAt, .0004) * .016, 1.1) * uGlow * (1. - dark) * (1. - shut);
  if (uLantern.w > 0.) {
    vec3 L = uLantern.xyz - vP; float d2 = dot(L, L); L /= sqrt(d2);
    c += uLanternCol * (min(glitter(N, V, L, .0008) * .012 / (.4 + d2 * .10), 2.) * (1. - shut * .7) + .007 / (.6 + d2 * .22) * vec3(.5, 1., .85));
  }
  c += run + deep3 * (.6 + 1.2 * smoothstep(-.08, .16, s.x)) * (1. - shut * .5);
  // the sea is alive: whatever stirs it makes it shine
  if (uAlive.x > .001 || uAlive.y > .001) {
    // thin threads that the waves pull apart and push together again
    vec2 w = p + g * 2.2 + .5 * vec2(noise(p * .9 + uTime * .11), noise(p * .9 - uTime * .13 + 7.)); float lines = 1. - abs(noise(w * 1.15 + uTime * vec2(.05, -.07)) * 2. - 1.), small = 1. - abs(noise(R2 * w * 2.9 - uTime * vec2(.09, .06)) * 2. - 1.);
    float web = (pow(lines, 7.) * .55 + pow(small, 10.) * .45) * (.35 + 1.1 * noise(p * 1.9 - uTime * .17)), some = smoothstep(.40, .80, noise(p * .21 + uTime * .03) * .7 + noise(p * .57 - uTime * .04) * .3);
    float touched = uHand.z * exp(-dot(p - uHand.xy, p - uHand.xy) * .55) * 1.6 + wake * .8 + torn * 1.4, near = exp(-dot(b, b) * .016), clearly = smoothstep(.55, .04, px);
    float shine = uAlive.x * (touched + near * some * .55) + uAlive.y * (.10 + some * .8);
    c += uCold * shine * mix(.10, web, clearly) * .42 + uCold * uAlive.x * touched * .035;
  }
  // ice goes on under water, and there it is green
  for (int i = 0; i < ${FLOES}; i++) { vec4 f = uFloe[i]; float d = length(p - f.xy) - f.z; if (d < 2.) c += (uAmbient + uMoonCol * .05) * vec3(.35, 1.05, .95) * exp(-max(d, 0.) * 3.2) * .34; }
  // foam where the sea meets rock, and a little on the wake
  vec2 churn = R2 * (p + .22 * sin(p.yx * 2.9 + uTime * .5)); float foam = wake * .12 * smoothstep(.30, .95, noise(churn * 3.1) * .55 + noise(R2 * churn * 7.7 + uTime * .2) * .45);
  for (int i = 0; i < 5; i++) {
    vec4 w = uTower[i]; vec2 e = p - w.xy; float a = atan(e.y, e.x), d = length(e) - 3.9 * w.w * (1. + .12 * sin(a * 3. + w.x) + .07 * sin(a * 5. + 2.)), breath = .5 + .5 * sin(uTime * .8 + a * 2. + w.x);
    if (d < 3.) foam += smoothstep(1.5 + breath * .8, -.1, d) * smoothstep(.38, .72, noise(p * 2.1 + vec2(uTime * .25, d * 1.5)) * .6 + noise(p * 6.3 - uTime * .2) * .4) * smoothstep(.5, .06, px);
  }
  foam = sat(foam + torn * smoothstep(.34, .78, noise(churn * 2.3 + uTime * .3) * .55 + noise(R2 * churn * 6.1 - uTime * .4) * .45) * smoothstep(1., .1, px) * .8);
  c = mix(c, (uMoonCol * .16 + uAmbient * 1.4) * .8 + run * .6, foam * .7);
  o = vec4(airlight(c, vP, cameraPosition), dist);
}
`;

// ---- the bank of mist ------------------------------------------------------------------------------------------------

/** A wall of mist that stands on the water. The lamps make it glow, and what they throw on it has a body: every letter is a shaft of light seen from the side. */
const MIST_VERT = /* glsl */ `
in vec3 position; uniform mat4 viewMatrix, projectionMatrix; uniform vec4 uBank4; out vec3 vP;
void main() { vP = vec3(uBank4.x + position.x * uBank4.y * 1.3, (position.y * .5 + .5) * (uBank4.z + 3.) - .6, uBank4.w); gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }
`;
const MIST_FRAG = /* glsl */ `
${COMMON}
${SKY}
${AIR}
${HALVES}
in vec3 vP;
layout(location = 0) out vec4 o;
uniform vec3 cameraPosition, uAmbient, uWarm; uniform float uTime;
uniform vec4 uBank4;    // middle, half its width, how high, how far out
uniform vec4 uSpot[2];  // where each lamp hits it: x, y, how wide, how bright
void main() {
  vec3 ray = vP - cameraPosition; float far = length(ray); ray /= far;
  float thick = 0., lit = 0.;
  for (int i = 0; i < 3; i++) {
    // three sheets of it, one behind the other: they slide past each other when the camera moves
    vec2 q = vP.xy + ray.xy / max(-ray.z, .2) * float(i) * 2.2; vec2 m = q * vec2(.085, .15) + vec2(uTime * (.018 + .009 * float(i)) + float(i) * 7.3, -uTime * .010);
    float body = noise(m) * .52 + noise(R2 * m * 2.6 + uTime * .02) * .30 + noise(m * 6.1 - uTime * .03) * .18;
    float x = abs(q.x - uBank4.x) / uBank4.y, top = q.y / uBank4.z, edge = smoothstep(1.05, .35, x + (body - .5) * .55) * smoothstep(1.02, .45, top + (body - .5) * .8);
    float d = edge * smoothstep(.22, .74, body + .16 * (1. - top)); thick += (1. - thick) * d * .46; lit += d * (1. - .28 * float(i));
  }
  thick *= clear(far, 2.5);
  float moon = pow(sat(dot(ray, uMoonAt) * .5 + .5), 3.);
  vec3 c = (uHorizon * 1.05 + uAmbient * .35 + uMoonCol * .055 * moon) * (.55 + .6 * lit) * thick;
  float pool = 0.;
  for (int i = 0; i < 2; i++) { vec2 e = (vP.xy - uSpot[i].xy) / (uSpot[i].z * vec2(1.75, 1.)); pool += exp(-dot(e, e) * 1.5) * uSpot[i].w; }
  c += uWarm * pool * (.05 + .30 * thick) * (.4 + lit * .5);
  vec2 q = (vP.xy - uWord.xy) / uWord.w; float w = max(fwidth(q.y) * .9, .012);
  if (uHalf.x + uHalf.y > .001 && q.y > -1.6 && q.y < 2.6) {
    vec2 h = halves(q, w), deep = halves(q, .12); float both = h.x + h.y, live = .94 + .06 * noise(vec2(uTime * 1.7, 3.));
    // the light goes on through the mist behind every letter, away from its lamp
    vec2 shaft = vec2(0.);
    for (int i = 1; i <= 5; i++) { float k = float(i) - .5 + ign(gl_FragCoord.xy) * .8, fall = exp(-k * .52); shaft.x += halves(q - vec2(.17, -.035) * k, .10).x * fall; shaft.y += halves(q + vec2(.17, .035) * k, .10).y * fall; }
    float grain = noise(q * vec2(1.1, 2.3) + uTime * vec2(.11, -.05)) * .6 + noise(q * vec2(3.1, 5.3) - uTime * .09) * .4;
    vec3 hot = uWarm * vec3(1.05, 1.08, 1.15) * (.55 + .75 * grain + .30 * sat(q.y)) * (.75 + .35 * lit);
    c = mix(c, c * .35, sat(both)); c += (hot * both * 1.25 + (hot + .12) * deep.x * deep.y * .3) * live + uWarm * (shaft.x + shaft.y) * .30 * (.5 + thick);
    thick = max(thick, sat(both) * .5);
  }
  o = vec4(c, thick) * clear(far, 1.);
}
`;

// ---- things that are built -------------------------------------------------------------------------------------------

const STONE: V3 = [0.44, 0.45, 0.44], DARK: V3 = [0.035, 0.045, 0.052], IRON: V3 = [0.045, 0.055, 0.062], PALE: V3 = [0.5, 0.52, 0.52];
const ringOf = (r: number, y: number, sides = 24): V3[] => Array.from({ length: sides + 1 }, (_, i) => [Math.cos((i / sides) * Math.PI * 2) * r, y, Math.sin((i / sides) * Math.PI * 2) * r]);

/** Gallery, railing and a room of glass, with its floor at `y`. Light 1 is the lamp. */
function lantern(m: Model, y: number, r: number, roof: readonly (readonly [number, number])[]) {
  const rail = r * 1.9;
  m.lathe([[r * 1.3, y - 0.5], [rail, y - 0.12], [rail + 0.08, y - 0.1], [rail + 0.08, y + 0.04], [r, y + 0.05]], { mat: "iron", color: IRON, cap: 0.9 });
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; m.rod(0.025, 0.82, { at: [Math.cos(a) * rail, y + 0.02, Math.sin(a) * rail], mat: "iron", color: IRON, sides: 5 }); }
  for (const h of [0.42, 0.82]) m.tube(ringOf(rail, y + h, 28), 0.03, { mat: "iron", color: IRON, sides: 5 });
  m.lathe([[r * 1.05, y], [r * 1.05, y + 0.4], [r, y + 0.44]], { mat: "iron", color: IRON });
  m.lathe([[r * 0.93, y + 0.42], [r * 0.93, y + 1.62]], { mat: "glass", glow: 1, sides: 20 });
  for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; m.rod(0.028, 1.24, { at: [Math.cos(a) * r * 0.97, y + 0.4, Math.sin(a) * r * 0.97], mat: "iron", color: IRON, sides: 5 }); }
  m.tube(ringOf(r * 0.97, y + 1.02, 24), 0.022, { mat: "iron", color: IRON, sides: 5 });
  m.lathe(roof.map(([a, b]) => [a * r, y + 1.6 + b] as const), { mat: "iron", color: DARK, cap: 0.9 });
}

/** Round and built of stone, with a dark band. */
function stoneTower() {
  const m = new Model(), wall = (y: number) => 1.12 + 0.62 * Math.pow(1 - y / 9.1, 1.6);
  const course = (from: number, to: number, more: number) => Array.from({ length: 6 }, (_, i) => { const y = lerp(from, to, i / 5); return [wall(y) + more, y] as const; });
  m.lathe([[1.95, 0], [1.93, 0.45], [1.78, 0.5]], { mat: "stone", color: STONE, size: 0.42, cap: 0.7 });
  m.lathe(course(0.45, 9.1, 0), { mat: "stone", color: STONE, size: 0.4, sides: 32 });
  m.lathe(course(3.1, 4.7, 0.025), { mat: "stone", color: DARK, size: 0.4, sides: 32 });
  m.lathe(course(6.3, 7.7, 0.025), { mat: "stone", color: DARK, size: 0.4, sides: 32 });
  for (const [y, a] of [[2.35, 1.5], [5.5, 1.1], [8.3, 1.5]] as const) m.group({ turn: [0, Math.PI / 2 - a, 0] }, () => {
    m.box([0.5, 0.86, 0.16], { at: [0, y, wall(y) + 0.0], mat: "stone", color: PALE, size: 0.5 });
    m.box([0.3, 0.6, 0.1], { at: [0, y, wall(y) + 0.06], mat: "glass", glow: 2, bevel: 0.01 });
  });
  m.box([1.0, 1.8, 0.24], { at: [0.9, 0.95, 1.45], turn: [0, 0.55, 0], mat: "stone", color: PALE, size: 0.4 });
  m.box([0.72, 1.55, 0.14], { at: [0.96, 0.85, 1.54], turn: [0, 0.55, 0], mat: "wood", color: [0.06, 0.05, 0.045], size: 0.14 });
  lantern(m, 9.4, 0.86, [[1.28, 0], [1.2, 0.12], [0.62, 0.78], [0.2, 1.0], [0.17, 1.2], [0.26, 1.32], [0.17, 1.46], [0.05, 1.5], [0.03, 2.2], [0, 2.22]]);
  return m.build(64);
}

/** Four legs of iron with a stair in the middle. */
function ironTower() {
  const m = new Model(), foot = 2.35, head = 0.78, top = 9.3, half = (y: number) => lerp(foot, head, Math.pow(y / top, 0.86));
  const levels = [0, 2.6, 4.9, 6.9, 8.4, top], corner = (y: number, i: number): V3 => { const a = Math.PI / 4 + (i * Math.PI) / 2; return [Math.cos(a) * half(y) * 1.28, y, Math.sin(a) * half(y) * 1.28]; };
  for (let i = 0; i < 4; i++) {
    m.tube(levels.map((y) => corner(y, i)), 0.13, { mat: "iron", color: IRON, sides: 7 });
    m.rod(0.42, 0.4, { at: corner(0, i), mat: "stone", color: STONE, size: 0.4 });
    for (let k = 0; k < levels.length - 1; k++) {
      m.tube([corner(levels[k], i), corner(levels[k + 1], (i + 1) % 4)], 0.045, { mat: "iron", color: IRON, sides: 5 });
      m.tube([corner(levels[k], (i + 1) % 4), corner(levels[k + 1], i)], 0.045, { mat: "iron", color: IRON, sides: 5 });
      if (k) m.tube([corner(levels[k], i), corner(levels[k], (i + 1) % 4)], 0.075, { mat: "iron", color: IRON, sides: 6 });
    }
  }
  m.lathe([[3.75, -1.9], [3.6, -0.5], [3.5, 0.02], [0, 0.04]], { mat: "stone", color: STONE, size: 0.45, cap: 0.95, sides: 28 });
  for (let i = 0; i < 6; i++) m.lathe([[0.56, i * 1.55], [0.56, i * 1.55 + 1.55]], { mat: "paint", color: i % 2 ? [0.16, 0.022, 0.018] : PALE, sides: 20 });
  // where the keeper lives
  m.box([1.9, 1.35, 1.7], { at: [0, 3.35, 0], mat: "wood", color: [0.3, 0.31, 0.31], size: 0.2, grain: "x" });
  for (const s of [-1, 1]) m.box([2.15, 0.09, 1.12], { at: [0, 4.3, s * 0.46], turn: [s * 0.5, 0, 0], mat: "iron", color: DARK, cap: 1 });
  for (const x of [-0.45, 0.45]) m.box([0.36, 0.5, 0.06], { at: [x, 3.4, 0.86], mat: "glass", glow: 2, bevel: 0.01 });
  m.box([2.5, 0.08, 2.4], { at: [0, 2.62, 0], mat: "wood", color: [0.14, 0.13, 0.12], cap: 0.8 });
  lantern(m, 9.6, 0.98, [[1.18, 0], [1.16, 0.1], [1.02, 0.42], [0.72, 0.74], [0.3, 0.93], [0.12, 0.98], [0.1, 1.3], [0.2, 1.42], [0.1, 1.55], [0, 1.58]]);
  return m.build(64);
}

/** Low and square, with a house beside it. */
function squareTower() {
  const m = new Model();
  for (let i = 0; i < 4; i++) m.box([2.5 - i * 0.24, 1.75, 2.5 - i * 0.24], { at: [0, 0.85 + i * 1.68, 0], mat: "stone", color: STONE, size: 0.4, bevel: 0.05, cap: 0.8 });
  m.box([2.9, 1.9, 2.3], { at: [2.3, 0.95, 0], mat: "stone", color: PALE, size: 0.4 });
  for (const s of [-1, 1]) m.box([3.1, 0.12, 1.55], { at: [2.35, 2.35, s * 0.62], turn: [s * 0.62, 0, 0], mat: "iron", color: DARK, cap: 1 });
  m.box([0.4, 0.8, 0.4], { at: [3.2, 2.8, 0], mat: "stone", color: STONE, size: 0.2, cap: 1 });
  for (const y of [2.4, 4.6]) m.box([0.34, 0.6, 0.1], { at: [0, y, 1.22 - y * 0.07], mat: "glass", glow: 2, bevel: 0.01 });
  lantern(m, 7.0, 0.72, [[1.3, 0], [1.2, 0.1], [0.5, 0.7], [0.16, 0.9], [0.12, 1.3], [0, 1.32]]);
  return m.build(56);
}

/** Broken ledges of rock with snow on them. `seed` turns the noise. */
function rock(fine: boolean) {
  const m = new Model(), wob = (a: number, k: number) => Math.sin(a * 3 + k * 2.1) * 0.16 + Math.sin(a * 5 - k * 3.7 + 1) * 0.1 + Math.sin(a * 9 + k * 7) * 0.05;
  const nu = fine ? 72 : 44, nv = fine ? 34 : 22;
  m.sheet((u, v) => {
    const a = Math.round(u * nu) === nu ? 0 : u * Math.PI * 2, steps = 5, s = v * steps, k = Math.floor(s), f = s - k;
    // each ledge is nearly flat, then falls away
    const out = (k + Math.min(1, f * 1.7)) / steps, down = (k + smooth(0.42, 1, f)) / steps, w = 1 + wob(a, k * 0.8 + (f > 0.6 ? 0.8 * (f - 0.6) : 0));
    const r = Math.pow(out, 0.8) * w, y = 1 - down * 1.32 + Math.sin(a * 2 + k) * 0.06 * out + Math.sin(a * 11 + k * 5) * 0.025 * out;
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  }, nu, nv, { mat: "rock", color: [0.105, 0.115, 0.12], cap: 0.92 });
  return m.build(48);
}

/** A piece of the ice that covered all this in January: broken straight, snow on top, worn round at the water. */
function floe(sides: number, seed: number, fine: boolean) {
  const m = new Model(), cuts = Array.from({ length: sides }, (_, i) => [((i + 0.35 * Math.sin(i * 7.3 + seed)) / sides) * Math.PI * 2, 0.8 + 0.2 * Math.sin(i * 4.7 + seed * 3)] as const), nu = fine ? 44 : 30;
  const reach = (a: number) => Math.min(...cuts.map(([at, far]) => (Math.cos(a - at) > 0.2 ? far / Math.cos(a - at) : 9))) * (1 + 0.018 * Math.sin(a * 13 + seed) + 0.012 * Math.sin(a * 29));
  const lumps = (x: number, z: number) => 0.045 * Math.sin(x * 3.1 + seed) * Math.sin(z * 2.7 + seed * 2) + 0.022 * Math.sin(x * 7.3 + z * 5.1 + seed) + 0.10 * Math.exp(-((x - 0.3) ** 2 + (z + 0.25) ** 2) * 9);
  const around = (u: number) => (u >= 1 ? 0 : u * Math.PI * 2);
  m.sheet((u, v) => { const a = around(u), r = reach(a) * 0.965 * v, x = Math.cos(a) * r, z = Math.sin(a) * r; return [x, 0.17 + lumps(x, z) - 0.07 * smooth(0.86, 1, v), z]; }, nu, fine ? 8 : 6, { mat: "snow", color: [0.78, 0.85, 0.92], glow: 1 });
  m.sheet((u, v) => { const a = around(u), notch = 0.03 * Math.sin(a * 17 + seed * 5 + v * 4), r = reach(a) * (0.965 + 0.05 * Math.sin(v * 2.6) + notch * v), x = Math.cos(a) * r, z = Math.sin(a) * r; return [x, lerp(0.105 + lumps(x, z), -0.24, v), z]; }, nu, 4, { mat: "rock", color: [0.3, 0.62, 0.66], glow: 1 });
  return m.build(40);
}

/** Planked, pointed at both ends, about as long as two people. x is ahead, the water stands at `DRAFT`. */
function boat() {
  const m = new Model(), long = 4.7, wood: V3 = [0.10, 0.066, 0.045], light: V3 = [0.18, 0.125, 0.085];
  const half = (x: number) => 0.8 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs((2 * x) / long), 2.6)), 0.75), top = (x: number) => 0.66 + 0.36 * Math.pow(Math.abs((2 * x) / long), 2.4), keel = (x: number) => 0.5 * Math.pow(Math.abs((2 * x) / long), 5);
  const skin = (x: number, a: number, less = 0): V3 => { const c = Math.pow(Math.max(0, Math.cos(a)), 0.62), h = top(x) - keel(x); return [x, top(x) - (h - less) * c, Math.sign(a) * Math.pow(Math.abs(Math.sin(a)), 0.9) * Math.max(0, half(x) - less)]; };
  m.sheet((u, v) => skin((u - 0.5) * long, (v - 0.5) * Math.PI, 0.025), 36, 14, { mat: "wood", color: wood, size: 0.16, flip: true });
  // outside, seven planks a side, each lapping over the one below it and all of them meeting at the posts
  for (const s of [-1, 1]) for (let i = 0; i < 7; i++) {
    const lap = (k: number, u: number): V3 => { const x = (u - 0.5) * long, a = s * lerp(Math.PI / 2, 0.02, k / 7), [px, py, pz] = skin(x, a); return [px, py, pz]; };
    const shade = 0.8 + 0.4 * Math.abs(Math.sin(i * 2.7 + s)), color: V3 = i === 1 ? [0.16, 0.17, 0.165] : [wood[0] * shade, wood[1] * shade, wood[2] * shade];
    m.sheet((u, v) => { const [x, y, z] = lap(i + Math.min(1, v * 1.25), u), out = v > 0.99 ? 0 : 0.022 * Math.min(1, v * 1.25); return [x, y - out * 0.35, z + s * out]; }, 40, 5, { mat: "wood", color, size: 0.6, flip: s > 0 });
  }
  const line = (side: number, dy = 0) => Array.from({ length: 33 }, (_, i): V3 => { const x = (i / 32 - 0.5) * long; return [x, top(x) + dy, side * half(x)]; });
  for (const s of [-1, 1]) { m.tube(line(s, 0.015), 0.042, { mat: "wood", color: light, size: 0.3, cap: 0.7 }); m.tube(line(s, -0.13).map(([x, y, z]) => [x, y, z * 1.015] as V3), 0.022, { mat: "wood", color: light, size: 0.3 }); }
  for (const s of [-1, 1]) m.tube([[s * 1.95, 0.2, 0], [s * 2.2, 0.37, 0], [s * 2.34, 0.62, 0], [s * 2.38, 0.95, 0], [s * 2.42, 1.2, 0]], 0.05, { mat: "wood", color: light, size: 0.3, round: true, cap: 0.7 });
  for (let i = 0; i < 9; i++) { const x = (i - 4) * 0.45; m.tube(Array.from({ length: 13 }, (_, k) => skin(x, (k / 12 - 0.5) * 3.0, 0.02)), 0.024, { mat: "wood", color: light, size: 0.2, sides: 5 }); }
  const floor = DRAFT + FLOOR;
  for (let i = 0; i < 6; i++) m.box([3.0 - Math.abs(i - 2.5) * 0.22, 0.03, 0.15], { at: [0, floor - 0.015, (i - 2.5) * 0.165], mat: "wood", color: [0.09, 0.065, 0.045], size: 0.2, grain: "x" });
  for (const x of [-1.15, 1.1]) m.box([0.3, 0.045, half(x) * 2 - 0.02], { at: [x, 0.62, 0], mat: "wood", color: light, size: 0.16, grain: "z", cap: 0.5 });
  // oars, laid down
  for (const [z, tilt, at] of [[-0.27, 0.05, 0.42], [0.27, -0.035, 0.5]] as const) m.group({ at: [at, 0.685, z], turn: [0, tilt, 0.012] }, () => {
    m.tube([[-1.75, 0, 0], [1.25, 0, 0]], 0.026, { mat: "wood", color: light, size: 0.3 });
    m.slab([[-2.3, -0.075], [-1.75, -0.03], [-1.75, 0.03], [-2.3, 0.075]], 0.028, { turn: [Math.PI / 2 + 0.2, 0, 0], mat: "wood", color: light });
  });
  // a coil of rope on the bow
  m.tube(Array.from({ length: 90 }, (_, i): V3 => { const a = i * 0.42, r = 0.23 - (i % 45) * 0.0028; return [1.62 + Math.cos(a) * r, 0.6 + Math.floor(i / 15) * 0.034 + (i % 15) * 0.0022, Math.sin(a) * r * 0.9]; }), 0.021, { mat: "cloth", color: [0.36, 0.3, 0.2], size: 0.035, sides: 6 });
  m.box([0.7, 0.03, 0.5], { at: [1.62, 0.575, 0], mat: "wood", color: wood, size: 0.14 });
  // a gull has decided that this is its boat
  m.group({ at: [2.42, 1.2, 0], turn: [0, Math.PI, 0] }, () => {
    const round = (u: number) => 0.088 * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.72)), 0.8), back = (u: number) => 0.085 + 0.055 * smooth(0.25, 1, u);
    m.sheet((u, v) => { const a = v * Math.PI * 2, k = round(u); return [lerp(-0.23, 0.15, u), back(u) + Math.cos(a) * k, Math.sin(a) * k]; }, 16, 14, { mat: "paint", color: [0.62, 0.64, 0.66], both: true });
    // folded wings, dark where they cross over the tail
    for (const [from, to, color] of [[0.16, 0.86, [0.2, 0.235, 0.27]], [-0.12, 0.16, [0.03, 0.033, 0.038]]] as const) m.sheet((u, v) => { const w = lerp(from, to, u), a = (v - 0.5) * 3.1, k = Math.max(0.012, round(clamp01(w + 0.02)) * 1.08); return [lerp(-0.23, 0.15, w), back(clamp01(w)) + 0.006 + Math.cos(a) * k, Math.sin(a) * k]; }, 10, 12, { mat: "paint", color, both: true });
    const head = Array.from({ length: 9 }, (_, i) => [Math.sin((i / 8) * Math.PI), -Math.cos((i / 8) * Math.PI)] as const);
    m.group({ at: [0.085, 0.245, 0], scale: [0.056, 0.05, 0.048] }, () => m.lathe(head, { mat: "paint", color: [0.68, 0.69, 0.7], sides: 14, part: 1 }));
    m.tube([[0.12, 0.242, 0], [0.19, 0.228, 0]], 0.011, { mat: "paint", color: [0.42, 0.24, 0.05], sides: 5, part: 1 });
  });
  return m.build(72);
}

// ---- the story -------------------------------------------------------------------------------------------------------

/** How long the story is, counted in its first act. Every moment below is on that clock: up to 1 the question and its answer, from there on a change and a yes. */
const LONG = 1.5;

/** The lantern is held up, and the ring of light leaves it. */
const ASK = 0.238;
const askedFrom = boatAt(ASK);
const ringAt = (t: number) => 1 + 84 * Math.pow(clamp01((t - ASK) / 0.135), 1.15);
/** The lines set off, and the lantern goes up again. That ring takes its time: everybody should see who it wakes. */
const TOUCH = 0.966, YES = 1.165;
const yesAt = (t: number) => 1 + 92 * Math.pow(clamp01((t - YES) / 0.2), 1.1);
/** What the two of them know swims together under the water and becomes one thing. Its nose comes up at the first of these moments, and its tail is under again at the second. */
const OUT = 0.785, IN = 0.905;
/** How many seconds that takes: whatever falls off it falls by this clock. The film is told the same in `lib/acts.ts`. */
const LEAP = 5;
/** Up through the surface at one place and down at another, in one even curve. */
function leap([[x0, z0], [x1, z1], high]: Place["leap"], deep = 5): V3[] {
  const half = Math.hypot(x1 - x0, z1 - z0) / 2, k = Math.log((high + deep) / deep);
  return Array.from({ length: 45 }, (_, i) => { const a = (i / 44 - 0.5) * 2 * (1 + 21 / half); return [(x0 + x1) / 2 + ((x1 - x0) / 2) * a, (high + deep) * Math.exp(-k * a * a) - deep, (z0 + z1) / 2 + ((z1 - z0) / 2) * a]; });
}
/** An ember, a flicker, and then a lamp. */
const waken = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : 0.1 * smooth(0, 0.2, x) + 0.9 * smooth(0.3, 1, x) * (0.62 + 0.38 * Math.sin(x * 41) * Math.sin(x * 17 + 1)));
/** Something heavy that turns: it starts slowly, goes a little too far and comes back. */
const swung = (x: number) => { const e = smooth(0, 0.86, x); return e + 0.035 * Math.sin(Math.PI * smooth(0.66, 1, x)); };
const A = Math.PI / 180;

type Now = {
  boat: number; ring: number; ringOn: number; run: number; runOn: number; calm: number;
  /** How far awake each lamp is, how bright its shaft is, and where the shaft points. */
  awake: [number, number, number, number, number]; shaft: [number, number, number, number, number]; aim: [V3, V3, V3, V3, V3];
  /** The two halves of the word, and how loose the pieces are. */
  half: [number, number]; loose: number;
  /** How much of each name is written, and how bright it is. */
  name: [number, number, number, number, number]; nameOn: [number, number, number, number, number];
  /** The first shaft is passing right over whoever asked. */
  near: number;
  /** How far the line to each of the other three has got, and how bright the lines are. How far the yes has come. */
  got: [number, number, number]; line: number; yes: number;
};
const now: Now = { boat: 0, ring: 0, ringOn: 0, run: 0, runOn: 0, calm: 0, awake: [0, 0, 0, 0, 0], shaft: [0, 0, 0, 0, 0], aim: [[0, 0, -1], [0, 0, -1], [0, 0, -1], [0, 0, -1], [0, 0, -1]], half: [0, 0], loose: 1, name: [0, 0, 0, 0, 0], nameOn: [0, 0, 0, 0, 0], near: 0, got: [0, 0, 0], line: 0, yes: 0 };

const heading = (from: V3, to: V3) => Math.atan2(to[0] - from[0], from[2] - to[2]);
const toward = (az: number, el: number): V3 => [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
const climb = (from: V3, to: V3) => Math.atan2(to[1] - from[1], Math.hypot(to[0] - from[0], to[2] - from[2]));

/** `opening` is the picture on this project's own page before the story begins: everything lit, as it will be. */
function tell(t: number, frame: Frame, p: Place, eye: V3, opening = 0): Now {
  const word: V3 = [p.word[0], p.word[1] + p.word[3] * 0.5, p.word[2]], a = lampOf(p.towers[0], 0), b = lampOf(p.towers[1], 1), s = now;
  s.boat = boatAt(t);
  s.ring = ringAt(t);
  s.ringOn = smooth(ASK, ASK + 0.012, t) * (1 - smooth(0.335, 0.375, t));
  s.run = 58 * smooth(0.755, 0.86, t);
  s.runOn = smooth(0.755, 0.77, t) * (1 - smooth(0.81, 0.86, t)) * 0.8;
  if (t > 1) { s.ring = yesAt(t); s.ringOn = smooth(YES, YES + 0.012, t) * (1 - smooth(YES + 0.16, YES + 0.215, t)); }
  s.calm = smooth(0.6, 0.76, t);
  s.awake[0] = waken((t - 0.385) / 0.05);
  s.awake[1] = waken((t - 0.415) / 0.05);
  // the first two say who they are and step back for the answer, the others follow when a line has reached them. In the end all of them shine
  const back = lerp(1, 0.42, smooth(0.54, 0.6, t)) * (1 - smooth(0.735, 0.79, t));
  for (const i of [0, 1, 2, 3, 4] as const) {
    const from = i < 2 ? 0.425 + i * 0.027 : TOUCH + (i - 2) * 0.012 + 0.098;
    s.name[i] = smooth(from, from + 0.043, t);
    // on a phone they would stand in front of each other until the camera has come down again
    const again = upright(p) && i < 2 ? 1.37 : YES + 0.08;
    s.nameOn[i] = Math.max(i < 2 ? back : 0.8, smooth(again, again + 0.07, t));
  }
  // the first one looks across the sea, past whoever asked, and then at the mist
  const endA = heading(a, word), turnA = lerp(196 * A, endA, swung((t - 0.522) / 0.098));
  const low = Math.exp(-(((turnA - 146 * A) / 0.5) ** 2));
  s.near = Math.exp(-(((turnA - 146 * A) / 0.7) ** 2));
  s.aim[0] = toward(turnA, lerp(climb(a, word), -11 * A, low));
  s.shaft[0] = smooth(0.52, 0.545, t);
  s.half[0] = smooth(0.598, 0.632, t);
  // the second comes in along the mist from the right. At the very end it turns round, and looks at us
  const endB = heading(b, word), us = heading(b, eye) - Math.PI * 2 * (heading(b, eye) > 0 ? 1 : 0), leave = smooth(0, 0.34, Math.max(0, frame.pass));
  const turnB = lerp(lerp(52 * A, endB, swung((t - 0.655) / 0.09)), us, leave);
  s.aim[1] = toward(turnB, lerp(climb(b, word), climb(b, eye), leave));
  s.shaft[1] = smooth(0.65, 0.67, t);
  s.half[1] = waken((t - 0.71) / 0.045) * (1 - smooth(0.02, 0.2, frame.pass));
  s.loose = 1 - smooth(0.725, 0.76, t);

  // the second act
  s.yes = t > YES ? yesAt(t) : -9;
  s.line = smooth(TOUCH, TOUCH + 0.01, t) * lerp(1, 0.3, smooth(YES + 0.1, YES + 0.22, t));
  for (const i of [0, 1, 2] as const) {
    const [x, z] = p.towers[2 + i], away = Math.hypot(x, z - boatAt(t)), hit = YES + 0.2 * Math.pow(clamp01((away - 1) / 92), 1 / 1.1);
    s.got[i] = clamp01((t - TOUCH - i * 0.012) / 0.115);
    s.awake[2 + i] = waken((t - hit) / 0.045);
    s.shaft[2 + i] = smooth(hit + 0.02, hit + 0.06, t) * 0.8;
    // each looks its own way, over the sea and not at us, and never quite keeps still
    const [az, el] = (upright(p) ? OUT_TALL : OUT_WIDE)[i];
    s.aim[2 + i] = toward((az + 7 * Math.sin(frame.time * 0.11 + i * 2.1) - 46 * (1 - smooth(hit + 0.02, hit + 0.13, t))) * A, el * A);
  }
  // while the lines wait for their yes, the answer steps back a little
  const wait = 1 - 0.45 * smooth(0.9, TOUCH, t) * (1 - smooth(YES, YES + 0.09, t));
  s.half[0] *= wait;
  s.half[1] *= wait;

  if (opening > 0.001) {
    for (const i of [0, 1] as const) { s.awake[i] = Math.max(s.awake[i], opening); s.shaft[i] = Math.max(s.shaft[i], opening * opening); s.half[i] = Math.max(s.half[i], smooth(0.35, 1, opening)); }
    s.aim[0] = toward(endA, climb(a, word));
    s.aim[1] = toward(endB, climb(b, word));
    s.loose = Math.min(s.loose, 1 - smooth(0.4, 0.95, opening));
    s.calm = Math.max(s.calm, opening);
    s.near = 0;
  }
  return s;
}
/** Where the last three look, in degrees: which way, and how high. */
const OUT_WIDE = [[-74, 9], [58, 10], [-22, 13]] as const, OUT_TALL = [[-70, 14], [66, 16], [-12, 40]] as const;

// ---- the camera ------------------------------------------------------------------------------------------------------

/** Where the camera is, seen from the boat: which way it looks (degrees), how far behind, how high, how far to the side; then how far it looks up, its lens, and how the picture is moved. */
type Shot = readonly [az: number, far: number, high: number, side: number, tilt: number, fov: number, x: number, y: number];
const SHOTS: readonly (readonly [number, Shot])[] = [
  [0, [-51, 8.1, 1.35, 0, -2.2, 36, 0.42, 0]],
  [0.09, [-46, 8.4, 1.5, 0, -2.2, 36, 0.42, 0]],
  [0.225, [-5, 13.6, 5.5, 1.2, -5, 50, 0, 0.1]],
  [0.36, [-3, 14.8, 5.8, 0.6, -4.5, 50, 0, 0.1]],
  [0.45, [0, 13, 3.2, 0.4, 0, 42, 0, 0.12]],
  [0.52, [0, 12.6, 2.9, 0.2, 0.5, 41, 0, 0.12]],
  [0.63, [0, 12, 1.8, 0, 2, 37, 0, 0.05]],
  [0.76, [0, 12.8, 1.05, 0, 2, 35, 0, 0]],
  [0.84, [0, 12.8, 1.0, 0, 2, 35, 0, 0]],
  // up, until the whole coast is in the picture
  [0.985, [-2, 25, 13.5, 0, -12.5, 52, 0, 0.1]],
  [1.1, [-1, 26, 14, 0, -12.5, 52, 0, 0.1]],
  [1.165, [0, 19, 7.4, 0, -6, 48, 0, 0.1]],
  [1.32, [1, 25, 9.5, 0, -6, 53, 0, 0.06]],
  [1.455, [0, 20, 1.5, 2.5, 0, 49, 0.06, 0.3]],
];
const PHONE: readonly (readonly [number, Shot])[] = [
  [0.255, [-1, 11.5, 5.0, 0.5, -5, 54, 0, 0.12]],
  [0.36, [0, 12, 5.2, 0.3, -4, 54, 0, 0.12]],
  [0.46, [0, 10.5, 2.9, 0.3, 1, 46, 0, 0.12]],
  [0.52, [0, 10.2, 2.7, 0.2, 1.5, 46, 0, 0.12]],
  [0.63, [0, 10.5, 1.8, 0, 5, 47, 0, 0.06]],
  [0.76, [0, 11, 1.2, 0, 5.5, 47, 0, 0.1]],
  [0.84, [0, 11, 1.2, 0, 5.5, 47, 0, 0.1]],
  [0.985, [0, 19, 14.5, 0, -14, 58, 0, 0.24]],
  [1.1, [0, 20, 15, 0, -14, 58, 0, 0.24]],
  [1.165, [0, 14, 7, 0, -5, 56, 0, 0.28]],
  [1.32, [0, 18, 8.5, 0, -3, 57, 0, 0.26]],
  [1.455, [0, 18.5, 1.6, 0, 0, 48, 0, 0.19]],
];
function framed([az0, far, high, side, tilt, fov, x, y]: Shot, t: number): Pose {
  const az = az0 * A, pos: V3 = [-Math.sin(az) * far + Math.cos(az) * side, high, boatAt(t) + Math.cos(az) * far + Math.sin(az) * side], d = toward(az, tilt * A);
  return { pos, look: [pos[0] + d[0] * 30, pos[1] + d[1] * 30, pos[2] + d[2] * 30], fov, shift: [x, y], focus: [Math.max(3, Math.abs(far)), lerp(2.8, 60, smooth(0.09, 0.2, t)), lerp(0.55, 0, smooth(0.09, 0.2, t))] };
}
/** On a phone the introduction stands above the boat, and this many pixels from the top the picture is clear again. On a very narrow one it takes up two more lines. */
const READ = 580, NARROW = 350, MORE = 650;
/** The lens is as high as their head. So with the horizon down there, and from far enough away, there is room for all of them and the boat. On a tablet it is beside the words. */
function phone({ view, aspect }: Frame): typeof PHONE {
  const read = view * aspect < NARROW ? MORE : READ, low = Math.max(-0.66, Math.min(-0.4, 1 - (2 * read) / view)), far = 5.7 / (1 + low), aside = lerp(0.12, 0.36, smooth(840, 1000, view));
  return [[0, [-33, far, 1.8, 0, 0, 44, aside, low]], [0.165, [-20, far, 1.9, 0, 0, 44, aside, low]], ...PHONE];
}
function camera(t: number, frame: Frame): Pose {
  const shots = frame.portrait ? phone(frame) : SHOTS;
  let i = 1;
  while (i < shots.length - 1 && t > shots[i][0]) i++;
  const [t0, a] = shots[i - 1], [t1, b] = shots[i], k = smooth(t0, t1, t);
  return framed(a.map((v, j) => lerp(v, b[j], k)) as unknown as Shot, t);
}

/** Where to stand, what to look at, the lens, and how the picture is moved. */
type View = readonly [pos: V3, look: V3, fov: number, x: number, y: number];
/** The same story on this project's own page, one picture for every part of the text. The words are on the left, or at the foot of a phone. */
const PAGE: readonly (readonly [wide: Shot | View, tall: Shot | View])[] = [
  /* title     */ [[0, 11, 1.2, 0, 5.5, 42, 0.42, -0.12], [0, 11, 1.2, 0, 5.5, 47, 0, 0.35]],
  /* problem   */ [[-7, 15, 6.5, 0, -7, 44, 0.42, 0.1], [-6, 14, 6.5, 0, -8, 54, 0, 0.45]],
  /* solution  */ [[-21, 6.4, 2.1, 0, -2, 38, 0.38, 0], [-28, 7.4, 2.4, 0, -9, 44, 0.05, 0.42]],
  /* ask       */ [[-2, 14, 9, 0.4, -12, 50, 0.42, 0.05], [-2, 13, 7, 0.4, -12, 54, 0, 0.42]],
  /* plan      */ [[0, 11, 2.9, 0.3, 2, 44, 0.44, -0.05], [0, 10.5, 2.9, 0.3, 1, 46, 0, 0.42]],
  /* leave out */ [[[0, 3.2, 3], [0, 4.6, -25], 42, 0.44, 0], [[0, 3, 2], [0, 4.2, -25], 50, 0, 0.42]],
  /* one query */ [[0, 11, 1.2, 0, 5.5, 44, 0.44, -0.12], [0, 11, 1.2, 0, 5.5, 47, 0, 0.24]],
  /* touched   */ [[0, 18, 14.5, 0, -16, 48, 0.42, 0.05], [0, 20, 15, 0, -14, 58, 0, 0.56]],
  /* yes       */ [[0, 15, 8, 0, -5, 52, 0.42, 0], [0, 17, 11, 0, -13, 56, 0, 0.42]],
  /* built     */ [[[-2.4, 7.3, -19.2], [-7.7, 6.8, -25], 38, 0.42, 0], [[-3.2, 8.2, -17], [-7.7, 7.3, -25], 44, 0, 0.42]],
  /* results   */ [[0, 17, 4.6, 1.5, 3, 48, 0.42, -0.05], [0, 18.5, 1.6, 0, 0, 48, 0, 0.26]],
];
function page(k: number, t: number, portrait: boolean): Pose {
  const i = Math.min(PAGE.length - 2, Math.max(0, Math.floor(k))), at = (n: number): Pose => {
    const shot = PAGE[n][portrait ? 1 : 0];
    if (typeof shot[0] === "number") return { ...framed(shot as Shot, t), focus: undefined };
    const [pos, look, fov, x, y] = shot as View;
    return { pos, look, fov, shift: [x, y] };
  };
  return mixPose(at(i), at(i + 1), smooth(0, 1, k - i));
}

// ---- the stage -------------------------------------------------------------------------------------------------------

/** Ice that drifts by: x, z, size, which shape, and its turn. The first ones are the closest to the boat's course. */
const ICE: readonly (readonly [number, number, number, 0 | 1])[] = [
  [3.1, 17.6, 0.75, 0], [-4.3, 9.5, 1.5, 1], [5.2, 6.4, 1.3, 0], [-6.8, 1.2, 1.9, 0], [7.6, -3.4, 2.1, 1], [-5.4, 15.6, 0.9, 1], [-9.5, 6.4, 1.2, 1], [10.2, 2.6, 1.1, 0], [-3.9, -6.5, 1.0, 1], [4.6, -11, 1.5, 0], [-8.4, -13.5, 1.7, 1], [9.5, 11.8, 1.6, 1],
  [-12.5, -5, 2.6, 0], [13.5, -9, 1.8, 0], [-14, 10, 1.5, 0], [-1.8, -17, 1.2, 0], [7.4, -19.5, 1.9, 1], [15.5, -17, 1.5, 1], [-21, -4, 2.3, 1], [-24, 7, 1.7, 0], [21, -8, 2.4, 0], [-10, -21, 1.3, 0], [2.6, -24, 1.0, 1], [25, -20, 2.0, 1], [-27, -18, 2.2, 0], [12, -26, 1.2, 0], [-19, 14, 1.2, 1], [18, 4, 1.6, 0],
  // small broken pieces keep the big ones company
  ...Array.from({ length: 34 }, (_, i): [number, number, number, 0 | 1] => { const a = i * 2.399, r = 5.5 + ((i * 5.7) % 30); return [Math.cos(a) * r + Math.sign(Math.cos(a)) * 3.2, Math.sin(a) * r - 6, 0.16 + ((i * 0.37) % 1) * 0.42, (i & 1) as 0 | 1]; }),
];
const WARM: V3 = [1, 0.5, 0.17];

export function createDvindexStage(): Stage {
  const group = new THREE.Group(), floats = new THREE.Group();
  let ready = false, spray = 0, towers: [Props, Props, Props], rocks: Props, ice: [Props, Props], hull: Props, beams: Beams, glows: Glows, puffs: Puffs, names: Sign[], whale: Whale, laid: Place | null = null;
  /** What is being read on this project's own page, or -1 in the film, and where the camera is. */
  let part = -1, eye: V3 = [0, 0, 0];
  const opening = () => (part < 0 ? 0 : 1 - smooth(0.12, 0.8, part)), during = (i: number) => (part < 0 ? 0 : 1 - smooth(0.2, 0.8, Math.abs(part - i)));
  const place = ({ portrait, aspect }: Frame, t: number) => (part >= 0 || portrait ? (t > AWAY ? TALL_THEN : TALL) : t > AWAY ? WIDE_THEN : aspect > BROAD ? WIDER : WIDE);
  const v4 = (count: number) => Array.from({ length: count }, () => new THREE.Vector4());
  const own = {
    uCalm: { value: 0 }, uWarm: { value: new THREE.Vector3(...WARM) }, uWords: { value: null as THREE.Texture | null }, uPieces: { value: null as THREE.Texture | null },
    uBox: { value: WORD.box }, uLine: { value: WORD.line }, uWord: { value: new THREE.Vector4() }, uHalf: { value: new THREE.Vector3() },
    uBoat: { value: new THREE.Vector4(0, 0, 0, -1) }, uTower: { value: v4(5) }, uFloe: { value: v4(FLOES) }, uRing: { value: v4(2) }, uMirrored: { value: 1 }, uLampAt: { value: v4(5) }, uBeam: { value: v4(5) }, uGot: { value: new THREE.Vector3() }, uFrom: { value: new THREE.Vector4(0, 0, -9, 0) }, uSpread: { value: 0.15 }, uHand: { value: new THREE.Vector3() },
    uName: { value: v4(2) }, uNameBox: { value: [0, 1].map((i) => phrase("dvindex", NAMES[i]).box) }, uNameLine: { value: [0, 1].map((i) => phrase("dvindex", NAMES[i]).line) }, uNameOn: { value: new THREE.Vector3() },
    uBank4: { value: new THREE.Vector4() }, uSpot: { value: v4(2) },
    uCold: { value: new THREE.Vector3(0.10, 0.62, 0.85) }, uBorn: { value: 0 }, uWhale: { value: v4(SPINE) }, uShoal: { value: v4(2) }, uSplash: { value: v4(2) }, uAlive: { value: new THREE.Vector2() },
  } satisfies Uniforms;
  const swell: [number, number, number] = [0, 0, 0], late: [number, number, number] = [0, 0, 0], bone: [number, number, number] = [0, 0, 0], list: Puff[] = [];

  /** How many seconds ago the whale came out of the water (0), or went back in (1). */
  const since = (i: 0 | 1, t: number) => { const [out, back] = whale.cross, speed = (back + BODY - out) / LEAP; return ((t - OUT) / (IN - OUT)) * LEAP - (i ? (back - out + 1.5) / speed : 0); };

  /** The boat answers the sea a moment later, and rolls longer than the wave that pushed it. Something as heavy as a whale right beside it is another matter. */
  function ride(t: number, time: number) {
    const z = boatAt(t), calm = Math.max(smooth(0.6, 0.76, t), opening()), wide = !laid || !upright(laid), wave = since(1, t) - (wide ? 1.1 : 0.35), push = wave > 0 ? smooth(0, 0.5, wave) * Math.exp(-wave * 0.55) * (wide ? 0.6 : 1) : 0;
    sea(0, z, time - 0.15, calm, swell);
    sea(0, z, time - 0.45, calm, late);
    return { z, y: swell[0] * 0.9 + push * 0.22 * Math.sin(wave * 3.1), pitch: Math.atan(-late[2]) * 0.8 + 0.012 * Math.sin(time * 0.9) + push * 0.05 * Math.sin(wave * 2.6 + 1), roll: -Math.atan(late[1]) * 0.9 + 0.034 * Math.sin(time * 0.74 + 1) * (1 - calm * 0.4) - push * 0.15 * Math.sin(wave * 3.1 + 0.4) };
  }

  /** What only changes from one place to another. */
  function lay(p: Place) {
    if (laid?.leap !== p.leap) whale.lay(leap(p.leap), p.leap[3]);
    laid = p;
    const [a, b, c, d, e] = p.towers, put = ([x, z, scale, turn]: Tower) => ({ at: [x, ROCK * scale - 0.12, z] as V3, scale, turn });
    towers[0].set(0, put(a)); towers[0].set(1, put(e));
    towers[1].set(0, put(b));
    towers[2].set(0, put(c)); towers[2].set(1, put(d));
    p.towers.forEach(([x, z, k], i) => {
      own.uTower.value[i].set(x, z, (ROCK + (i === 1 ? 12.6 : i === 0 || i === 4 ? 12.4 : 9.6)) * k, k);
      const turn = i * 2.3 + 0.6;
      rocks.set(i * 3, { at: [x, i === 1 ? -1.95 : -0.15, z], scale: 3.5 * k, turn, pitch: 0 });
      rocks.set(i * 3 + 1, { at: [x + Math.cos(turn) * 3.6 * k, -0.35, z + Math.sin(turn) * 2.6 * k + 0.8], scale: 1.7 * k, turn: turn * 2.1, roll: 0.12 });
      rocks.set(i * 3 + 2, { at: [x - Math.cos(turn * 1.7) * 4.6 * k, -0.4, z + 1.7 * k], scale: 1.1 * k, turn: turn * 3.3, pitch: 0.15 });
    });
    const [x, y, z, cap] = p.word;
    own.uWord.value.set(x - (WORD.length * cap) / 2, y, z, cap);
    own.uBank4.value.set(x, p.mist[0], p.mist[1], z);
    const [first, second, large] = p.names;
    names.forEach((name, i) => {
      if (i > 1) {
        const [x, y, z] = lampOf(p.towers[i], i === 4 ? 0 : 2), [up, cap, right] = p.over[i - 2];
        return name.place([x + right, y + up, z], [1, 0, 0], [0, 1, 0], cap, true);
      }
      const [x, y, z] = i ? second : first, at: V3 = [i ? x - name.length * large : x, y, z];
      name.place(at, [1, 0, 0], [0, 1, 0], large);
      own.uName.value[i].set(...at, 0);
    });
    own.uNameOn.value.z = large;
    whale.at(whale.cross[0], bone);
    (whale.uniforms.uMeet.value as THREE.Vector3).set(...bone);
    (whale.uniforms.uFeet.value as THREE.Vector4).set(p.towers[0][0], p.towers[0][1], p.towers[1][0], p.towers[1][1]);
  }

  /** Water thrown into the air: a crown round the place where the whale came out, and a much bigger one where it falls back in. */
  function splash(t: number) {
    for (const i of [0, 1] as const) {
      const ago = since(i, t), n = i ? spray - Math.floor(spray / 3) : Math.floor(spray / 3);
      if (ago <= 0 || ago > 4.2) continue;
      whale.at(whale.cross[i], bone);
      for (let k = 0; k < n; k++) {
        const a = k * 2.4 + i, h = (k * 0.618) % 1, x = ago - (i ? 1.5 : 1.1) * ((k * 0.382) % 1), long = i ? 2.3 : 1.7;
        if (x <= 0 || x > long) continue;
        const up = (i ? 4.2 : 2.6) * (0.55 + 0.7 * h), out = (i ? 1.3 : 0.9) + x * (0.7 + 0.9 * h), size = (i ? 0.6 : 0.42) + x * (i ? 0.95 : 0.6), k1 = i ? 1 : 0.7;
        list.push({ at: [bone[0] + Math.cos(a) * out, Math.max(size * 0.35, up * x - 2.6 * x * x), bone[2] + Math.sin(a) * out], size, wide: 1.15, thick: 0.36 * k1 * smooth(0, 0.18, x) * Math.pow(1 - x / long, 1.3), age: 0.35 + 0.6 * (x / long), seed: k * 0.73 + i * 5, heat: [0, 0.042 * k1, 0.085 * k1] });
      }
    }
  }

  /** The light in the sea, all of it told by the story's clock. */
  function shine(t: number, s: Now, p: Place) {
    const u = whale.uniforms, [out, back] = whale.cross, speed = (back + BODY - out) / LEAP, head = lerp(out, back + BODY, (t - OUT) / (IN - OUT)), born = smooth(OUT - 0.022, OUT - 0.012, t);
    const swim = [clamp01((t - 0.545) / 0.225), clamp01((t - 0.555) / 0.215)] as const, after = clamp01((t - IN) / 0.12);
    whale.swim(head);
    u.uPace.value = speed;
    u.uIdle.value = 1 - smooth(0.42, 0.49, t);
    (u.uSwim.value as THREE.Vector2).set(...swim);
    (u.uSpent.value as THREE.Vector4).set(1 - (1 - after) ** 2, smooth(IN, IN + 0.02, t) * lerp(1, 0.62, smooth(1, 1.12, t)), Math.max(0, s.yes), smooth(YES, YES + 0.32, t));
    own.uBorn.value = born;
    whale.skin.visible = born > 0 && head > out - 1 && head < back + BODY + 1.5;
    BONES.forEach(([at, thick], i) => { whale.spine(at, bone); own.uWhale.value[i].set(bone[0], bone[1], bone[2], thick); });
    // once it is all the way down there is nothing left of it but light
    if (head > back + BODY + 1.5) own.uBorn.value = Math.max(0, 1 - (head - back - BODY - 1.5) / 10);
    // the light they throw on the water: the same way as in the whale's own shader
    const [xm, , zm] = (u.uMeet.value as THREE.Vector3).toArray();
    for (const i of [0, 1] as const) {
      const q = swim[i] * 1.16, near = 1 - Math.pow(1 - clamp01(q / 0.5), 2.2), climb = smooth(0.46, 0.82, q), leave = smooth(0, 1, smooth(0.8, 1, q)), a = (1 - i) * Math.PI + q * 24, r = lerp(2.7, 0.85, climb), [x, z] = p.towers[i];
      own.uShoal.value[i].set(lerp(lerp(x, Math.cos(a) * r, near), xm, leave), lerp(lerp(z, s.boat + Math.sin(a) * r, near), zm, leave), 1.5 + climb * 1.6, 0.10 * smooth(0, 0.1, q) * (1 - 0.6 * climb) * (1 - born));
    }
    for (const i of [0, 1] as const) {
      const ago = since(i, t);
      whale.at(whale.cross[i], bone);
      own.uSplash.value[i].set(bone[0], bone[2], ago > 0 ? 1.2 + 9 * (1 - Math.exp(-ago * 0.45)) : 0, ago > 0 ? (i ? 1 : 0.55) * smooth(0, 0.35, ago) * Math.exp(-ago * 0.42) : 0);
    }
    own.uAlive.value.set(1 - 0.5 * smooth(0.6, 0.76, t), 0.46 * smooth(0, 0.6, after) * lerp(1, 0.4, smooth(1, 1.15, t)));
  }

  return {
    id: "dvindex", bare: true, open: true, entrance: "lantern", object: group, floats, trail: TRAIL,

    async load({ shared, quality, texture }) {
      const low = quality.tier === "low", words = await texture("words-dvindex.webp"), all: Uniforms = { ...shared, ...own };
      own.uWords.value = words;
      own.uPieces.value = pieces();
      const across = low ? 84 : 132, out = low ? 100 : 156, fan = new THREE.PlaneGeometry(2, 1, across, out).translate(0, 0.5, 0);
      const water = new THREE.Mesh(fan, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: WATER_VERT, fragmentShader: WATER_FRAG, uniforms: all, side: THREE.DoubleSide }));
      const mist = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: MIST_VERT, fragmentShader: MIST_FRAG, uniforms: all, ...OVER }));
      water.frustumCulled = mist.frustumCulled = false;
      water.renderOrder = 8; // after everything that hides it
      mist.renderOrder = 13;
      towers = [new Props(stoneTower(), shared, { count: 2, lamps: 2 }), new Props(ironTower(), shared, { lamps: 2 }), new Props(squareTower(), shared, { count: 2, lamps: 1 })];
      rocks = new Props(rock(!low), shared, { count: 15, lamps: 2, shadow: 4 });
      ice = [new Props(floe(7, 1.3, !low), shared, { count: ICE.filter((f) => f[3] === 0).length, shadow: 3 }), new Props(floe(6, 4.1, !low), shared, { count: ICE.filter((f) => f[3] === 1).length, shadow: 3 })];
      hull = new Props(boat(), shared, { snowed: 0.45, lamps: 3 });
      beams = new Beams(5, shared);
      glows = new Glows(6, shared);
      spray = low ? 12 : 21;
      puffs = new Puffs((low ? 12 : 22) + spray, shared);
      whale = new Whale(low ? 7000 : 14000, !low, all);
      names = NAMES.map((name) => new Sign(words, "dvindex", name, shared, { tint: WARM, halo: 0.8, whole: true }));
      group.add(...towers.map((p) => p.mesh), rocks.mesh, ice[0].mesh, ice[1].mesh, hull.mesh, whale.skin, water);
      floats.add(mist, puffs.mesh, beams.mesh, glows.mesh, ...names.map((name) => name.mesh), whale.light);
      ready = true;
    },

    walker(at, frame) {
      const t = at * LONG, { z, y, roll } = ride(t, frame.time), up = smooth(0.205, 0.245, t), rest = smooth(0.4, 0.48, t) * (1 - smooth(0.665, 0.72, t)) + 1.7 * smooth(0.85, 0.94, t) * (1 - smooth(YES - 0.035, YES, t));
      const burst = (when: number, long: number) => Math.exp(-(((t - when) / long) ** 2));
      return {
        s: 40 - z, stand: true, y: y + FLOOR, raise: lerp(0.12, 1.35, up) - rest * 0.6, lean: 0.05 + Math.sin(frame.time * 0.74 + 0.4) * 0.03, turn: roll * 0.8 + 0.04 * Math.sin(frame.time * 0.31) + 0.62 * up,
        power: 0.9 + 1.5 * up * (burst(ASK + 0.012, 0.03) + burst(YES + 0.014, 0.035)) + 0.25 * up, reach: 3.6, glow: 0.072 + 0.05 * (burst(ASK + 0.008, 0.026) + burst(YES + 0.01, 0.03)),
      };
    },

    pose(t, frame) {
      const pose = camera(t * LONG, frame);
      part = -1;
      eye = pose.pos;
      return pose;
    },

    view(k, t, frame) {
      const pose = page(k, t * LONG, frame.portrait);
      part = k;
      eye = pose.pos;
      return pose;
    },

    air(at, frame): Partial<Air> {
      const wide = smooth(0.1, 0.24, at * LONG);
      return {
        moonAz: frame.portrait ? -66 : -42, moonEl: 9.5, moonPower: 0.72, moonTint: [0.7, 0.9, 1], moonSize: 1.7, zenith: [0.003, 0.012, 0.022], horizon: [0.014, 0.045, 0.058], ambient: [0.012, 0.036, 0.05],
        clouds: 0.7, fog: lerp(0.011, 0.0085, wide), glow: 0.8, halo: 0, ring: 0, stars: 0.8, dust: 0.25, snow: 0.05, wind: 2.2, hand: 0.15, contrast: 0.42, ink: [0.93, 1.01, 1.045],
      };
    },

    flare: (_, frame) => lampOf(place(frame, 1).towers[1], 1),

    update(at, frame) {
      if (!ready) return false;
      const t = at * LONG, p = place(frame, t), { time } = frame, s = tell(t, frame, p, eye, opening()), lamps = [lampOf(p.towers[0], 0), lampOf(p.towers[1], 1)] as const;
      if (laid !== p) lay(p);
      own.uCalm.value = s.calm;
      shine(t, s, p);

      // a finger in the water
      const hand = own.uHand.value, ray = frame.hand?.ray, reach = ray && ray.direction.y < -0.03 ? -ray.origin.y / ray.direction.y : 0, soft = 1 - Math.exp(-frame.dt * 9);
      if (ray && reach > 0 && reach < 40) { hand.x += (ray.origin.x + ray.direction.x * reach - hand.x) * soft; hand.y += (ray.origin.z + ray.direction.z * reach - hand.y) * soft; hand.z += ((frame.still ? 0 : frame.hand!.live) - hand.z) * soft; }
      else hand.z *= 1 - soft;

      const { z, y, pitch, roll } = ride(t, time);
      hull.set(0, { at: [0, y - DRAFT, z], turn: -Math.PI / 2, pitch, roll });
      own.uBoat.value.set(0, z, 0, -1);
      // the gull sleeps with its head down, until there is something to see
      const up = smooth(0.745, 0.765, t);
      hull.move(1, [0, lerp(2.6, -0.2, up), 0], [2.335, 1.445, 0], [lerp(0.03, 0, up), lerp(-0.03, 0.02, up), 0]);

      const seen = [0, 0];
      ICE.forEach(([x, z0, size, kind], i) => {
        const at = z0 + Math.sin(time * 0.05 + i) * 0.35, ax = x + Math.sin(time * 0.043 + i * 2) * 0.3;
        sea(ax, at, time - 0.1, s.calm, swell);
        ice[kind].set(seen[kind]++, { at: [ax, swell[0] * 0.92 + 0.02, at], scale: size, turn: i * 1.7 + time * 0.012 * (i % 2 ? 1 : -1), pitch: (-swell[1] * 0.6) / (0.5 + size), roll: (-swell[2] * 0.6) / (0.5 + size), lit: [Math.exp(-(((Math.hypot(ax, at - (t > 1 ? z : askedFrom)) - s.ring) / (1 + s.ring * 0.03)) ** 2)) * s.ringOn] });
        if (i < FLOES) own.uFloe.value[i].set(ax, at, size * 0.82, 0);
      });

      // the question, and later the yes: when the ring reaches a tower, its glass catches it for a moment
      const from = t > 1 ? z : askedFrom;
      own.uRing.value[0].set(0, from - 0.4, s.ring, s.ringOn);
      own.uGot.value.set(...s.got);
      own.uFrom.value.set(0, z, s.yes, s.line);
      own.uRing.value[1].set(p.word[0], p.word[2] + 1, s.run, s.runOn);
      const glint = (i: number) => { const [x, z1] = p.towers[i], d = Math.hypot(x, z1 - from) - s.ring; return Math.exp(-((d / 5) ** 2)) * s.ringOn; };
      const kinds = [0, 1, 2, 2, 0] as const;
      // where words lie over the water, a road of light under them would only be a smear
      own.uMirrored.value = 1 - Math.max(during(9) * 0.94, frame.portrait ? Math.max(during(0) * 0.8, during(10) * 0.7) : 0);
      p.towers.forEach((tower, i) => {
        const at = lampOf(tower, kinds[i]), on = s.awake[i], look = s.aim[i], k = tower[2];
        // a lamp that looks at you is blinding
        const dx = eye[0] - at[0], dy = eye[1] - at[1], dz = eye[2] - at[2], l = Math.hypot(dx, dy, dz), face = Math.pow(clamp01((look[0] * dx + look[1] * dy + look[2] * dz) / l), 90) * s.shaft[i];
        const power = on * (0.9 + 0.08 * Math.sin(time * 1.3 + i * 2)) + glint(i) * 0.2;
        glows.set(i, [at[0], at[1], at[2]], 0.36 * k * (1 + face * 1.4), power > 0.002 ? [1.5 * power * (1 + face * 5), 0.8 * power * (1 + face * 5), 0.3 * power * (1 + face * 5)] : [0.005, 0.012, 0.016], 15 + face * 22);
        own.uLampAt.value[i].set(at[0], at[1], at[2], power * (1 + face * 3));
        own.uBeam.value[i].set(...look, s.shaft[i]);
        const far = i < 2 ? Math.min(62, Math.hypot(p.word[0] - at[0], p.word[2] - at[2]) * 1.9 + 14 * face) : 46, breath = 1 + 0.07 * Math.sin(time * 0.9 + i * 2.4), g = s.shaft[i] * breath * 1.5 * (1 - 0.62 * (i ? 0 : s.near));
        beams.set(i, at, [at[0] + look[0] * far, at[1] + look[1] * far, at[2] + look[2] * far], 0.34 * k, 0.4 + far * own.uSpread.value, [g * 1.9, g * 1.05, g * 0.42], 0.95);
        if (i < 2) {
          // where it meets the mist
          const reach = look[2] < -0.05 ? (p.word[2] - at[2]) / look[2] : 0;
          own.uSpot.value[i].set(at[0] + look[0] * reach, at[1] + look[1] * reach, 0.5 + reach * own.uSpread.value * 1.35, reach > 0 && reach < 60 ? s.shaft[i] * breath * 0.55 : 0);
        }
      });
      towers[0].light(1, [1.3, 0.72, 0.3], 1); towers[1].light(1, [1.3, 0.72, 0.3], 1); towers[2].light(1, [1.3, 0.72, 0.3], 1);
      for (const tower of towers) tower.light(2, [1, 0.45, 0.13], 1);
      const [a, b, c, d, e] = p.towers;
      const lit = (i: number, tower: Tower, k: number, lamp: number, window: number) => ({ at: [tower[0], ROCK * tower[2] - 0.12, tower[1]] as V3, scale: tower[2], turn: tower[3], lit: [lamp, window] });
      towers[0].set(0, lit(0, a, 0, s.awake[0] * 3.4 + glint(0) * 0.55, Math.max(smooth(0.4, 0.43, t), opening()) * 0.8));
      towers[0].set(1, lit(4, e, 0, s.awake[4] * 3.4 + glint(4) * 0.55, s.awake[4] * 0.8));
      towers[1].set(0, lit(1, b, 1, s.awake[1] * 3.4 + glint(1) * 0.55, Math.max(smooth(0.43, 0.46, t), opening()) * 0.8));
      towers[2].set(0, lit(2, c, 2, s.awake[2] * 3.4 + glint(2) * 0.55, s.awake[2] * 0.8));
      towers[2].set(1, lit(3, d, 2, s.awake[3] * 3.4 + glint(3) * 0.55, s.awake[3] * 0.8));

      // the word
      const whole = Math.max(smooth(0.752, 0.772, t), opening()), gone = 1 - smooth(0.05, 0.3, frame.pass);
      own.uHalf.value.set(s.half[0] * (0.62 + 0.38 * whole), s.half[1] * (0.62 + 0.38 * whole), s.loose);
      names.forEach((name, i) => {
        const power = s.nameOn[i] * 0.42 * gone;
        name.show(s.name[i], power);
        if (i < 2) own.uNameOn.value.setComponent(i, s.name[i] * power);
      });

      // light from the word and from a passing beam on whatever floats
      const glow = (s.half[0] + s.half[1]) * 0.5 * (0.5 + 0.5 * whole), word: V3 = [p.word[0], p.word[1] + p.word[3] * 0.5, p.word[2] + 2];
      const passing = (q: V3, i: 0 | 1): V3 => { const [x, y1, z1] = s.aim[i], from = lamps[i], along = Math.max(0, (q[0] - from[0]) * x + (q[1] - from[1]) * y1 + (q[2] - from[2]) * z1), off = Math.hypot(q[0] - from[0] - x * along, q[1] - from[1] - y1 * along, q[2] - from[2] - z1 * along), r = 0.8 + along * own.uSpread.value, g = along > 0 ? Math.exp(-((off / r) ** 2)) * s.shaft[i] * 5 : 0; return [g, g * 0.55, g * 0.2]; };
      hull.lamp(0, word, 34, [glow * 2.2, glow * 1.15, glow * 0.42]);
      hull.lamp(1, lamps[0], 60, passing([0, 1, z], 0));
      hull.lamp(2, lamps[1], 60, passing([0, 1, z], 1));
      for (const f of ice) {
        f.light(1, WARM, 0.42);
        f.lamp(0, word, 30, [glow * 2, glow * 1.05, glow * 0.4]);
        f.lamp(1, lamps[0], 17, [s.awake[0] * 0.5, s.awake[0] * 0.27, s.awake[0] * 0.1]);
        f.lamp(2, lamps[1], 17, [s.awake[1] * 0.5, s.awake[1] * 0.27, s.awake[1] * 0.1]);
        // the patch of sea the first shaft is lying on right now
        const [x, y1, z1] = s.aim[0], reach = y1 < -0.02 ? Math.min(50, -lamps[0][1] / y1) : 0, k = reach > 0 ? s.shaft[0] * 2 : 0;
        f.lamp(3, [lamps[0][0] + x * reach, 2, lamps[0][2] + z1 * reach], 9, [k, k * 0.55, k * 0.2]);
      }
      for (const i of [0, 1] as const) rocks.lamp(i, [lamps[i][0], lamps[i][1] - 2, lamps[i][2] + 3], 6, [s.awake[i] * 0.55, s.awake[i] * 0.3, s.awake[i] * 0.11]);
      towers[0].lamp(0, word, 16, [glow * 0.9, glow * 0.48, glow * 0.17]);
      towers[1].lamp(0, word, 16, [glow * 0.9, glow * 0.48, glow * 0.17]);

      // sea smoke: the water is warmer than the air
      list.length = 0;
      for (let i = 0; i < puffs.count - spray; i++) {
        const side = i % 2 ? 1 : -1, x = side * (6 + ((i * 7.3) % 26)) + Math.sin(time * 0.04 + i) * 2, zz = -14 - ((i * 11.7) % 34), size = 1.3 + ((i * 3.1) % 1.6);
        const near = Math.exp(-((x - lamps[0][0]) ** 2 + (zz - lamps[0][2]) ** 2) / 90) * s.awake[0] + Math.exp(-((x - lamps[1][0]) ** 2 + (zz - lamps[1][2]) ** 2) / 90) * s.awake[1];
        list.push({ at: [x, size * 0.45, zz], size, wide: 4.5, thick: 0.16, age: 0.75, seed: i * 0.41, heat: [near * 0.10, near * 0.05, near * 0.018] });
      }
      splash(t);
      puffs.draw(list, eye);
      return false;
    },
  };
}
