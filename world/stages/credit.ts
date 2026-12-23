import * as THREE from "three";
import { COMMON, SKY } from "../glsl";
import { Glows } from "../lights";
import { Model, Props } from "../model";
import { Pass, target, type Uniforms } from "../passes";
import { Puffs, type Puff } from "../puffs";
import { FOG } from "../terrain";
import { STEP, Trail } from "../trail";
import { Trees, type Tree } from "../trees";
import type { Frame, Pose, Stage, StageContext, V3 } from "../types";
import { clamp01, lerp, mix3, smooth } from "../types";
import { phrase, WRITING } from "../writing";
import { THRESHOLD } from "./plan";

/**
 * A rope bridge over a canyon is the scale from 0 to 100: the further out they go, the higher the risk. Eight lamps hang on it, one for
 * every detail. Each one they light sends a spark up into a great arch of a hundred stars, and the arch fills. At 72 a plank breaks.
 *
 * They walk towards -z. The canyon runs along x, and the main camera hangs in the middle of it and looks along -x, so 0 is on the left.
 */
const NEAR = -5, SPAN = 40, SAG = 2.2;
/** How far across, 0 to 1, and back. */
const across = (z: number) => (NEAR - z) / SPAN, deep = (u: number) => NEAR - SPAN * u;
/** Where the lamps hang. Some details weigh more than others, so they are not evenly spaced. */
const LAMPS = [0.085, 0.175, 0.285, 0.36, 0.465, 0.54, 0.64, 0.715] as const;
const SCORE = 0.72, GAP = 0.727, MAST = 0.695;
/** Half the width of the deck, and how high the hand rope is above it: high at the posts, lower in the middle. */
const WIDE = 0.62, rail = (u: number) => 0.94 + 0.55 * Math.abs(2 * clamp01(u) - 1) ** 5;

// ---- noise -------------------------------------------------------------------------------------------------------

const fract = (x: number) => x - Math.floor(x);
const hash = (x: number, y = 0) => {
  let a = fract(x * 0.1031), b = fract(y * 0.1031), c = a;
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  a += d; b += d; c += d;
  return fract((a + b) * c);
};
const noise = (x: number, y: number) => {
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v);
};

// ---- how the bridge hangs ----------------------------------------------------------------------------------------

/** The same sums twice: here for the boots, below for the graphics card. Change both or neither. */
const HANG = /* glsl */ `
uniform vec4 uLoad;   // where they stand on it, how much it gives, how far it has dropped at the gap, how hard it shakes
uniform float uTime; uniform vec3 cameraPosition;
vec3 hang(vec3 p) {
  float u = (${NEAR.toFixed(1)} - p.z) / ${SPAN.toFixed(1)}; if (u <= 0. || u >= 1.) return p;
  float b = sin(3.14159265 * u), w = clamp(uLoad.x, .02, .98), k = (u - w) * ${SPAN.toFixed(1)}, g = (u - ${GAP}) / .05;
  float tent = (u < w ? u / w : (1. - u) / (1. - w)) * 4. * w * (1. - w);
  float y = -${(SAG * 4).toFixed(2)} * u * (1. - u) - uLoad.y * (.34 * tent + .13 * exp(-k * k / 1.7)) - uLoad.z * exp(-g * g);
  y += b * (.035 * sin(uTime * .9 + u * 11.) + uLoad.w * .30 * sin(u * 31. - uTime * 13.));
  float x = b * (.17 * sin(uTime * .62) + .06 * sin(uTime * 1.31 + u * 7.) + uLoad.w * .22 * sin(uTime * 9. + u * 9.));
  float roll = b * (.045 * sin(uTime * .8 + u * 9.) + uLoad.w * .22 * sin(uTime * 11. + u * 14.));
  return p + vec3(x, y + p.x * roll, 0.);
}`;
type Load = { at: number; give: number; drop: number; shake: number };
function hang(z: number, side: number, time: number, load: Load): [number, number] {
  const u = across(z);
  if (u <= 0 || u >= 1) return [0, 0];
  const b = Math.sin(Math.PI * u), w = Math.min(0.98, Math.max(0.02, load.at)), k = (u - w) * SPAN, g = (u - GAP) / 0.05, tent = (u < w ? u / w : (1 - u) / (1 - w)) * 4 * w * (1 - w);
  const y = -SAG * 4 * u * (1 - u) - load.give * (0.34 * tent + 0.13 * Math.exp((-k * k) / 1.7)) - load.drop * Math.exp(-g * g) + b * (0.035 * Math.sin(time * 0.9 + u * 11) + load.shake * 0.3 * Math.sin(u * 31 - time * 13));
  const roll = b * (0.045 * Math.sin(time * 0.8 + u * 9) + load.shake * 0.22 * Math.sin(time * 11 + u * 14));
  return [b * (0.17 * Math.sin(time * 0.62) + 0.06 * Math.sin(time * 1.31 + u * 7) + load.shake * 0.22 * Math.sin(time * 9 + u * 9)), y + side * roll];
}

/** Their way follows the bridge wherever the wind has pushed it. */
class Deck extends Trail {
  constructor(private aside: (z: number) => number) { super([[0, 6], [0, -8], [0, -46]]); }
  override at(s: number) {
    const p = super.at(s);
    return { ...p, x: p.x + (this.aside ? this.aside(p.z) : 0) };
  }
}

// ---- the canyon --------------------------------------------------------------------------------------------------

const BOTTOM = 84;
/** Frozen waterfalls: x, which wall (1 is the near one), half the width. */
const FALLS = [[-19, 1, 2.6], [-34, -1, 3.6], [17, -1, 1.7]] as const;
/** How far the wall stands out into the canyon at this depth: strata like steps, pillars, and blocks that have not fallen yet. */
function stands(x: number, y: number, side: number) {
  const at = (d: number) => {
    const q = d / 6.2 + noise(x * 0.045 + side * 31, 3) * 1.7 + noise(x * 0.21 + side * 9, 8) * 0.4, n = Math.floor(q), f = q - n;
    let s = 0;
    for (let k = 0; k <= n; k++) s += (0.1 + 1.25 * noise(x * 0.07 + k * 5.3, k * 3.1 + side * 11)) * (k < n ? 1 : smooth(0, 0.2, f));
    return s - 0.75 * smooth(0.5, 1, f);
  };
  const soft = smooth(0, 5, y), pillar = 1 - Math.abs(2 * noise(x * 0.13 + side * 3 + 40, y * 0.012 + 5) - 1);
  return Math.min(17, 0.045 * y + at(y) - at(0) + pillar * pillar * 2.8 * soft + (noise(x * 0.42 + 9, y * 0.3 + side * 17) - 0.5) * 1.7 * soft + (noise(x * 1.15, y * 0.95 + side * 5) - 0.5) * 0.7 * smooth(0, 1.5, y));
}
const middle = (x: number) => -25 + (noise(x * 0.013 + 20, 1.5) - 0.5) * 60 * smooth(45, 190, -x);
/** How far the edge has moved into the canyon. Not at all where the bridge is tied. */
const edge = (x: number, side: number) =>
  (noise(x * 0.034 + side * 50 + 7, side * 2 + 4) - 0.42) * 30 * smooth(10, 60, -x) + (noise(x * 0.06 + side * 13, 9) - 0.5) * 7 * smooth(8, 40, x) + (noise(x * 0.33 + side * 7, 2) - 0.5) * 2.4 * smooth(2, 7, Math.abs(x)) + 34 * smooth(185, 246, -x);
/** The land on top, `out` metres back from the edge. */
const top = (x: number, z: number, out: number) => {
  const free = smooth(3, 9, Math.abs(x)), hump = noise(x * 0.11 + 5, z * 0.11 + 3) * noise(x * 0.31, z * 0.31 + 8);
  return free * (hump * 3.2 * smooth(0.5, 5, out) + (noise(x * 0.05, z * 0.05) - 0.5) * 1.6 * smooth(3, 14, out)) - 5 * smooth(45, 130, out);
};

function canyon(low: boolean) {
  const xs: number[] = [], back = [330, 200, 130, 95, 70, 50, 36, 26, 19, 14, 10, 7, 5, 3.4, 2.2, 1.3, 0.7, 0.3], rows = low ? 46 : 70;
  for (let x = -250; x < 80;) { xs.push(x); x += lerp(0.85, 5.5, smooth(4, 150, Math.max(-22 - x, x - 62, 0))) * (low ? 1.5 : 1); }
  const pos: number[] = [], kind: number[] = [], index: number[] = [], wide = xs.length, high = back.length + rows + 2;
  for (const side of [1, -1]) {
    const first = pos.length / 3, depth: number[][] = [];
    for (let j = 0; j < high; j++) {
      const row: number[] = [];
      for (const x of xs) {
        const m = middle(x), rim = m + side * (20 - edge(x, side));
        let y = 0, z = 0, into = 0, ice = 0;
        if (j < back.length) { z = rim + side * back[j]; y = top(x, z, back[j]); }
        else if (j < back.length + rows) {
          const d = BOTTOM * Math.pow((j - back.length) / (rows - 1), 1.45);
          into = stands(x, d, side);
          for (const [fx, on, w] of FALLS) if (on === side) { const k = Math.exp(-(((x - fx + (noise(d * 0.09, fx) - 0.5) * 2.4) / w) ** 4)) * smooth(0.2, 1.5, d); ice = Math.max(ice, k); into += k * (0.7 + 0.9 * noise(x * 1.7, d * 0.05)); }
          y = -d; z = rim - side * into;
        } else { y = -BOTTOM - 0.5; z = m + side * (j - back.length - rows ? 0 : 3); }
        row.push(into);
        pos.push(x, y, z);
        kind.push(1, ice, side);
      }
      depth.push(row);
    }
    for (let j = 0; j < high; j++) for (let i = 0; i < wide; i++) {
      const k = first + j * wide + i;
      // what stands out sees the sky, what lies back does not
      if (j >= back.length && j < back.length + rows) {
        let sum = 0, n = 0;
        for (const [a, b] of [[-3, 0], [3, 0], [0, -3], [0, 3], [-5, -2], [5, 2], [0, -6]]) { const r = depth[Math.max(back.length, Math.min(back.length + rows - 1, j + b))]; sum += r[Math.max(0, Math.min(wide - 1, i + a))]; n++; }
        kind[k * 3] = clamp01(0.62 + 0.42 * (depth[j][i] - sum / n));
      }
      if (i < wide - 1 && j < high - 1) { const a = k, b = k + 1, c = k + wide, d = c + 1; if (side > 0) index.push(a, b, c, b, d, c); else index.push(a, c, b, b, c, d); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aKind", new THREE.Float32BufferAttribute(kind, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Mist fills the canyon from below, and the moon is in it. */
const MIST = /* glsl */ `
uniform vec3 uAmbient;
vec3 mist(vec3 c, vec3 P, vec3 cam) {
  vec3 v = P - cam; float d = length(v); vec3 dir = v / d;
  float toMoon = sat(dot(normalize(dir.xz + 1e-4), normalize(uMoonDir.xz))), low = smoothstep(6., -34., P.y);
  vec3 blue = uHorizon * .50 + uMoonCol * vec3(.028, .055, .108) * (.8 + 1.1 * toMoon * toMoon);
  // the further down the canyon, the more air there is in between
  c = mix(c, blue * 1.1, (1. - exp(-max(d - 45., 0.) * .0085)) * smoothstep(9., -6., P.y) * .9);
  c = mix(c, blue * .80, low * .30 + .70 * smoothstep(-6., -40., P.y));
  // and below that lies a sea of cloud, a real one: a few steps through it, from where the ray goes in to where it ends
  if (P.y < -14. && dir.y < -.002) {
    float s0 = max((cam.y + 14.) / -dir.y, 0.), s1 = min(d, s0 + min(56. / -dir.y, 210.)), ds = (s1 - s0) / float(STEPS), through = 1., at = s0 + ds * (.2 + .6 * ign(gl_FragCoord.xy)); vec3 got = vec3(0.);
    for (int i = 0; i < STEPS; i++) {
      vec3 q = cam + dir * at; float k = (-14. - q.y) / 56.; vec2 w = q.xz * .058 + vec2(uTime * .020, -uTime * .012);
      float n = noise(w + q.y * .021) * .64 + noise(R2 * w * 2.7 - uTime * .015) * .36, thick = smoothstep(.0, 1.0, k * 1.9 + n * 2.9 - 1.95) * smoothstep(.02, .30, k);
      float a = 1. - exp(-thick * .17 * ds);
      got += through * a * mix(blue * .80, blue * 1.1 + uMoonCol * vec3(.085, .13, .205), smoothstep(.70, .18, k) * smoothstep(.22, .72, n));
      through *= 1. - a; at += ds;
    }
    c = c * through + got;
  }
  return c;
}`;
const ROCK_VERT = /* glsl */ `
in vec3 position, normal, aKind;
uniform mat4 viewMatrix, projectionMatrix;
out vec3 vP, vN, vKind;
void main() { vP = position; vN = normal; vKind = aKind; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`;
const ROCK_FRAG = /* glsl */ `
${COMMON}
${SKY}
${FOG}
${MIST}
in vec3 vP, vN, vKind;
layout(location = 0) out vec4 o;
uniform vec3 cameraPosition, uLanternCol;
uniform vec4 uLantern; uniform float uGate;
vec3 bump(vec3 n, float h) { vec3 x = dFdx(vP), y = dFdy(vP), a = cross(y, n), b = cross(n, x); float det = dot(x, a); return normalize(abs(det) * n - sign(det) * (dFdx(h) * a + dFdy(h) * b)); }
void main() {
  vec3 V = cameraPosition - vP; float dist = length(V); V /= dist; vec3 face = normalize(vN), N = face;
  float px = length(fwidth(vP)), fine = smoothstep(.30, .03, px), mid = smoothstep(1.4, .25, px);
  vec2 q = vec2(vP.x + vP.z * 1.15 * vKind.z, vP.y);
  float warp = noise(q * .10) * 2.6 + noise(q * .37) * .7, big = noise(q * vec2(.31, .20) + 7.), small = noise(R2 * q * vec2(2.1, 2.7) + 3.), grit = noise(R2 * q * 9.7);
  float layer = noise(vec2(vP.y * .80 + warp, 3.)), thin = noise(vec2(vP.y * 3.9 + warp * 1.5, 9.));
  float crack = smoothstep(.10, .62, noise(R2 * q * vec2(1.1, .8) + 30.)) * smoothstep(.16, .0, abs(thin - .42)) * mid;
  vec3 rock = mix(vec3(.075, .046, .044), vec3(.270, .158, .112), layer * .75 + big * .25) * (.55 + .8 * mix(.5, thin, mid)) * (.75 + .5 * small) * (1. - .55 * crack);
  float ice = vKind.y, h = (big * .30 + layer * .22 + thin * .10 * mid + small * .06 * mid + grit * .016 * fine + noise(R2 * R2 * q * 5.3) * .035 * mid - crack * .05);
  // columns of ice where water used to fall
  float col = noise(vec2(q.x * 3.3 + noise(q * .4) * .8, q.y * .16)), col2 = noise(vec2(q.x * 8.7, q.y * .5 + 3.));
  h = mix(h, col * .42 + col2 * .10 * fine, ice);
  N = bump(face, h);
  float bed = smoothstep(.50, .68, face.y + (small - .5) * .42 * mid + (noise(R2 * q * 6.3 + 9.) - .5) * .34 * mid + (big - .5) * .30 + (thin - .5) * .16);
  // a dusting on every little ledge the wind can reach
  bed = max(bed, .55 * smoothstep(.78, .95, thin + face.y * .55 + (small - .5) * .5) * smoothstep(.05, .32, face.y) * mid);
  vec3 albedo = mix(rock, mix(vec3(.26, .36, .46), vec3(.62, .74, .84), col), ice);
  albedo = mix(albedo, vec3(.80, .84, .93), bed); N = normalize(mix(N, bump(face, noise(vP.xz * 1.3) * .10 + noise(vP.xz * 4.7) * .035 * fine + noise(vP.xz * 8.3) * .07 * smoothstep(.75, .25, abs(vP.x + sin(vP.z) * .1)) * fine), bed));
  // the far wall stands between the moon and the lower half of this one
  float run = max(vP.z + 45., 0.) / max(-uMoonDir.z, .05), over = vP.y + run * uMoonDir.y, hit = vP.x + uMoonDir.x * run;
  float open = vP.y > -.2 && vP.z < -44. ? 1. : smoothstep(-1.2, 1.8, over - (noise(vec2(hit * .16, 2.)) - .4) * 5. - (noise(vec2(hit * .6, 7.)) - .5) * 1.6);
  float ndl = dot(N, uMoonDir), ao = vKind.x * mix(1., .55, smoothstep(0., -50., vP.y));
  vec3 up = mix(uHorizon * .62, uAmbient * 1.25, sat(N.y * .5 + .5));
  vec3 c = albedo * (uMoonCol * sat((ndl + .06) / 1.06) * open * mix(.45, 1., vKind.x) * 1.15 + up * ao * 1.35);
  // in the shade the brighter half of the sky still models the rock
  c += albedo * (uAmbient * 1.5 + uHorizon * .5) * pow(sat(dot(N, vec3(-.72, .42, .55 * -vKind.z))), 1.5) * ao * (1. - .6 * open);
  // the lit wall lights the dark one a little, and so does the mist
  c += albedo * (uMoonCol * vec3(.70, .85, 1.1) * .055 * sat(N.z * .7 + .4) * step(vP.z, -25.) + uMoonCol * vec3(.5, .7, 1.) * .075 * sat(.35 - N.y * .65) * smoothstep(8., -40., vP.y)) * ao;
  float rim = pow(1. - sat(dot(N, V)), 4.), behind = pow(sat(dot(-V, uMoonDir) * .5 + .5), 4.);
  c += uMoonCol * rim * behind * (.05 + .35 * max(bed, ice)) * mix(.25, 1., open);
  c += uMoonCol * pow(sat(dot(N, normalize(V + uMoonDir))), 60.) * ice * .9 * open;
  if (uLantern.w > 0.) { vec3 l = uLantern.xyz - vP; float d2 = dot(l, l); c += albedo * uLanternCol * sat((dot(N, l / sqrt(d2)) + .2) / 1.2) / (1. + 3.2 * d2 / (uLantern.w * uLantern.w)) * .13; }
  // lamplight falls out of the gate they came through
  vec3 g = vec3(0., 2.6, 1.2) - vP; float g2 = dot(g, g); c += albedo * vec3(1.7, .72, .22) * .32 * uGate * smoothstep(1.5, -.5, vP.z) * sat(dot(N, g / sqrt(g2)) + .1) / (1. + g2 * .055) * smoothstep(5.5, 1.5, abs(vP.x) - vP.z * -.55);
  // a thread of river
  if (vP.y < -${BOTTOM}. + .2) { float s = noise(vP.xz * vec2(.35, 1.6) + vec2(uTime * .5, 0.)); c = vec3(.004, .007, .014) + uMoonCol * vec3(.6, .8, 1.) * smoothstep(.45, .9, s) * .9 * smoothstep(150., 50., dist); }
  c = mist(c, vP, cameraPosition);
  o = vec4(airlight(c, vP, cameraPosition), dist);
}`;

/** At the end of the canyon stand more mountains: the same range, seen from the other side. */
const BACK_VERT = /* glsl */ `
in vec3 position; in vec2 uv;
uniform mat4 viewMatrix, projectionMatrix; uniform sampler2D uRidge;
out vec3 vP; out vec2 vUv;
void main() {
  vUv = uv; float h = textureLod(uRidge, vec2(1. - uv.x, uv.y), 0.).r;
  vP = vec3(-262. - uv.y * 210., -11. + h * 40., -25. + (.5 - uv.x) * 560.);
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
}`;
const BACK_FRAG = /* glsl */ `
${COMMON}
${SKY}
${FOG}
in vec3 vP; in vec2 vUv;
layout(location = 0) out vec4 o;
uniform vec3 cameraPosition, uAmbient; uniform sampler2D uRidge;
float H(vec2 u) { return texture(uRidge, vec2(1. - u.x, u.y)).r; }
void main() {
  vec2 e = vec2(1.5 / 1024., 1.5 / 384.); float h = H(vUv);
  float ga = (H(vUv + vec2(e.x, 0.)) - H(vUv - vec2(e.x, 0.))) * 40. / (2. * e.x * 560.), gb = (H(vUv + vec2(0., e.y)) - H(vUv - vec2(0., e.y))) * 40. / (2. * e.y * 190.);
  vec3 N = normalize(vec3(gb, 1., ga)); float rough = fbm(vP.xz * .9) - .5;
  float snow = smoothstep(.08, .34, h + rough * .06) * mix(.22, 1., smoothstep(.34, .62, N.y + rough * .2));
  vec3 albedo = mix(vec3(.050, .046, .066), vec3(.80, .84, .94), snow);
  // seen against the moon they would be black. A little of it is turned round the corner
  vec3 L = normalize(vec3(.30, .46, -.84));
  vec3 c = albedo * (uMoonCol * pow(sat(dot(N, L)), 1.6) * .50 + mix(uHorizon, uAmbient, N.y) * .8);
  o = vec4(airlight(c, vP, cameraPosition), distance(vP, cameraPosition));
}`;

// ---- the sky -----------------------------------------------------------------------------------------------------

/** Added to the picture without touching the distances that are kept in alpha. */
const ADD = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } as const;
/** The milky way, painted once: along it from left to right, across it from bottom to top. */
const MILK = /* glsl */ `
float many(vec2 p) { float a = .5, s = 0.; for (int i = 0; i < 6; i++) { s += a * noise(p); p = mat2(.8, -.6, .6, .8) * p * 2.03; a *= .5; } return s; }
vec4 bake(vec2 w) {
  vec2 p = w / ${(44).toFixed(1)} + .5; float x = p.x * 15., y = (p.y - .5) * 2.;
  float bend = (many(vec2(x * .5, 2.)) - .5) * .5, v = y - bend, cloud = many(vec2(x * 1.1, y * 2.6) + 4.), fil = many(vec2(x * 2.3 + cloud * 2., y * 5.) + 20.);
  float body = exp(-v * v * 7.) * (.35 + 1.1 * cloud), core = exp(-v * v * 34.) * smoothstep(.30, .75, many(vec2(x * .7, y * 3.) + 40.));
  float lane = smoothstep(.17, .0, abs(v + .05 - (fil - .5) * .55)) * smoothstep(.36, .62, many(vec2(x * .9, y) + 60.));
  float k = (body * .55 + core * .9) * (1. - .86 * lane) * smoothstep(1., .55, abs(y));
  return vec4(k, core * (1. - lane), fil, 1.);
}`;
const BAND_VERT = /* glsl */ `
in vec2 position;
uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition; uniform mat3 uBand;
out vec2 vQ; out float vUp;
void main() {
  float a = position.x * 3.14159265, e = (position.y - .5) * .95; vec3 d = uBand * vec3(cos(a) * cos(e), sin(e), sin(a) * cos(e));
  vQ = position; vUp = d.y; gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + d * 800., 1.); gl_Position.z = gl_Position.w * .99998;
}`;
const BAND_FRAG = /* glsl */ `
precision highp float; precision highp sampler2D;
in vec2 vQ; in float vUp; layout(location = 0) out vec4 o; uniform sampler2D uMilk; uniform float uGlow;
void main() {
  vec4 m = texture(uMilk, vQ); float ends = smoothstep(0., .1, vQ.x) * smoothstep(1., .9, vQ.x) * smoothstep(.0, .22, vUp);
  o = vec4((mix(vec3(.30, .34, .62), vec3(.62, .46, .55), m.y) * m.x * .16 + vec3(.10, .035, .07) * m.y * .20) * ends * min(uGlow * 50., 1.), 0.);
}`;

/** Every star that has a place of its own: those of the milky way, and those that will spell something. */
const STARS_VERT = /* glsl */ `
${COMMON}
in vec4 position;   // where in its phrase, in capital heights; which phrase, or -1 for the milky way; size in pixels of a picture 900 high, below 0 in capital heights
in vec4 aWay;       // light, and three random numbers
uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition; uniform mat3 uBand;
uniform vec3 uAt[4], uRight[4], uTint[4]; uniform vec4 uSay[4];   // height of the capitals, how far they have gathered, how bright, how far off they come from
uniform vec2 uRes; uniform float uTime, uGlow;
out vec3 vCol; flat out float vEnd; out float vFar;
void main() {
  float size = position.w, light = aWay.x, px = uRes.y / 900., r; vec3 P, tint = mix(vec3(.60, .74, 1.), vec3(1., .95, .88), aWay.w);
  if (position.z < -.5) {
    float a = position.x * PI, e = position.y; vec3 d = uBand * vec3(cos(a) * cos(e), sin(e), sin(a) * cos(e));
    P = cameraPosition + d * 700.; r = size * px; light *= smoothstep(.0, .2, d.y);
  } else {
    int i = int(position.z + .5); vec4 s = uSay[i]; float lag = size < 0. ? .45 : .42 * aWay.y, near = smoothstep(0., 1., sat((s.y - lag) / .52));
    if (s.z <= .001 || s.y <= .001) { gl_Position = vec4(2., 2., 2., 1.); return; }
    vec3 rest = uAt[i] + (uRight[i] * position.x + vec3(0., 1., 0.) * position.y) * s.x;
    // they come from all over the sky, in long curves, the last bit slowly
    float turn = (1. - near) * (1. - near), a = aWay.z * 6.2832 + turn * 1.6; vec3 from = (uRight[i] * cos(a) * 1.5 + vec3(0., 1., 0.) * (sin(a) * .7 + .25)) * s.w * (.35 + aWay.w);
    P = rest + from * turn; P.y = max(P.y, uAt[i].y - s.x * .3);
    r = size < 0. ? -size * s.x * projectionMatrix[1][1] * uRes.y * .5 / distance(P, cameraPosition) : size * px;
    light *= s.z * (size < 0. ? pow(near, 4.) : mix(.0, 1., smoothstep(0., .22, near)) * mix(.55, 1., near));
    tint = mix(tint, uTint[i], smoothstep(.35, 1., near) * (size > 1.6 ? .7 : 1.));
  }
  gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.); vFar = distance(P, cameraPosition);
  if (position.z < -.5) gl_Position.z = gl_Position.w * .99997;
  if (size > 0.) { float fine_ = max(r, .82); light *= r * r / (fine_ * fine_) * (.86 + .14 * sin(uTime * (1.2 + 2.6 * aWay.y) + aWay.z * 60.)); r = fine_; }
  vEnd = size < 0. ? 2.6 : size > 1.6 ? 9. : 3.2; gl_PointSize = 2. * r * vEnd; vCol = tint * light * min(uGlow * 50., 1.);
  if (light < .0006) gl_Position = vec4(2., 2., 2., 1.);
}`;
const STARS_FRAG = /* glsl */ `
precision highp float;
in vec3 vCol; flat in float vEnd; in float vFar; layout(location = 0) out vec4 o;
void main() {
  vec2 q = (gl_PointCoord * 2. - 1.) * vEnd; float r = dot(q, q), e = 1. - r / (vEnd * vEnd); if (e < 0.) discard;
  float light = exp(-.5 * r) * min(e * 4., 1.); if (vEnd > 8.) light += .05 * e * e / (1. + r * .10);
  o = vec4(vCol * light, 0.);
}`;

type Star = { x: number; y: number; light: number; size: number };
/** Stars for one phrase. `d` is the distance to the edge of its letters in capital heights, above 0 inside. */
function scatter(d: (x: number, y: number) => number, length: number, edges: number, inside: number, dust: number, random: () => number) {
  const stars: Star[] = [], cell = edges, grid = new Map<number, Star[]>(), key = (x: number, y: number) => Math.floor(y / cell + 90) * 4096 + Math.floor(x / cell + 90);
  const crowded = (x: number, y: number, room: number) => { for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const s of grid.get(key(x + i * cell, y + j * cell)) ?? []) if ((s.x - x) ** 2 + (s.y - y) ** 2 < room * room) return true; return false; };
  const put = (x: number, y: number, size: number, light: number) => { const s = { x, y, size, light }, k = key(x, y), list = grid.get(k); if (list) list.push(s); else grid.set(k, [s]); stars.push(s); };
  const area = (length + 0.4) * 1.5;
  // along every edge first, so that the letters are sharp
  for (let i = 0, n = (area * 26) / edges; i < n; i++) {
    let x = random() * (length + 0.2) - 0.1, y = random() * 1.5 - 0.3;
    if (Math.abs(d(x, y)) > 0.12) continue;
    for (let k = 0; k < 2; k++) { const e = 0.012, gx = (d(x + e, y) - d(x - e, y)) / (2 * e), gy = (d(x, y + e) - d(x, y - e)) / (2 * e), off = (d(x, y) - 0.022) / (gx * gx + gy * gy || 1); x -= gx * off; y -= gy * off; }
    if (Math.abs(d(x, y) - 0.022) > 0.012 || crowded(x, y, edges)) continue;
    const bright = random() ** 7;
    put(x, y, 0.8 + 1.5 * bright, 0.62 + 2.2 * bright);
  }
  for (let i = 0, n = (area * 9) / inside ** 2; i < n; i++) {
    const x = random() * (length + 0.2) - 0.1, y = random() * 1.5 - 0.3;
    if (d(x, y) < 0.035 || crowded(x, y, inside)) continue;
    put(x, y, 0.7 + 0.5 * random(), 0.25 + 0.5 * random());
  }
  // fine dust and the air itself hold a letter together
  for (let i = 0; i < dust; i++) {
    const x = random() * (length + 0.2) - 0.1, y = random() * 1.5 - 0.3, k = Math.min(d(x, y), 0.1);
    if (k > 0.004) stars.push({ x, y, size: 0.7, light: 0.12 * (random() + 0.06) ** -0.6 });
    if (k > 0.03 && random() < 0.16) stars.push({ x, y, size: -0.8 * k, light: 0.085 });
  }
  return stars;
}

const SAID = ["Credit Risk", "Explorer", "72", "look again"] as const satisfies readonly (keyof (typeof WRITING)["credit"])[];
/** How dense each of them is: distance between stars on the edge, distance inside, tries for dust. */
const DENSE = [[0.05, 0.07, 9000], [0.05, 0.07, 7600], [0.036, 0.055, 9000], [0.06, 0.08, 7000]] as const;

function constellation(sheet: THREE.Texture, renderer: THREE.WebGLRenderer, low: boolean) {
  const { width, height } = sheet.image as { width: number; height: number }, copy = target(width, height, { type: THREE.UnsignedByteType }), pixels = new Uint8Array(width * height * 4);
  const pass = new Pass("precision highp float; precision highp sampler2D; out vec4 o; uniform sampler2D uSheet; void main() { o = vec4(texelFetch(uSheet, ivec2(gl_FragCoord.xy), 0).rgb, 1.); }", { uSheet: { value: sheet } });
  pass.render(renderer, copy);
  renderer.readRenderTargetPixels(copy, 0, 0, width, height, pixels);
  pass.dispose();
  copy.dispose();
  let seed = 72;
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296, place: number[] = [], way: number[] = [];
  SAID.forEach((text, which) => {
    const { box, line, length } = phrase("credit", text), left = box.x * width, high0 = box.y * height, wide = (box.z - box.x) * width, high = (box.w - box.y) * height;
    const d = (x: number, y: number) => {
      const u = ((x + 0.41667) / line.z) * wide - 0.5, v = (line.y - y * (line.y - line.x)) * high - 0.5;
      if (u < 0 || v < 0 || u > wide - 2 || v > high - 2) return -0.41;
      const i = Math.floor(left + u), j = Math.floor(high0 + v), f = left + u - i, g = high0 + v - j, at = (a: number, b: number) => pixels[((j + b) * width + i + a) * 4];
      return (lerp(lerp(at(0, 0), at(1, 0), f), lerp(at(0, 1), at(1, 1), f), g) / 255 - 0.5) * 0.8333;
    };
    const [e, i, dust] = DENSE[which];
    for (const s of scatter(d, length, e, i, dust, random)) { place.push(s.x, s.y, which, s.size); way.push(s.light, random(), random(), random()); }
  });
  for (let i = 0, n = low ? 2600 : 7000; i < n; i++) {
    const v = (random() + random() + random() - 1.5) * 0.42, x = random(), clump = noise(x * 40, v * 14 + 9);
    if (clump < random() * 0.8) continue;
    const bright = random() ** 14;
    place.push(x, v, -1, 0.5 + 1.2 * bright); way.push(0.10 + 0.34 * random() ** 3 + 1.6 * bright, random(), random(), random());
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(place, 4));
  g.setAttribute("aWay", new THREE.Float32BufferAttribute(way, 4));
  return g;
}

/** The scale: a hundred stars from rim to rim. Those that are lit go from pale and cool over amber to red. */
const ARCH_VERT = /* glsl */ `
in vec2 position;
uniform mat4 viewMatrix, projectionMatrix; uniform vec3 uC, uX; uniform float uR;
out vec2 vQ; out vec3 vP;
void main() { vQ = vec2(position.x * 1.14, mix(-.08, 1.14, position.y)); vP = uC + (uX * vQ.x + vec3(0., 1., 0.) * vQ.y) * uR; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }`;
const SCALE = /* glsl */ `
vec3 scale(float f) {
  vec3 a = vec3(.62, .86, 1.45), b = vec3(1.05, .92, .78), c = vec3(1.55, .72, .16), d = vec3(1.75, .20, .07);
  return f < .34 ? mix(a, b, smoothstep(.05, .34, f)) : f < .56 ? mix(b, c, smoothstep(.34, .56, f)) : mix(c, d, smoothstep(.58, .70, f));
}`;
const ARCH_FRAG = /* glsl */ `
${COMMON}
uniform sampler2D uWorld; uniform vec2 uRes;
in vec2 vQ; in vec3 vP; layout(location = 0) out vec4 o;
uniform vec3 cameraPosition; uniform float uFill, uOn, uTime, uBig, uFaint;
${SCALE}
void main() {
  float r = length(vQ), px = fwidth(vQ.x) + fwidth(vQ.y) * .0; if (abs(r - 1.) > .13 || uOn <= .001) discard;
  if (textureLod(uWorld, gl_FragCoord.xy / uRes, 0.).a < distance(vP, cameraPosition) - 1.) discard;
  float f = 1. - atan(vQ.y, vQ.x) / PI; if (f < -.01) f += 2.;
  float g = clamp(floor(f * 100.), 0., 99.); vec3 c = vec3(0.); px = max(px, 1e-4);
  for (int k = -1; k <= 1; k++) {
    float i = g + float(k); if (i < 0. || i > 99.) continue;
    float a = PI * (1. - (i + .5) / 100.), n = i + 1., ten = step(mod(n + .5, 10.), 1.); vec2 at = vec2(cos(a), sin(a)); at *= 1. + ten * .018;
    vec2 q = vQ - at; q = vec2(dot(q, vec2(-at.y, at.x)), dot(q, at));
    float on = smoothstep(i, i + 1., uFill), flash = on * exp(-max(uFill - n, 0.) * .55), size = max(mix(.0058, .0105, ten) * uBig * (1. + .55 * flash), px * mix(.72, 1.05, ten));
    float d = length(q) / size, twinkle = .92 + .08 * sin(uTime * (1.3 + h11(n) * 2.) + n * 7.);
    float star = exp(-d * d * 1.15) + .16 / (1. + d * d * .55) * smoothstep(9., 2., d);
    // four fine rays, as a real lens draws them
    vec2 s = abs(q) / size; star += ten * .55 * on * (exp(-s.x * 2.6) * exp(-s.y * .52) + exp(-s.y * 2.6) * exp(-s.x * .52));
    vec3 hue = scale(n / 100.);
    c += mix(mix(vec3(.16, .19, .34), hue * .26, .45) * exp(-d * d * 1.6) * uFaint * mix(.8, 1.5, ten), hue * star * twinkle * (1.25 + 1.8 * flash + .5 * ten), on);
  }
  // a hair of light holds them together, as far as they are lit
  float hair = exp(-pow((r - .966) / max(.0016, px * .7), 2.)), lit = smoothstep(uFill + .4, uFill - .4, f * 100.);
  c += hair * mix(vec3(.030, .036, .070) * uFaint, scale(f) * .30, lit) * smoothstep(-.004, .004, vQ.y + .05);
  c += scale(f) * lit * exp(-pow((r - 1.) / .035, 2.)) * .06;
  o = vec4(c * uOn, 0.);
}`;

// ---- things that are built ---------------------------------------------------------------------------------------

const ROPE: V3 = [0.23, 0.165, 0.1], DARK: V3 = [0.085, 0.052, 0.034], IRON: V3 = [0.045, 0.045, 0.055];
/** Every plank there still is: how far across, 0 to 1, and how it lies. */
function planks() {
  const list: { u: number; turn: number; tilt: number; long: number; tone: number; wide: number }[] = [];
  for (let i = 0; i < 131; i++) {
    const u = (i + 0.5) / 131, r = hash(i, 5), late = u - GAP;
    // one is about to break, the next two are gone already, and beyond that more are missing than not
    if (late > -0.0045 && late < 0.024) continue;
    if (late > 0 && r < 0.34 + 0.75 * late) continue;
    list.push({ u, turn: (hash(i, 1) - 0.5) * (late > 0 ? 0.34 : 0.075), tilt: late > 0 && hash(i, 8) > 0.72 ? (hash(i, 9) - 0.5) * 1.5 : (hash(i, 2) - 0.5) * 0.05, long: 1.3 + 0.16 * hash(i, 3), tone: 0.62 + 0.7 * hash(i, 4), wide: 0.2 + 0.055 * hash(i, 6) });
  }
  return list;
}

function bridge(low: boolean) {
  const m = new Model(), wood = (k: number): V3 => [0.2 * k, 0.118 * k, 0.07 * k], N = low ? 64 : 110;
  for (const p of planks()) m.box([p.long, 0.046, p.wide], { at: [(hash(p.u * 999) - 0.5) * 0.06, 0, deep(p.u)], turn: [0, p.turn, p.tilt], mat: "wood", grain: "x", color: wood(p.tone), size: 0.13, bevel: 0.009, cap: 0.12 + 0.42 * hash(p.u * 777) });
  const along = (x: number, y: (u: number) => number) => Array.from({ length: N + 1 }, (_, i): V3 => [x, y(i / N), deep(i / N)]);
  for (const s of [-1, 1]) {
    // two ropes under the deck, two to hold on to; behind the posts they go down to the rock
    m.tube(along(s * 0.5, () => -0.055), 0.034, { mat: "cloth", color: ROPE, size: 0.05, sides: low ? 5 : 7 });
    m.tube(along(s * WIDE, rail), 0.031, { mat: "cloth", color: ROPE, size: 0.05, sides: low ? 5 : 7, cap: 0.5 });
    for (const [z, d] of [[NEAR, 1], [NEAR - SPAN, -1]] as const) m.tube([[s * WIDE, rail(0), z], [s * 0.85, rail(0) * 0.93, z + d * 0.55], [s * 1.5, 0.02, z + d * 3.4]], 0.033, { mat: "cloth", color: ROPE, size: 0.05 });
    const n = low ? 44 : 66;
    for (let i = 1; i < n; i++) {
      const u = i / n, z = deep(u), k = 0.12 * (hash(i, s + 3) - 0.5);
      // a few hangers are torn beyond the gap
      if (u > GAP && hash(i, s + 11) > 0.7) { m.tube([[s * WIDE, rail(u), z], [s * (WIDE + 0.02), rail(u) - 0.3, z + k], [s * (WIDE - 0.03), rail(u) - 0.52, z + k * 1.5]], 0.011, { mat: "cloth", color: ROPE, size: 0.03, sides: 5 }); continue; }
      m.tube([[s * WIDE, rail(u), z], [s * 0.56, rail(u) * 0.4, z + k * 0.5], [s * 0.5, -0.05, z + k]], 0.0125, { mat: "cloth", color: ROPE, size: 0.03, sides: 5 });
      m.rod(0.05, 0.1, { at: [s * WIDE, rail(u), z - 0.05], turn: [Math.PI / 2, 0, 0], mat: "cloth", color: [0.17, 0.12, 0.075], size: 0.03, sides: 6 });
      m.rod(0.052, 0.09, { at: [s * 0.5, -0.055, z + k - 0.045], turn: [Math.PI / 2, 0, 0], mat: "cloth", color: [0.17, 0.12, 0.075], size: 0.03, sides: 6 });
    }
    // stout posts on both rims
    for (const [z, tall, d] of [[NEAR + 0.25, 2.15, 1], [NEAR - SPAN - 0.25, 2.5, -1]] as const) {
      m.rod(0.17, tall + 0.7, { at: [s * 0.82, -0.7, z], top: 0.135, turn: [0.05 * d, 0, -s * 0.05], mat: "wood", grain: "y", color: DARK, size: 0.09, sides: 12, cap: 1 });
      for (const y of [rail(0) - 0.07, rail(0), rail(0) + 0.07, 0.12, 0.2]) m.tube(Array.from({ length: 13 }, (_, k): V3 => [s * 0.8 + Math.cos(k / 12 * 6.2832) * 0.175, y + (k / 12) * 0.05, z + Math.sin(k / 12 * 6.2832) * 0.175]), 0.027, { mat: "cloth", color: ROPE, size: 0.04, sides: 6 });
      m.rod(0.09, 0.9, { at: [s * 1.5, -0.45, z + d * 3.1], turn: [0.5 * d, 0, 0], mat: "wood", grain: "y", color: DARK, cap: 1 });
    }
  }
  // the pole for the flag, tied to the ropes on the far side, and what holds it up
  const z = deep(MAST);
  m.rod(0.042, 5.1, { at: [-0.72, -0.3, z], top: 0.026, mat: "wood", color: [0.14, 0.09, 0.055], size: 0.05, sides: 9 });
  m.box([1.55, 0.06, 0.06], { at: [0, -0.12, z], mat: "wood", color: DARK });
  m.tube([[-0.72, 3.0, z], [-WIDE, rail(MAST), z + 1.7]], 0.009, { mat: "cloth", color: ROPE, size: 0.02, sides: 5 });
  m.tube([[-0.72, 3.0, z], [-WIDE, rail(MAST), z - 1.5]], 0.009, { mat: "cloth", color: ROPE, size: 0.02, sides: 5 });
  for (const y of [0, 0.9, 1.0]) m.rod(0.062, 0.07, { at: [-0.72, y, z], mat: "cloth", color: ROPE, size: 0.03, sides: 8 });
  return m.build(low ? 260 : 420);
}

/** One lamp. It hangs from the origin. */
function lamp() {
  const m = new Model();
  m.tube([[0, 0.02, 0], [0.012, -0.05, 0], [0, -0.12, 0]], 0.006, { mat: "iron", color: IRON, sides: 5 });
  m.lathe([[0.1, -0.215], [0.085, -0.185], [0.03, -0.14], [0.012, -0.12]], { mat: "iron", color: IRON, sides: 10, cap: 0.7 });
  m.lathe([[0.06, -0.43], [0.074, -0.36], [0.074, -0.28], [0.055, -0.21]], { mat: "glass", glow: 1, sides: 10 });
  m.lathe([[0.05, -0.475], [0.085, -0.465], [0.085, -0.435], [0.05, -0.425]], { mat: "iron", color: IRON, sides: 10 });
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.4; m.rod(0.005, 0.23, { at: [Math.cos(a) * 0.083, -0.44, Math.sin(a) * 0.083], mat: "iron", color: IRON, sides: 4 }); }
  return m.build(26);
}

/** Half of the plank that breaks, and one splinter. */
const half = () => new Model().slab([[0, -0.115], [0.58, -0.115], [0.66, -0.06], [0.6, -0.03], [0.74, 0.0], [0.61, 0.035], [0.7, 0.08], [0.57, 0.115], [0, 0.115]], 0.046, { at: [-0.32, 0, 0], turn: [Math.PI / 2, 0, 0], mat: "wood", grain: "x", color: [0.3, 0.18, 0.105], size: 0.13, cap: 0.3 }).build(24);
const splinter = () => new Model().slab([[-0.09, 0], [0.02, -0.012], [0.1, 0.002], [0.0, 0.014]], 0.012, { mat: "wood", color: [0.62, 0.42, 0.26], size: 0.02 }).build(12);

/** The storehouse they have come out of. Only its gable and one long side are ever seen, and only from far off. */
function house() {
  const m = new Model(), boards: V3 = [0.095, 0.058, 0.04], tall = 7.4;
  for (const x of [-3.45, 3.45]) m.box([1.9, tall, 0.3], { at: [x, tall / 2, 0.5], mat: "wood", grain: "y", color: boards, size: 0.3 });
  m.slab([[-4.4, 0], [4.4, 0], [4.4, 1.8], [0, 4.4], [-4.4, 1.8]], 0.3, { at: [0, 5.6, 0.5], mat: "wood", grain: "y", color: boards, size: 0.3 });
  for (const s of [-1, 1]) {
    m.box([0.3, tall, 46], { at: [s * 4.25, tall / 2, 23.6], mat: "wood", grain: "y", color: boards, size: 0.34 });
    m.box([5.9, 0.3, 48], { at: [s * 2.42, 8.75, 23.2], turn: [0, 0, -s * 0.535], mat: "wood", grain: "z", color: DARK, size: 0.4, cap: 1 });
    m.box([0.34, 6, 0.5], { at: [s * 2.66, 2.9, 0.42], mat: "wood", grain: "y", color: DARK });
    for (let i = 0; i < 7; i++) m.box([0.3, tall, 0.34], { at: [s * 4.42, tall / 2, 3 + i * 6.8], mat: "wood", grain: "y", color: DARK });
  }
  m.box([5.9, 0.4, 0.5], { at: [0, 5.75, 0.42], mat: "wood", color: DARK });
  return m.build(70);
}
/** What is seen of the inside of it from out here: a lit wall with shelves in front. */
function inside() {
  const m = new Model(), boards: V3 = [0.095, 0.058, 0.04];
  m.sheet((u, v) => [(u - 0.5) * 5.2, 5.5 * (1 - v), 1.9], 1, 1, { mat: "lamp", glow: 1, color: [0.02, 0.012, 0.008] });
  for (const s of [-1, 1]) {
    for (const y of [0.05, 1.35, 2.65, 3.95]) {
      m.box([1.25, 0.07, 0.5], { at: [s * 1.95, y, 1.45], mat: "wood", color: DARK });
      for (let i = 0; i < 2; i++) { const h = 0.5 + 0.5 * hash(i + s * 3, y * 7); m.box([0.5, h, 0.4], { at: [s * (1.62 + i * 0.6), y + 0.04 + h / 2, 1.45], mat: "wood", color: boards }); }
    }
    m.box([0.07, 5.5, 0.5], { at: [s * 1.3, 2.75, 1.45], mat: "wood", grain: "y", color: DARK });
  }
  return m.build(40);
}

/** The flag: tied along one edge, rolled while it goes up, limp until the wind finds it. */
const FLAG = /* glsl */ `
uniform float uTime, uOpen; uniform vec3 uFly;
vec3 cloth(vec2 q) {
  float a = q.x / 1.9, y = q.y, k = smoothstep(0., 1., uOpen * 1.7 - a * .7);
  vec3 wind = uFly, side = vec3(-wind.z, 0., wind.x);
  float wave = sin(a * 7.4 - uTime * 6.1 - y * 1.5) * .24 + sin(a * 14.1 - uTime * 9.7 + 2. + y * 1.3) * .06;
  vec3 fly = vec3(0., y, 0.) + wind * q.x * .95 + side * wave * a * 1.25 + vec3(0., (sin(a * 5.2 - uTime * 5.2) * .055 - .17 * a) * a, 0.);
  vec3 limp = vec3(0., y * (1. - .25 * a) - q.x * .62 * a, 0.) + wind * (a * .20) + side * sin(a * 14.) * .055;
  return mix(limp, fly, k);
}`;

const V = new THREE.Vector3();
/** Changes how a `Props` places its corners. Its light, its shadows and its colours stay as they are. */
function shaped(props: Props, functions: string, from: string, to: string, uniforms: Uniforms) {
  const material = props.mesh.material as THREE.RawShaderMaterial;
  material.vertexShader = material.vertexShader.replace("void main() {", `${functions}\nvoid main() {`).replace(from, to);
  Object.assign(props.uniforms, uniforms);
  Object.assign(material.uniforms, uniforms);
  return props;
}

// ---- cameras -----------------------------------------------------------------------------------------------------

/** A camera as a list of numbers: where, which way (radians from -z, and up), how far it looks, lens, shift, focus. */
type Cam = readonly number[];
const cam = (pos: V3, look: V3, fov: number, shift: readonly [number, number] = [0, 0], focus: readonly [number, number, number] = [30, 30, 0]): Cam => {
  const x = look[0] - pos[0], y = look[1] - pos[1], z = pos[2] - look[2], flat = Math.hypot(x, z);
  return [...pos, Math.atan2(x, z), Math.atan2(y, flat), Math.hypot(flat, y), fov, ...shift, ...focus];
};
const pose = (c: Cam, aspect = 1.6): Pose => {
  // composed for a picture 1.6 times as wide as high. A squarer one keeps its width and sees more above and below
  const [x, y, z, az, el, far, fov, sx, sy, f0, f1, f2] = c, grown = aspect < 0.8 ? 1 : Math.max(1, 1.6 / aspect);
  return {
    pos: [x, y, z], look: [x + Math.sin(az) * Math.cos(el) * far, y + Math.sin(el) * far, z - Math.cos(az) * Math.cos(el) * far],
    fov: (Math.atan(Math.tan((fov * Math.PI) / 360) * grown) * 360) / Math.PI, shift: [sx, sy / grown], focus: f2 > 0.01 ? [f0, f1, f2] : undefined,
  };
};
/** One unbroken move through all of them: it never stops at one it only passes, and never swings past one. */
function glide(keys: readonly (readonly [number, Cam])[], t: number): Cam {
  const n = keys.length;
  if (t <= keys[0][0]) return keys[0][1];
  if (t >= keys[n - 1][0]) return keys[n - 1][1];
  let i = 0;
  while (t > keys[i + 1][0]) i++;
  const [t0, a] = keys[i], [t1, b] = keys[i + 1], h = t1 - t0, x = (t - t0) / h, x2 = x * x, x3 = x2 * x;
  const slope = (j: number, c: number) => (keys[j + 1][1][c] - keys[j][1][c]) / (keys[j + 1][0] - keys[j][0]);
  const tangent = (j: number, c: number) => { if (j === 0 || j === n - 1) return 0; const p = slope(j - 1, c), q = slope(j, c); return p * q <= 0 ? 0 : (2 * p * q) / (p + q); };
  return a.map((v, c) => v * (2 * x3 - 3 * x2 + 1) + tangent(i, c) * h * (x3 - 2 * x2 + x) + b[c] * (3 * x2 - 2 * x3) + tangent(i + 1, c) * h * (x3 - x2));
}

// ---- the scene ---------------------------------------------------------------------------------------------------

/** The arch and its writing are far behind the bridge, so they stay in the picture when the camera comes close, as the moon would. */
const FAR = 100;
const SIDE = { c: [-FAR, -1, -25] as V3, x: [0, 0, -1] as V3, r: 58 };
/** An upright picture looks along the bridge, and there the arch stands across the end of it. */
const TALL = { c: [-1.5, 10.5, -150] as V3, x: [1, 0, 0] as V3, r: 34 };

export function createCreditStage(): Stage {
  const group = new THREE.Group(), floats = new THREE.Group(), load: Load = { at: 0, give: 0, drop: 0, shake: 0 }, uLoad = new THREE.Vector4();
  let now = 0;
  const swing = (z: number, x = 0) => hang(z, x, now, load), trail = new Deck((z) => swing(z)[0]);

  // ---- what happens when ----
  const whole = (s: number) => Math.round(s / STEP) * STEP, FIRST = whole(6 + 3.3), LAST = whole(6 - deep(SCORE) - 0.85);
  const taken = (i: number) => 0.225 + (0.36 * (LAMPS[i] - LAMPS[0])) / (LAMPS[7] - LAMPS[0]);
  /** Just before each lamp, an arm's length away. */
  const stop = (i: number) => (i < 0 ? FIRST : i === 7 ? LAST : 6 - deep(LAMPS[i]) - 0.55);
  const walked = (t: number) => {
    if (t >= taken(7)) return LAST - STEP * smooth(0.603, 0.628, t);
    let i = -1;
    while (t > taken(i + 1)) i++;
    const f = i < 0 ? smooth(0.1, taken(0), t) : (t - taken(i)) / (taken(i + 1) - taken(i));
    return lerp(stop(i), stop(i + 1), i < 0 ? f : lerp(f, f * f * (3 - 2 * f), 0.55));
  };
  const lit = (i: number, t: number) => smooth(taken(i) - 0.004, taken(i) + 0.006, t);
  /** The spark from each lamp needs a moment to get up there. Then its share of the stars comes on. */
  const filled = (t: number) => { let f = 0; for (let i = 0; i < 8; i++) f += ((i < 7 ? LAMPS[i] : SCORE) - (i ? LAMPS[i - 1] : 0)) * smooth(taken(i) + 0.014, taken(i) + (i < 7 ? 0.03 : 0.046), t); return f * 100; };
  const BREAK = 0.6, raised = (t: number) => smooth(0.742, 0.782, t), opened = (t: number) => smooth(0.778, 0.808, t);
  const stood = (t: number) => {
    let up = 0;
    for (let i = 0; i < 8; i++) up = Math.max(up, 0.7 * (1 - smooth(0.004, 0.018, Math.abs(t - taken(i)))));
    return Math.max(up * (1 - smooth(0.6, 0.62, t)), 0.45 * smooth(0.605, 0.625, t), smooth(0.765, 0.8, t));
  };

  // ---- the clock: things that fall and swing do it in their own time ----
  let age = 0, felt = -9, open = 0;
  const feel = (t: number, { time, dt, still }: Frame) => {
    now = time;
    const broken = t > BREAK;
    if (still) { age = broken ? (t - BREAK) * 62 : 0; open = opened(t); }
    else if (time !== felt) { age = broken ? Math.min(age + dt, 12) : Math.max(0, age - dt * 8); open += (opened(t) - open) * (1 - Math.exp(-dt * 5)); }
    felt = time;
    const a = age, on = smooth(-0.01, 0.05, across(6 - walked(t)));
    load.at = across(6 - walked(t));
    load.give = on;
    load.drop = a > 0 ? 0.2 * (1 - Math.exp(-a * 9)) + 0.34 * Math.exp(-a * 1.3) * Math.sin(Math.min(a * 9, 1.57) + Math.max(0, a - 0.17) * 7) : 0;
    load.shake = a > 0 ? (still ? 0.7 : 1) * Math.exp(-a * 0.85) * Math.min(1, a * 8) : 0;
    uLoad.set(load.at, load.give, load.drop, load.shake);
  };

  // ---- cameras ----
  const who = (t: number): V3 => { const z = 6 - walked(t), u = across(z); return [0, -SAG * 4 * clamp01(u) * (1 - clamp01(u)) - 0.3 * smooth(0, 0.1, u), z]; };
  const from = (t: number, [x, y, z]: V3, [a, b, c]: V3, fov: number, shift?: readonly [number, number], focus?: readonly [number, number, number]) => { const w = who(t); return cam([w[0] + x, w[1] + y, w[2] + z], [w[0] + a, w[1] + b, w[2] + c], fov, shift, focus); };
  const FILM: readonly (readonly [number, Cam])[] = [
    [0.03, cam([58, 3.2, -25], [0, 3.2, -25], 43.5, [0.385, -0.24])],
    [0.13, cam([45, 2.2, -22], [0, 2.4, -22], 42, [0.3, -0.26])],
    ...[0.225, 0.26, 0.295, 0.33, 0.365].map((t, i) => [t, from(t, [8.8 + i * 0.2, 0.5 - i * 0.05, -1.4 + i * 0.45], [0, 0.9, -1.7 + i * 0.6], 48, [0, -0.42], [9.2, 6, 0.14])] as const),
    [0.455, cam([52, 1.5, -25], [0, 1.5, -25], 42, [0, -0.32])],
    [0.55, cam([47, 1, -26], [0, 1, -26], 42, [0, -0.32])],
    [0.6, from(0.6, [12, 1.1, 1.2], [0, -0.9, -0.2], 46, [0, 0.02])],
    [0.622, from(0.63, [13, 0.4, 1.6], [0, -0.9, 0.2], 46, [0, 0])],
    [0.68, from(0.7, [25, 0.2, 6], [0, 1.4, 6], 45, [-0.08, -0.38])],
    [0.735, from(0.7, [22, 0.2, 6], [0, 1.2, 6], 45, [-0.08, -0.38])],
    [0.81, from(0.8, [13.5, -0.1, 4.6], [0, 2.4, 4.2], 50, [0, -0.36])],
    [0.97, from(0.8, [35, 1.2, 11], [0, 1.2, 11], 47, [-0.33, -0.16])],
  ];
  /** An upright picture stays behind them, a little above. Counted from where they are, evened out so that the camera does not take steps. */
  const near = (pos: V3, look: V3, fov: number, shift: readonly [number, number]) => cam(pos, look, fov, shift);
  // on a phone the introduction stands above them, and 573 pixels from the top the picture is clear again
  const under = (view: number) => [0.42, Math.max(-0.56, Math.min(-0.26, 1.063 - (2 * 573) / view))] as const;
  const upright = (view: number): readonly (readonly [number, Cam])[] => [
    [0.03, near([1.3, 3.4, 9.8], [0.2, 0.9, -8], 54, under(view))],
    [0.165, near([1.0, 3.35, 9.4], [0.15, 0.9, -8], 54, under(view))],
    // far enough back for the lanterns on both sides of them, and what each one is called
    [0.265, near([0.12, 2.9, 7.6], [0.05, 1.5, -8], 56, [0, -0.09])],
    [0.31, near([0.12, 2.9, 7.6], [0.05, 1.5, -8], 56, [0, -0.09])],
    [0.42, near([1.0, 2.9, 7.5], [0.1, 1.5, -8], 56, [0, -0.09])],
    [0.58, near([1.1, 2.8, 7.4], [0.1, 1.6, -8], 56, [0, -0.09])],
    [0.612, near([1.2, 3.0, 3.9], [0.1, 0.2, -3.2], 58, [0, -0.02])],
    [0.635, near([1.1, 2.9, 4.2], [0.1, 0.6, -4], 58, [0, -0.06])],
    [0.7, near([0.45, 2.3, 5.4], [0, 2.4, -8], 60, [0, -0.16])],
    [0.84, near([0.3, 2.1, 5.6], [0, 2.6, -8], 62, [0, -0.16])],
    [1, near([1.4, 2.3, 7.0], [0.2, 2.3, -8], 76, [0, 0.27])],
  ];
  const follow = (c: Cam, t: number): Cam => { const a = who(t - 0.02), b = who(t), d = who(t + 0.02); return c.map((v, i) => (i < 3 ? v + (a[i] + b[i] + d[i]) / 3 : v)); };
  const home = (t: number, { portrait, aspect, view }: Frame) => pose(portrait ? follow(glide(upright(view), t), t) : glide(FILM, t), aspect);
  let eye: V3 = [0, 0, 0], reading = -1;

  let storehouse: Props, store: Props, bridgeProps: Props, lamps: Props, flag: Props, halves: Props, chips: Props, puffs: Puffs, glows: Glows;
  const uBand = { value: new THREE.Matrix3() }, uOpen = { value: 0 }, uGate = { value: 1 }, uFly = { value: new THREE.Vector3(0.34, 0, 0.94) };
  const arch: Uniforms = { uC: { value: new THREE.Vector3() }, uX: { value: new THREE.Vector3(1, 0, 0) }, uR: { value: 50 }, uFill: { value: 0 }, uOn: { value: 1 }, uBig: { value: 1 }, uFaint: { value: 0.42 } };
  const four = (make: () => THREE.Vector3) => ({ value: [make(), make(), make(), make()] });
  const say = { uAt: four(() => new THREE.Vector3()), uRight: four(() => new THREE.Vector3(1, 0, 0)), uTint: four(() => new THREE.Vector3(1, 1, 1)), uSay: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(1, 0, 0, 60)) } };
  /** Hangs a phrase in the plane of the arch: x and y are its middle and its baseline, `cap` the height of its capitals, all in metres. */
  const write = (i: number, plan: typeof SIDE, x: number, y: number, cap: number, near: number, power: number, tint: V3) => {
    const long = phrase("credit", SAID[i]).length * cap;
    say.uAt.value[i].set(...plan.c).addScaledVector(V.set(...plan.x), x - long / 2).setY(plan.c[1] + y);
    say.uRight.value[i].set(...plan.x);
    say.uTint.value[i].set(...tint);
    say.uSay.value[i].set(cap, near, power, plan.r * 0.9);
  };

  const air: Puff[] = [];
  const PINES: Tree[] = ([
    [-7.5, -48.5, 3.4], [-9.4, -50.5, 2.6], [7, -49, 2.9], [12, -47.6, 3.6], [13.6, -49.8, 2.3], [23, -48.5, 3.8], [-15, -52, 3.9], [-26, -55, 4.2], [-29, -58, 3.1], [31, -50, 3.4],
    [9.5, 0.5, 3.8], [12.5, 2.4, 2.9], [21, -0.6, 4.6], [24, 1.6, 3.3], [-14, 1, 4.4], [-17, 3.4, 3.2], [-24, 4, 5], [33, -1, 4.2], [35, 2, 3.1], [-38, 9, 5.4], [-44, 14, 4.6], [-52, 6, 5.8],
  ] as const).map(([x, z, height], i) => {
    const side = z > -25 ? 1 : -1, rim = middle(x) + side * (20 - edge(x, side)), back = Math.max(1.2, side * (z - rim)), at = rim + side * back;
    return { x, z: at, y: top(x, at, back) - 0.15, height, width: 0.85 + 0.3 * hash(i, 4), turn: i * 2.1 };
  });

  // ---- its own page ----
  const shots = (t: number, tall: boolean): Cam[] => {
    if (tall) return [
      from(t, [1.1, 2.3, 6.2], [0.6, 4.6, -12], 47, [0, 0.2]),
      from(t, [1.4, 2.4, 4.6], [0, 0.6, -6], 54, [0, 0.3]),
      from(t, [1.5, 0.5, -4.6], [0, 0.6, 0], 50, [0, 0.35]),
      from(t, [-1.2, 3.6, 6.2], [-0.1, 0.2, -10], 40, [0, 0.3]),
      from(t, [3.4, 1.0, -2.9], [0, 0.55, 0], 54, [0, 0.17]),
      from(t, [3, 7, 5.5], [0, 0, -1], 48, [0, 0.35]),
      from(t, [0.9, 1.6, 6.5], [0, 2.4, -8], 58, [0, 0.12]),
      from(t, [0.6, 1.6, 6.2], [0, 2.6, -8], 58, [0, 0.12]),
      from(t, [2.6, -3.4, 4], [0, 1, -2], 58, [0, 0.3]),
      from(t, [2, 5, 14], [0, 2, -10], 58, [0, 0.02]),
    ];
    return [
      cam([58, 3.2, -25], [0, 3.2, -25], 43.5, [0.4, -0.34]),
      from(t, [1.7, 2.0, 5], [-0.4, 0.8, -8], 46, [0.42, 0]),
      from(t, [1.5, 0.2, -5.4], [-0.1, 0.8, 0], 40, [0.42, 0], [5.4, 2, 0.35]),
      from(t, [-1.5, 3.5, 6.9], [0, -0.7, -10], 35, [0.42, 0]),
      from(t, [3.0, 0.7, -2.0], [0, 0.66, 0], 44, [0.42, -0.04]),
      from(t, [6, 8.5, 7], [0, 0, 0], 42, [0.42, 0.05]),
      cam([50, 1.5, -25], [0, 1.5, -25], 46, [0.42, -0.34]),
      from(t, [18, -0.1, 5.6], [0, 1.2, 5.4], 49, [0.36, -0.42]),
      from(t, [7, -7.5, 8], [0, 1, -1], 50, [0.42, 0]),
      cam([50, 8.5, -18], [0, 5, -25], 47, [0.60, -0.36]),
    ];
  };

  return {
    id: "credit", bare: true, object: group, floats, trail,
    rise: (x, z) => (across(z) <= 0 ? 0 : swing(z, x)[1] + 0.023),
    async load(context: StageContext) {
      const { shared, quality, renderer } = context, low = quality.tier === "low";
      const own = (vertexShader: string, fragmentShader: string, uniforms: Uniforms = {}, more: Partial<THREE.ShaderMaterialParameters> = {}) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader, fragmentShader, uniforms: { ...shared, ...uniforms }, ...more });
      const add = (to: THREE.Group, thing: THREE.Mesh | THREE.Points, order = 0) => { thing.frustumCulled = false; thing.geometry.boundingSphere ??= new THREE.Sphere(undefined, 1e4); if (order) thing.renderOrder = order; to.add(thing); };
      const [ridge, words] = await Promise.all([context.packed("ridge.webp"), context.texture("words-credit.webp")]);
      add(group, new THREE.Mesh(canyon(low), own(ROCK_VERT, ROCK_FRAG, { uGate }, { side: THREE.DoubleSide, defines: { STEPS: low ? 5 : 10 } })));
      add(group, new THREE.Mesh(new THREE.PlaneGeometry(1, 1, low ? 160 : 300, low ? 50 : 96), own(BACK_VERT, BACK_FRAG, { uRidge: { value: ridge } }, { side: THREE.DoubleSide })));
      add(group, new Trees(PINES, shared, low ? "light" : "full").mesh);

      const uniforms = { uLoad: { value: uLoad } };
      bridgeProps = shaped(new Props(bridge(low), shared, { lamps: 8, shadow: 4 }), HANG, "vMoon = uMoonDir * M;", "vMoon = uMoonDir * M; vP = hang(vP); vP += vN * max(0., distance(cameraPosition, vP) * .00062 - .016);", uniforms);
      lamps = new Props(lamp(), shared, { count: 8, shadow: 3, lamps: 1 });
      lamps.light(1, [1, 0.5, 0.17], 4.2);
      const c = new Model().sheet((u, v) => [u * (2.35 - 0.55 * (1 - Math.abs(2 * v - 1))), -v * 1.25 * (1 - 0.12 * u) - 0.07 * u, 0], 34, 12, { mat: "cloth", color: [0.62, 0.035, 0.022], size: 0.02 });
      flag = shaped(new Props(c.build(16), shared, { both: true, shadow: 1, snowed: 0, lamps: 1 }), FLAG, "vec3 q = (m * vec4(position, 1.)).xyz, n = mat3(m) * normal;",
        "vec3 q = cloth(position.xy), n = normalize(cross(cloth(position.xy + vec2(0., .03)) - q, cloth(position.xy + vec2(.03, 0.)) - q));", { uOpen, uFly });
      halves = new Props(half(), shared, { count: 2, shadow: 3, lamps: 1 });
      chips = new Props(splinter(), shared, { count: 14, shadow: 1, lamps: 1 });
      storehouse = new Props(house(), shared, { shadow: 5, lamps: 1 });
      storehouse.set(0, { at: [0, 0, 0] });
      store = new Props(inside(), shared, { shadow: 1, lamps: 1, snowed: 0 });
      for (const p of [bridgeProps, lamps, flag, halves, chips, storehouse, store]) add(group, p.mesh);

      // the sky
      // it comes up behind the far rim, next to the moon, and leans back over the canyon
      const rises = new THREE.Vector3(-0.42, 0.02, -0.9).normalize(), over = new THREE.Vector3(-0.72, 0.62, 0.2), side = new THREE.Vector3().crossVectors(over, rises).normalize();
      uBand.value.setFromMatrix4(new THREE.Matrix4().makeBasis(rises, side, over.crossVectors(rises, side)));
      const strip = new THREE.PlaneGeometry(1, 1, 60, 8), flat = new Float32Array(strip.getAttribute("position").count * 2);
      for (let i = 0; i < flat.length / 2; i++) { flat[i * 2] = strip.getAttribute("position").getX(i) + 0.5; flat[i * 2 + 1] = strip.getAttribute("position").getY(i) + 0.5; }
      strip.setAttribute("position", new THREE.BufferAttribute(flat, 2));
      add(group, new THREE.Mesh(strip, own(BAND_VERT, BAND_FRAG, { uBand, uMilk: { value: context.bake(MILK, low ? 512 : 1024) } }, { ...ADD, side: THREE.DoubleSide })), 11);
      add(group, new THREE.Points(constellation(words, renderer, low), own(STARS_VERT, STARS_FRAG, { ...say, uBand }, ADD)), 12);

      const quad = new THREE.BufferGeometry();
      quad.setAttribute("position", new THREE.Float32BufferAttribute([-1, 0, 1, 0, 1, 1, -1, 1], 2));
      quad.setIndex([0, 1, 2, 0, 2, 3]);
      add(floats, new THREE.Mesh(quad, own(ARCH_VERT, ARCH_FRAG, arch, { side: THREE.DoubleSide, transparent: true, depthWrite: false, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor })), 13);
      puffs = new Puffs(7, shared);
      glows = new Glows(8 + 20, shared);
      add(floats, puffs.mesh);
      add(floats, glows.mesh);
    },
    labels(t, { portrait }) {
      // every lantern is one of the eight details. The next one says which it is, until they are halfway to the one after it. On a phone the last one goes before they walk in front of it
      const half = (i: number) => (i < 0 ? 0.2 : i > 6 ? (portrait ? 0.594 : 0.62) : (taken(i) + taken(i + 1)) / 2);
      return Object.fromEntries(LAMPS.map((share, i) => {
        const z = deep(share), s = i % 2 ? -1 : 1, [x, y] = swing(z, s * WIDE);
        return [`${i}`, { at: [x + s * (WIDE + 0.05), y + rail(share) + 0.1, z] as V3, on: smooth(half(i - 1), half(i - 1) + 0.006, t) * (1 - smooth(half(i) - 0.006, half(i), t)) }];
      }));
    },
    walker(t, frame) {
      feel(t, frame);
      return { s: walked(t), raise: stood(t), turn: -0.55 * smooth(0.66, 0.72, t), lean: 0.12 * smooth(0.9, 1, t), glow: Math.min(0.13, Math.max(0.03, 0.013 * Math.hypot(eye[0], eye[2] - 6 + walked(t)))), power: 1.25, reach: 4.2 };
    },
    pose(t, frame) {
      reading = -1;
      const p = home(t, frame);
      eye = p.pos;
      return p;
    },
    view(k, t, frame) {
      reading = k;
      const list = shots(t, frame.portrait), i = Math.min(list.length - 2, Math.max(0, Math.floor(k))), p = pose(glide([[0, list[i]], [1, list[i + 1]]], k - i), frame.aspect);
      eye = p.pos;
      return p;
    },
    door: {
      from: "stocklane",
      out(x, last) {
        // it sets off gently and is flying by the time it reaches the gate
        const x2 = x * x, x3 = x2 * x, [a, b] = [last.pos, THRESHOLD.pos], e = smooth(0, 1, x), z = a[2] * (2 * x3 - 3 * x2 + 1) + b[2] * (3 * x2 - 2 * x3) - 34 * (x3 - x2), pos: V3 = [lerp(a[0], b[0], e), lerp(a[1], b[1], e), z];
        const A = cam(a, last.look, last.fov, last.shift), B = cam(b, THRESHOLD.look, THRESHOLD.fov), turned = A.map((v, i) => lerp(v, B[i], e));
        return pose([...pos, ...turned.slice(3)]);
      },
      into(x, first, { portrait, aspect }) {
        const gate = cam(THRESHOLD.pos, THRESHOLD.look, THRESHOLD.fov), before = gate.map((v, i) => (i === 2 ? v + 34 * 0.3 : v)), end = cam(first.pos, first.look, first.fov, first.shift), at = (p: V3, az: number, el: number, fov: number) => [...p, (az * Math.PI) / 180, (el * Math.PI) / 180, 30, fov, 0, 0, 30, 30, 0];
        // over the edge, look down, and round to the side; an upright picture turns back to where they stand instead
        const keys = portrait
          ? [[-0.3, before], [0, gate], [0.42, at([0, 6, -14], 0, -38, 58)], [0.72, at([2, 6.5, -2], 0, -16, 58)], [1, end]] as const
          : [[-0.3, before], [0, gate], [0.3, at([1, 5, -12], -6, -40, 50)], [0.55, at([14, 8, -22], -42, -24, 50)], [0.8, at([42, 6, -26], -80, -5, 46)], [1, end]] as const;
        return pose(glide(keys, x), portrait ? aspect : 1.6);
      },
    },
    update(t, frame) {
      const { portrait, pass } = frame, plan = portrait ? TALL : SIDE, own = reading >= 0;
      feel(t, frame);
      // in the gate there is nothing but sky and mountains, so the scale comes up when we are through it
      const there = pass < 0 ? smooth(-0.42, -0.16, pass) : 1, fill = filled(t);
      (arch.uC.value as THREE.Vector3).set(...plan.c);
      (arch.uX.value as THREE.Vector3).set(...plan.x);
      arch.uR.value = plan.r;
      arch.uFill.value = fill;
      // seen from under the bridge it would stand behind the words
      const clear = there * (own ? smooth(0.3, 0.75, Math.abs(reading - 8)) : 1);
      // on a phone the words soon slide over the name, and the name stands so high that the scale would run through it
      const R = plan.r, name = own ? (portrait ? 1 - smooth(0.02, 0.3, reading) : 1 - smooth(0.35, 0.8, reading)) : 0, high = portrait ? 0.86 : 0.5, red: V3 = [1.45, 0.24, 0.035], pale: V3 = [0.92, 0.96, 1.1];
      arch.uOn.value = clear * (portrait ? 1 - name : 1);
      const cap = R * (portrait ? 0.185 : 0.162);
      write(0, plan, 0, R * high, cap, name, 1.1, pale);
      write(1, plan, 0, R * high - cap * 1.5, cap, name, 1.1, pale);
      write(2, plan, 0, R * (portrait ? 0.49 : 0.415), R * 0.34, smooth(0.624, 0.682, t), 0.66 * clear, red);
      write(3, plan, portrait ? 0 : -R * 0.05, R * (portrait ? 0.275 : 0.2), R * (portrait ? 0.155 : 0.108), smooth(0.752, 0.805, t), (portrait ? 0.62 : 1) * clear, pale);

      for (let i = 0; i < 8; i++) {
        const z = deep(LAMPS[i]), s = i % 2 ? -1 : 1, on = lit(i, t), [x, y] = swing(z, s * WIDE), fast = now * (2.1 + 0.2 * i) + i * 1.7;
        const roll = 0.07 * Math.sin(fast) + load.shake * 0.7 * Math.sin(now * 6 + i), pitch = 0.05 * Math.sin(fast * 0.83 + 1) + load.shake * 0.5 * Math.sin(now * 5.1 + i * 2);
        const hook: V3 = [x + s * (WIDE + 0.05), y + rail(LAMPS[i]) - 0.02, z], heart: V3 = [hook[0] + Math.sin(roll) * 0.32, hook[1] - 0.32, z];
        lamps.set(i, { at: hook, roll, pitch, lit: [on] });
        bridgeProps.lamp(i, heart, 2.6, [2.6 * on, 1.15 * on, 0.36 * on]);
        const far = Math.hypot(eye[0] - heart[0], eye[1] - heart[1], eye[2] - heart[2]), flare = 1 + 1.3 * on * Math.exp(-Math.max(0, t - taken(i)) * 120);
        glows.set(i, heart, Math.max(0.075, far * 0.0022), [1.5 * on * flare, 0.66 * on * flare, 0.2 * on * flare], 15);
      }
      // the spark on its way from the lamp to the arch, with a tail
      let run = -1, k = 0;
      for (let i = 0; i < 8; i++) { const q = (t - taken(i) - 0.001) / 0.016; if (q > 0 && q < 1.35) { run = i; k = q; } }
      for (let j = 0; j < 20; j++) {
        const e = k - j * 0.0065;
        if (run < 0 || e <= 0 || e >= 1) { glows.set(8 + j, [0, 0, 0], 0, [0, 0, 0]); continue; }
        const a = Math.PI * (1 - (run ? LAMPS[run - 1] : 0) - 0.01), z = deep(LAMPS[run]), w = e * e * (3 - 2 * e), start: V3 = [run % 2 ? -0.7 : 0.7, swing(z)[1] + 0.7, z];
        const goal: V3 = [plan.c[0] + plan.x[0] * Math.cos(a) * R, plan.c[1] + Math.sin(a) * R, plan.c[2] + plan.x[2] * Math.cos(a) * R], bend = mix3(start, goal, 0.35), p = mix3(mix3(start, [bend[0], Math.max(bend[1], start[1]) + 14, bend[2]], w), mix3([bend[0], Math.max(bend[1], start[1]) + 14, bend[2]], goal, w), w);
        const far = Math.hypot(eye[0] - p[0], eye[1] - p[1], eye[2] - p[2]), glow = (1 - j / 20) ** 2 * (j ? 0.55 * smooth(18, 60, far) : 1);
        glows.set(8 + j, p, far * 0.0024 * (1 - j * 0.035), [1.5 * glow, 0.8 * glow, 0.35 * glow], 10);
      }

      // the plank
      const a = age, gz = deep(GAP), [gx, gy] = swing(gz);
      for (let i = 0; i < 2; i++) {
        const s = i ? -1 : 1, late = Math.max(0, a - i * 0.12), y = gy + 0.02 - 4.2 * late * late * (1 - 0.35 * smooth(0, 4, late)), out = s * 0.34 + s * late * 0.5;
        halves.set(i, { at: [gx + out, y, gz + late * (i ? 0.5 : -0.35)], turn: (i ? 0 : Math.PI) + late * (i ? 0.9 : -0.6), pitch: late * (i ? 2.9 : 2.2), roll: late * (i ? -1.1 : 1.7), scale: 1, fade: 1 - smooth(-26, -44, y) });
      }
      for (let i = 0; i < 14; i++) {
        const r = (k2: number) => hash(i, k2) - 0.5, up = 1.1 + 2.4 * hash(i, 7);
        chips.set(i, { at: [gx + r(1) * 0.5 + r(2) * 3.4 * a, gy + 0.05 + up * a - 4.4 * a * a, gz + r(3) * 0.2 + r(4) * 2.6 * a], turn: r(5) * 6 + a * 7 * r(6), pitch: a * 9 * r(8), roll: a * 11 * r(9), scale: 0.6 + hash(i, 10), fade: a > 0.005 && a < 4 ? 1 : 0 });
      }

      // the lamps in the storehouse have done their part
      uGate.value = 1 - smooth(0.2, 0.42, t);
      store.light(1, [1, 0.44, 0.14], 0.15 * uGate.value);
      // the camera of an upright picture starts further back than that wall, and must not have it in front of it
      store.set(0, { at: [0, 0, 0], scale: eye[2] < -0.3 && uGate.value > 0.001 ? 1 : 0 });

      // the flag
      const up = raised(t), mz = deep(MAST), [mx, my] = swing(mz, -0.72);
      uOpen.value = open;
      // it streams to the left of the picture, whichever way that is
      if (portrait) uFly.value.set(-0.62, 0, 0.78); else uFly.value.set(0.34, 0, 0.94);
      flag.set(0, { at: [mx - 0.7, my + lerp(1.5, 4.72, up), mz], scale: (portrait ? 0.62 : 1) * smooth(0, 0.2, up) });

      // what is in the air
      air.length = 0;
      if (a > 0 && a < 5) for (let i = 0; i < 7; i++) {
        const r = hash(i, 21) - 0.5, out = 1 - Math.exp(-a * 2.4);
        air.push({ at: [gx + r * 4.4 * out + 0.25 * a, gy - 0.1 + 0.35 * out - 0.55 * a * a * (0.4 + hash(i, 22)) * 0.6, gz + (hash(i, 23) - 0.5) * 3.4 * out + 0.2 * a], size: 0.12 + 0.42 * out * (0.6 + hash(i, 24)), thick: 0.3 * Math.exp(-a * 1.3) * Math.min(1, a * 14), age: clamp01(a * 0.4), seed: i * 0.7 });
      }
      puffs.draw(air, eye);
      return false;
    },
    air(t) {
      const late = smooth(0.86, 1, t);
      return {
        moonAz: -50, moonEl: 24, moonPower: 1.3, moonTint: [0.8, 0.87, 1], glow: 0.5, halo: 0, ring: 0,
        zenith: [0.01, 0.008, 0.034], horizon: [0.047, 0.037, 0.096], ambient: [0.024, 0.029, 0.07], ink: [1, 0.955, 1.06],
        fog: lerp(0.0024, 0.0042, late), stars: 1.15, hand: 0.3, grains: 0, dust: 0.5, snow: lerp(0.04, 0.5, late), wind: lerp(3, 6.5, late),
      };
    },
  };
}
