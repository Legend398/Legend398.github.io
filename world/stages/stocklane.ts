import * as THREE from "three";
import { AIR, COMMON, SKY } from "../glsl";
import { ground } from "../land";
import { Beams, Glows, OVER } from "../lights";
import { MATTER, Model } from "../model";
import type { Uniforms } from "../passes";
import { Sign } from "../signs";
import { STEP, Trail } from "../trail";
import { clamp01, lerp, path, smooth, swing, widen, type Air, type Frame, type Pose, type Stage, type Steps, type V3 } from "../types";
import { Walker } from "../walker";
import { GATE } from "./plan";

/**
 * A storehouse at night. Two people come for the same last box, each with a list.
 * The first finds everything and takes all of it in one move. The second finds one place empty, so nothing of theirs moves at all.
 *
 * The lane runs along z towards the gate at z = 0. Shelves on both sides are a grid of places: `j` counts bays from the gate, `l` counts ledges from the floor.
 */
const FACE = 4.2, DEEP = 1.5, BAY = 1.6, LEVEL = 1.4, BASE = 0.2, BAYS = 36, LEVELS = 9, FIRST = 7, LAST = FIRST + BAY * BAYS;
const LAMPS = 10, LAMP_Y = 7.7, LAMP_Z = (i: number) => 10.2 + 5.5 * i, ROOF = 13.4;
/** Lights that come and go: five warm boxes, four pale ones, the tips of both threads, the pale lantern, the word. */
const SPOTS = 13;

type Cell = readonly [bay: number, ledge: number];
/** The two lists, in the order they are found. Both end at the same place. */
const CONTESTED: Cell = [8, 1];
const OURS: readonly Cell[] = [[9, 0], [10, 1], [10, 3], [9, 2], CONTESTED];
const THEIRS: readonly Cell[] = [[7, 0], [6, 1], [6, 3], [7, 2], CONTESTED];
const bayZ = (j: number) => FIRST + BAY * (j + 0.5), top = (l: number) => BASE + LEVEL * l;
const CRATE = 0.98, TALL = 0.9;

const WARM: V3 = [1, 0.49, 0.15], PALE: V3 = [0.42, 0.68, 1], LAMP: V3 = [1, 0.65, 0.35];

/** Numbers that look random and are the same every night. */
const rnd = (a: number, b = 0) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
const bump = (x: number) => Math.sin(Math.PI * clamp01(x));
/** Something heavy that is pulled out: slow, then quick, then a little too far. */
const heave = (a: number, b: number, t: number) => { const x = clamp01((t - a) / (b - a)); return x >= 1 ? 1 : 1 - Math.pow(1 - x, 3) * Math.cos(x * 4.4); };

// ---- light ---------------------------------------------------------------------------------------------------------

/** Every surface in the house stands in the same light: a row of lamps, whatever is lit on the shelves, two lanterns, and the moon once the gate is open. */
const LIGHT = /* glsl */ `
uniform vec4 uRow[${LAMPS}];
uniform vec4 uSpot[${SPOTS}]; uniform vec3 uSpotCol[${SPOTS}];
uniform vec4 uLantern; uniform vec3 uLanternCol;
uniform vec3 uDim, uCool, uHaze, uRowCol;
uniform float uOpen;
/** How much gets past the ledges between a point inside a shelf and another point. This is what makes every place a small lit room. */
float slot(vec3 a, vec3 b) {
  float s = a.x < 0. ? -1. : 1., deep = abs(a.x) - ${FACE.toFixed(2)};
  if (deep <= .0 || a.z < ${FIRST.toFixed(2)}) return 1.;
  float other = b.x * s - ${FACE.toFixed(2)}, k = other < 0. ? deep / (deep - other) : 1.;
  vec3 hit = mix(a, b, k);
  vec2 mid = vec2(${BASE.toFixed(2)} + ${LEVEL.toFixed(2)} * (floor((a.y - ${BASE.toFixed(2)}) / ${LEVEL.toFixed(2)}) + .5) - .12, ${FIRST.toFixed(2)} + ${BAY.toFixed(2)} * (floor((a.z - ${FIRST.toFixed(2)}) / ${BAY.toFixed(2)}) + .5));
  vec2 q = abs(hit.yz - mid) - vec2(${(LEVEL / 2 - 0.12).toFixed(3)}, ${(BAY / 2 - 0.06).toFixed(3)});
  float soft = .03 + .22 * k * min(deep, 1.);
  return smoothstep(soft, -soft, q.x) * mix(.22, 1., smoothstep(soft * 1.6, -soft, q.y));
}
/** The moon through the open gate, on the floor and on whoever stands there. */
float gateLight(vec3 P) {
  if (P.z <= 0.) return 1.;
  if (uOpen <= .001 || uMoonDir.z > -.05) return 0.;
  float k = P.z / -uMoonDir.z, soft = .03 + .012 * k; vec3 h = P + uMoonDir * k;
  return smoothstep(soft, -soft, abs(h.x) - ${(GATE.wide / 2).toFixed(2)} * uOpen) * smoothstep(soft, -soft, h.y - ${GATE.high.toFixed(2)}) * smoothstep(-.02, .2, h.y);
}
void lampAt(inout vec3 dif, inout vec3 spec, vec3 L, vec3 tint, float k, vec3 N, vec3 V, float power) {
  float nl = sat((dot(N, L) + .12) / 1.12);
  dif += tint * k * nl; spec += tint * k * pow(sat(dot(N, normalize(V + L))), power) * (power + 8.) * .04 * step(0., dot(N, L));
}
/** What falls on a point: scattered, and as a shine. */
void hall(vec3 P, vec3 N, vec3 V, float ao, float gloss, out vec3 dif, out vec3 spec) {
  float deep = max(abs(P.x) - ${FACE.toFixed(2)}, 0.) * step(${FIRST.toFixed(2)}, P.z), power = exp2(2. + gloss * 8.), sum = 0.; vec3 at = P + N * .035;
  dif = spec = vec3(0.);
  int near = int(clamp(floor((P.z - ${LAMP_Z(0).toFixed(2)}) / 5.5 + .5), 0., ${(LAMPS - 1).toFixed(1)}));
  for (int i = max(near - 2, 0); i <= min(near + 2, ${LAMPS - 1}); i++) {
    vec4 l = uRow[i]; if (l.w <= 0.) continue;
    vec3 d = l.xyz - P; float d2 = dot(d, d); d /= sqrt(d2);
    sum += l.w / (1. + d2 * .06);
    float k = l.w * smoothstep(.10, .60, d.y) * 50. / (d2 + 4.); if (k < .004) continue;
    lampAt(dif, spec, d, uRowCol, k * slot(at, l.xyz), N, V, power);
  }
  for (int i = 0; i < ${SPOTS}; i++) {
    vec4 l = uSpot[i]; if (l.w <= 0.) continue;
    vec3 d = l.xyz - P; float d2 = dot(d, d), k = l.w / (d2 + .12) * exp(-d2 * .018); if (k < .006) continue; d /= sqrt(d2);
    lampAt(dif, spec, d, uSpotCol[i], k * slot(at, l.xyz) * slot(l.xyz, at), N, V, power);
  }
  if (uLantern.w > 0.) { vec3 d = uLantern.xyz - P; float d2 = dot(d, d); lampAt(dif, spec, d / sqrt(d2), uLanternCol, .55 / (d2 + .16) * slot(at, uLantern.xyz), N, V, power); }
  // what the floor and the other shelves throw back, and a little night from high up
  float shut = exp(-deep * 1.5);
  dif += (uRowCol * sum * .05 * (.75 + .25 * N.y) * smoothstep(12., 2., P.y) + uDim * (.6 + .4 * N.y) + uCool * sat(N.y * .5 + .5) * smoothstep(2., 13., P.y)) * ao * shut;
  if (uOpen > .001 || P.z < 0.) {
    float m = gateLight(P); vec3 d = vec3(0., 2.6, -.5) - P; float d2 = dot(d, d);
    lampAt(dif, spec, uMoonDir, uMoonCol, m * (P.z > 0. && N.y > .8 ? 5. : 1.25), N, V, power);
    dif += (uHorizon * 2.6 + uMoonCol * .10) * (P.z < 0. ? .5 : uOpen * 9. / (9. + d2) * sat(dot(N, d) / sqrt(d2) * .6 + .4) * shut) * ao;
  }
}
vec3 haze(vec3 c, vec3 P, float dist) {
  if (P.z < 0.) return mix(c, uHorizon, 1. - exp(-dist * .006));
  float a = 1. - exp(-dist * .0105); vec3 cold = (uHorizon + uMoonCol * .05) * uOpen * smoothstep(34., 0., P.z);
  return mix(c, uHaze * smoothstep(16., 3., P.y) + cold * .35, a);
}
`;

const WOOD = /* glsl */ `
/** Old boards: each its own shade, a dark line between two, grain along them. x: shade, y: height, z: shine. */
vec3 boards(vec2 l, float size, float seed, float px, inout float ao) {
  float b = l.y / size + seed * 7., id = floor(b), f = fract(b), near = smoothstep(size * .8, size * .12, px), fine = smoothstep(.022, .003, px);
  float line = smoothstep(.06 + px / size, .0, min(f, 1. - f)) * near, one = h11(id * 3.7 + seed * 13. + 1.3);
  float bend = noise(vec2(l.x * .9 + one * 40., b * 1.4)) * 2.4, grain = noise(vec2(l.x * 2.4 + id * 19. + seed * 31., l.y * 64. + bend * 3.)), streak = noise(vec2(l.x * .6 + id * 7., l.y * 19. + seed * 9. + bend));
  float ring = .5 + .5 * sin((l.y * 34. + bend * 5. + one * 20.) * 1.7), wear = noise(l * vec2(2.1, 5.3) + seed * 17.);
  float tone = mix(1., .56 + .78 * one, .85) * mix(1., .52 + .5 * streak + .34 * grain + .16 * ring, .35 + .65 * fine) * (.78 + .44 * wear);
  ao *= 1. - .55 * line;
  return vec3(tone * (1. - .85 * line), (grain * .0016 + streak * .0022) * fine - line * .009, .12 + .20 * wear);
}
`;

// ---- things --------------------------------------------------------------------------------------------------------

const PARTS = 5;
/** The letters over the gate, two holes thick so that they can be read from the other end of the lane. */
const LETTERS: Record<string, string> = {
  S: ".##### ###### ##.... ##.... #####. .##### ....## ....## ###### #####.",
  T: "###### ###### ..##.. ..##.. ..##.. ..##.. ..##.. ..##.. ..##.. ..##..",
  O: ".####. ###### ##..## ##..## ##..## ##..## ##..## ##..## ###### .####.",
  C: ".##### ###### ##.... ##.... ##.... ##.... ##.... ##.... ###### .#####",
  K: "##..## ##..## ##.### ####.. ###... ###... ####.. ##.### ##..## ##..##",
  L: "##.... ##.... ##.... ##.... ##.... ##.... ##.... ##.... ###### ######",
  A: ".####. ###### ##..## ##..## ##..## ###### ###### ##..## ##..## ##..##",
  N: "##..## ###.## ###.## ###### ###### ###### ##.### ##.### ##..## ##..##",
  E: "###### ###### ##.... ##.... #####. #####. ##.... ##.... ###### ######",
};
const NAME = "STOCKLANE", COLS = 84, ROWS = 16, HOLE = 0.136, NAME_Y = 7.72;
function letters() {
  const data = new Uint8Array(COLS * ROWS), left = Math.round((COLS - (NAME.length * 8 - 2)) / 2), low = 3;
  [...NAME].forEach((c, n) => LETTERS[c].split(" ").forEach((row, r) => [...row].forEach((x, i) => { if (x === "#") data[left + n * 8 + i + COLS * (low + 9 - r)] = 255; })));
  const t = new THREE.DataTexture(data, COLS, ROWS, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

const VERT = /* glsl */ `
in vec3 position, normal, aLocal; in vec4 aCol, aTag;
in vec4 aPlace, aTilt, aLit;
uniform mat4 viewMatrix, projectionMatrix, uPart[${PARTS}];
out float vSplit; out vec3 vP, vN, vL, vCol; out vec4 vTag; flat out vec4 vLit; flat out float vMat;
void main() {
  mat4 m = uPart[int(aTag.y + .5)];
  vec3 q = (m * vec4(position, 1.)).xyz, n = mat3(m) * normal;
  float cp = cos(aTilt.x), sp = sin(aTilt.x), cr = cos(aTilt.y), sr = sin(aTilt.y), ct = cos(aPlace.w), st = sin(aPlace.w);
  mat3 roll = mat3(1., 0., 0., 0., cr, -sr, 0., sr, cr), pitch = mat3(cp, sp, 0., -sp, cp, 0., 0., 0., 1.), turn = mat3(ct, 0., st, 0., 1., 0., -st, 0., ct), M = turn * pitch * roll;
  vP = aPlace.xyz + M * (q * aTilt.z); vN = M * n; vL = aLocal; vCol = aCol.rgb; vMat = aCol.a; vTag = aTag; vLit = aLit; vSplit = aLit.x > .01 && aLit.y > .01 ? smoothstep(-.10, .10, q.z) : .5;
  gl_Position = aTilt.z > 0. ? projectionMatrix * viewMatrix * vec4(vP, 1.) : vec4(2., 2., 2., 1.);
}
`;
const FRAG = /* glsl */ `
${COMMON}
${SKY}
${LIGHT}
${WOOD}
in float vSplit; in vec3 vP, vN, vL, vCol; in vec4 vTag; flat in vec4 vLit; flat in float vMat;
layout(location = 0) out vec4 o;
uniform vec3 cameraPosition; uniform float uName, uTime; uniform sampler2D uHoles;
vec3 tilt(vec3 n, float h) {
  vec3 x = dFdx(vP), y = dFdy(vP), a = cross(y, n), b = cross(n, x); float det = dot(x, a);
  vec3 t = abs(det) * n - sign(det) * (dFdx(h) * a + dFdy(h) * b); float len = length(t);
  return len > 1e-12 ? t / len : n;
}
/** A wall of small pigeonholes. Every hole is a little room with a back and four sides, and some have a light in them. */
vec3 holes(vec2 l, vec3 V, float px, out float lit) {
  vec2 g = l / ${HOLE} + vec2(${COLS / 2}., ${ROWS / 2}.), id = floor(g), f = (fract(g) - .5) * ${HOLE}; float far = smoothstep(.10, .28, px / ${HOLE});
  float on = texelFetch(uHoles, ivec2(clamp(id, vec2(0.), vec2(${COLS - 1}., ${ROWS - 1}.))), 0).r, soft = smoothstep(.30, .70, textureLod(uHoles, g / vec2(${COLS}., ${ROWS}.), 0.).r);
  float r = h21(id + 3.7), live = .86 + .28 * r + .05 * sin(uTime * (1. + r) + r * 40.), hw = ${(HOLE / 2 - 0.013).toFixed(4)}, frame = smoothstep(hw - px * .5, hw + px * .5, max(abs(f.x), abs(f.y)));
  vec3 d = -V / max(V.z, .05); vec2 wall = (sign(d.xy) * hw - f) / (abs(d.xy) + 1e-4) * sign(d.xy) * sign(d.xy); wall = (hw - sign(d.xy) * f) / (abs(d.xy) + 1e-4);
  float t = min(min(wall.x, wall.y), .13), back = step(.1299, t); vec2 q = f + d.xy * t;
  // something lies in most of them: a roll of paper, a small parcel
  float thing = step(q.y, -hw + hw * (.4 + 1.1 * r)) * step(abs(q.x + (r - .5) * .05), hw * (.45 + .4 * h11(r * 91.))) * back * step(.35, r);
  float glow = mix(.42 + 1.1 * t / .13, 1.55, back) * (1. - .55 * thing) * mix(.8, 1.2, sat(q.y / hw * .5 + .5));
  vec3 inside = vec3(1.0, .50, .155) * glow * live * uName * 2.7;
  vec3 dark = vCol * (.35 + .4 * r) * (back > .5 ? .10 : .22);
  vec3 c = mix(mix(dark, inside, on), vCol * .55, frame);
  // a lit hole also lights the edges round it
  c = mix(c, vCol * .5 + vec3(1.0, .42, .11) * soft * uName * .42, frame);
  vec3 wide = mix(vCol * .20, vec3(1.0, .47, .14) * uName * 2.35, soft);
  lit = mix(on * (1. - frame), soft, far);
  return mix(c, wide, far);
}
void main() {
  vec3 V = cameraPosition - vP; float dist = length(V); V /= dist;
  vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N;
  vec2 l = vL.xy; float size = vL.z, px = max(length(dFdx(l)), length(dFdy(l))), seed = vLit.z, ao = vTag.w, h = 0., gloss = .15, f0 = .04, m = vMat; int g = int(vTag.x + .5);
  vec3 albedo = vCol, shine = vec3(0.);
  if (seed > 0.) albedo *= mix(vec3(1.10, .92, .72), vec3(.74, .76, .82), h11(seed * 7.1)) * (.50 + .95 * h11(seed * 3.3 + 1.));
  // one in five was painted once
  if (vLit.w > .5 && m > .5 && m < 1.5) { float p = h11(seed * 41.7 + 5.); if (p > .90) albedo = mix(albedo, vec3(.05, .115, .115), .72); else if (p > .80) albedo = mix(albedo, vec3(.30, .245, .155), .6); else if (p > .74) albedo = mix(albedo, vec3(.17, .055, .035), .6); }
  if (m < ${MATTER.paint}.5) { float w = noise(l * 3. + seed * 40.) * .6 + noise(l * 17.) * .4; albedo *= .75 + .5 * w; gloss = .5; h = w * .001; }
  else if (m < ${MATTER.wood}.5) { vec3 w = boards(l, size, seed, px, ao); albedo *= w.x; h = w.y; gloss = w.z; }
  else if (m < ${MATTER.stone}.5) { float w = fbm(l * 2.6 + seed * 9.); albedo *= .6 + .8 * w; h = w * .02; gloss = .1; }
  else if (m < ${MATTER.cloth}.5) { float fine = smoothstep(.012, .002, px), s = sin(l.x * 520.) * sin(l.y * 520.) * fine, fold = noise(l * 6. + seed * 30.); albedo *= .72 + .4 * fold + .22 * s; h = fold * .018 + s * .0008; gloss = .03; }
  else if (m < ${MATTER.rock}.5) { float w = noise(l * 9. + seed * 60.); albedo *= .85 + .3 * w; h = w * .003; gloss = .22; }
  else if (m < ${MATTER.glass}.5) { float on; shine = holes(l, V, px, on); albedo = vec3(.02) * (1. - on); ao = 1.; }
  else if (m < ${MATTER.iron}.5) { float w = noise(l * 7. + seed * 30.) * .6 + noise(l * 31.) * .4; albedo *= .6 + .8 * w; gloss = .5 + .25 * w; f0 = .3; h = w * .0012; }
  else if (m < ${MATTER.lamp}.5) { albedo = vec3(.02); float face = sat(dot(N, V)); shine = g == 4 ? vec3(.10, .15, .24) * vLit.x * 1.7 * (.45 + .9 * noise(vP.xz * vec2(1.7, .8))) : g == 1 ? uRowCol * vLit.x * (4. + 9. * face) : (vec3(1.0, .47, .14) * vLit.x * 7.2 * vSplit + vec3(.30, .60, 1.) * vLit.y * 6. * (1. - vSplit)) * (.55 + .45 * face) * (.82 + .3 * noise(l * 9. + seed * 20.)); }
  else { h = noise(vP.xz * 3.) * .06 + noise(vP.xz * 13.) * .012; gloss = .06; f0 = .02; }
  // the white inside of a lamp shade stands in its own light
  if (g == 3) shine += uRowCol * vLit.x * vCol * 2.2;
  N = tilt(N, h);
  vec3 dif, spec; hall(vP, N, V, ao, gloss, dif, spec);
  float fres = f0 + (1. - f0) * pow(1. - sat(dot(N, V)), 5.) * gloss;
  vec3 c = albedo * dif * mix(.45, 1., ao) + spec * fres * gloss + shine;
  c = haze(c, vP, dist);
  // one bad pixel would spread through the whole mirror
  o = vec4(c.r >= 0. && c.r < 1e4 ? c : vec3(0.), dist);
}
`;

type Put = { at: V3; turn?: number; pitch?: number; roll?: number; scale?: number; warm?: number; pale?: number; seed?: number; painted?: number };

/** Whether the shelves on the left can be in the picture: from close to them, looking across the lane, they are behind the camera. */
function seesLeft(camera: THREE.Camera) {
  const e = camera.matrixWorld.elements, q = camera.projectionMatrix.elements;
  if (e[12] > 0) return true;
  for (const x of [-1, 1]) for (const y of [-1, 1]) if (((x + q[8]) / q[0]) * e[0] + ((y + q[9]) / q[5]) * e[4] - e[8] < 0.02) return true;
  return false;
}

/** For small screens: the same things without the rounded edges nobody could see there. */
class Plain extends Model {
  box(size: Parameters<Model["box"]>[0], options?: Parameters<Model["box"]>[1]) { return super.box(size, { ...options, bevel: 0 }); }
}

/** Copies of one built shape, all in the light above. */
class Kit {
  readonly mesh: THREE.Mesh;
  private place: THREE.InstancedBufferAttribute;
  private lean: THREE.InstancedBufferAttribute;
  private lit: THREE.InstancedBufferAttribute;
  constructor(model: Model, material: THREE.Material, count: number, cells = 48) {
    const built = model.build(cells), g = new THREE.InstancedBufferGeometry();
    built.grid.dispose();
    g.index = built.geometry.index;
    for (const name of ["position", "normal", "aLocal", "aCol", "aTag"]) g.setAttribute(name, built.geometry.getAttribute(name));
    const add = (name: string) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a; };
    this.place = add("aPlace"); this.lean = add("aTilt"); this.lit = add("aLit");
    g.instanceCount = count;
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
  }
  /** Leave out what this camera cannot see: `ends` are how many to draw as [low right, and low left, and high right, all]. */
  thin([a, b, c, all]: readonly number[]) {
    const g = this.mesh.geometry as THREE.InstancedBufferGeometry;
    this.mesh.onBeforeRender = (_r, _s, camera) => {
      const left = seesLeft(camera);
      g.instanceCount = camera.userData.below ? (left ? b : a) : left ? all : c;
    };
  }
  set(i: number, { at, turn = 0, pitch = 0, roll = 0, scale = 1, warm = 0, pale = 0, seed = 0, painted = 0 }: Put) {
    this.place.setXYZW(i, at[0], at[1], at[2], turn);
    this.lean.setXYZW(i, pitch, roll, scale, 1);
    this.lit.setXYZW(i, warm, pale, seed, painted);
    this.place.needsUpdate = this.lean.needsUpdate = this.lit.needsUpdate = true;
    return this;
  }
}

const TAR: V3 = [0.105, 0.075, 0.054], OLD: V3 = [0.19, 0.132, 0.088], IRON: V3 = [0.05, 0.047, 0.045], CLOTH: V3 = [0.27, 0.215, 0.14];

/** One bay of shelves on the right, its front edge at x = 0. The left side is the same thing turned round. */
function shelf(m: Model) {
  const high = BASE + LEVEL * LEVELS;
  for (let l = 0; l <= LEVELS; l++) {
    const y = top(l), low = l < 5;
    m.box([DEEP, 0.07, BAY], { at: [DEEP / 2, y - 0.035, 0], mat: "wood", color: OLD, size: 0.3, bevel: 0, grain: "z" });
    m.box([0.06, 0.24, BAY], { at: [0, y - 0.12, 0], mat: "wood", color: OLD, size: 0.25, bevel: l < 3 ? 0.012 : 0, grain: "z" });
    if (low) m.box([0.03, 0.28, 0.2], { at: [-0.045, y - 0.12, -BAY / 2], mat: "iron", color: IRON, bevel: 0 });
  }
  m.box([0.16, high, 0.15], { at: [0.05, high / 2, -BAY / 2], mat: "wood", color: TAR, size: 0.17, bevel: 0.018, grain: "y" });
  m.box([0.1, high, 0.1], { at: [DEEP - 0.1, high / 2, -BAY / 2], mat: "wood", color: TAR, size: 0.12, bevel: 0, grain: "y" });
  m.box([0.05, high, BAY], { at: [DEEP + 0.02, high / 2, 0], mat: "wood", color: TAR, size: 0.24, bevel: 0, grain: "y" });
  return m;
}

/** The crates that matter: real boards with real gaps, and a light inside. */
function crate() {
  const m = new Model(), w = CRATE / 2, wood: V3 = [0.24, 0.142, 0.078], core = 0.1;
  m.box([CRATE - 2 * core, TALL - 2 * core, CRATE - 2 * core], { at: [0, TALL / 2, 0], mat: "lamp", glow: 2, bevel: 0.05 });
  const n = 5, gap = 0.035, slat = (TALL - 0.06 - gap * (n - 1)) / n;
  for (let i = 0; i < n; i++) {
    const y = 0.03 + slat / 2 + i * (slat + gap), t = (rnd(i, 3) - 0.5) * 0.012;
    for (const s of [-1, 1]) {
      m.box([0.03, slat, CRATE - 0.05], { at: [s * (w - 0.045), y + t, 0], mat: "wood", color: wood, size: slat, bevel: 0.007, grain: "z" });
      m.box([CRATE - 0.05, slat, 0.03], { at: [0, y - t, s * (w - 0.045)], mat: "wood", color: wood, size: slat, bevel: 0.007, grain: "x" });
    }
    const z = -w + 0.03 + slat / 2 + i * ((CRATE - 0.06 - slat) / (n - 1));
    for (const s of [0, 1]) m.box([CRATE - 0.03, 0.028, slat], { at: [0, s ? TALL - 0.018 : 0.018, z], mat: "wood", color: wood, size: slat, bevel: 0.007, grain: "x" });
  }
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    m.box([0.028, TALL - 0.03, 0.12], { at: [x * (w - 0.014), TALL / 2, z * (w - 0.06)], mat: "wood", color: [0.19, 0.108, 0.058], size: 0.13, bevel: 0.007, grain: "y" });
    m.box([0.12, TALL - 0.03, 0.028], { at: [x * (w - 0.06), TALL / 2, z * (w - 0.014)], mat: "wood", color: [0.19, 0.108, 0.058], size: 0.13, bevel: 0.007, grain: "y" });
  }
  return m;
}

/** What else is kept here. Each stands on 0 with its front towards -x. */
const STOCK: readonly ((m: Model) => Model)[] = [
  (m) => { // a framed crate
    const a: V3 = [0.19, 0.118, 0.068], b: V3 = [0.13, 0.078, 0.046];
    m.box([1.02, 0.94, 1.16], { at: [0, 0.47, 0], mat: "wood", color: a, size: 0.155, bevel: 0.01, grain: "z" });
    for (const y of [0.07, 0.87]) m.box([1.06, 0.13, 1.2], { at: [0, y, 0], mat: "wood", color: b, size: 0.14, bevel: 0, grain: "z" });
    for (const z of [-0.54, 0.54]) m.box([1.06, 0.7, 0.13], { at: [0, 0.47, z], mat: "wood", color: b, size: 0.14, bevel: 0, grain: "y" });
    m.box([0.03, 0.12, 1.1], { at: [-0.52, 0.47, 0], turn: [0.6, 0, 0], mat: "wood", color: b, size: 0.13, bevel: 0, grain: "z" });
    return m;
  },
  (m) => { // small boxes, one on top of the others
    ([[0, 0, -0.36, 0.66, 0.44, 0.6, 0.06], [-0.05, 0, 0.33, 0.7, 0.5, 0.62, -0.1], [0.04, 0.5, 0.2, 0.52, 0.36, 0.56, 0.2]] as const).forEach(([x, y, z, w, h, d, r], i) => m.group({ at: [x, y, z], turn: [0, r, 0] }, () => {
      m.box([w, h - 0.05, d], { at: [0, h / 2 - 0.025, 0], mat: "wood", color: [0.2 - i * 0.03, 0.125 - i * 0.02, 0.07], size: 0.12, bevel: 0.008, grain: "z" });
      m.box([w + 0.04, 0.05, d + 0.04], { at: [0, h - 0.025, 0], mat: "wood", color: OLD, size: 0.2, bevel: 0, grain: "z" });
      m.box([0.01, 0.12, 0.17], { at: [-w / 2 - 0.005, h * 0.5, 0.04], mat: "rock", color: [0.42, 0.36, 0.25], bevel: 0 });
    }));
    return m;
  },
  (m) => { // a barrel
    const r = (y: number) => 0.36 + 0.11 * Math.sin((y / 0.98) * Math.PI), hoop = [0.1, 0.27, 0.7, 0.87], at: number[][] = [[0, 0.03], [r(0) - 0.03, 0.03], [r(0), 0]];
    for (const y of [0.12, 0.3, 0.49, 0.68, 0.86, 0.98]) at.push([r(y), y]);
    m.lathe([...at, [r(0.98) - 0.03, 0.95], [0, 0.95]] as [number, number][], { mat: "wood", color: OLD, size: 0.11, sides: 14 });
    for (const y of hoop) m.lathe([[r(y) + 0.006, y], [r(y + 0.05) + 0.006, y + 0.05]], { mat: "iron", color: IRON, sides: 14 });
    return m;
  },
  (m) => { // two sacks leaning on each other
    for (const s of [-1, 1]) m.sheet((u, v) => {
      const a = u * Math.PI * 2, y = v, belly = Math.pow(Math.sin(Math.min(1, 0.16 + y * 0.96) * Math.PI), 0.55), tie = y > 0.86 ? 0.25 + Math.abs(y - 0.9) * 2.2 : 1, k = 0.36 * belly * Math.min(1, tie + (1 - smooth(0.7, 0.9, y))) * (1 + 0.05 * Math.sin(a * 5 + s));
      return [Math.cos(a) * k + s * 0.05, 0.86 * y * (0.94 + 0.05 * Math.sin(a * 2 + s)), Math.sin(a) * k * 0.95 + s * (0.33 - 0.12 * y)];
    }, 12, 9, { mat: "cloth", color: CLOTH, size: 0.02, flip: true });
    return m;
  },
  (m) => { // a trunk with iron bands
    m.box([0.8, 0.5, 1.14], { at: [0, 0.25, 0], mat: "wood", color: [0.12, 0.066, 0.04], size: 0.17, bevel: 0.012, grain: "z" });
    m.group({ at: [0, 0.5, -0.57], turn: [Math.PI / 2, 0, 0] }, () => m.lathe([[0.4, 0], [0.4, 1.14]], { from: Math.PI, to: Math.PI * 2, sides: 8, mat: "wood", color: [0.13, 0.072, 0.043], size: 0.14, scale: [1, 1, 0.62] }));
    for (const z of [-0.565, 0.565]) m.group({ at: [0, 0.5, z] }, () => m.slab(Array.from({ length: 9 }, (_, i) => [Math.cos((i / 8) * Math.PI) * 0.4, Math.sin((i / 8) * Math.PI) * 0.245] as const), 0.02, { mat: "wood", color: [0.11, 0.06, 0.036], size: 0.14, bevel: 0 }));
    for (const z of [-0.36, 0.36]) m.box([0.83, 0.52, 0.07], { at: [0, 0.26, z], mat: "iron", color: IRON, bevel: 0 });
    m.box([0.04, 0.16, 0.14], { at: [-0.41, 0.45, 0], mat: "iron", color: [0.12, 0.085, 0.04], bevel: 0.01 });
    return m;
  },
];

/** Asleep, nose under tail. It has seen many orders. */
function sleeper() {
  const m = new Model(), fur: V3 = [0.30, 0.17, 0.085], pale: V3 = [0.42, 0.33, 0.24];
  const ball = (at: V3, r: V3, color: V3) => m.sheet((u, v) => { const a = u * Math.PI * 2, b = v * Math.PI; return [at[0] + Math.cos(a) * Math.sin(b) * r[0], at[1] + Math.cos(b) * r[1], at[2] + Math.sin(a) * Math.sin(b) * r[2]]; }, 16, 10, { mat: "cloth", color, size: 0.02 });
  ball([0.02, 0.09, 0], [0.17, 0.105, 0.225], fur);
  ball([0.05, 0.1, 0.1], [0.13, 0.115, 0.12], fur);
  ball([-0.1, 0.085, -0.14], [0.078, 0.068, 0.075], fur);
  ball([-0.165, 0.065, -0.135], [0.035, 0.03, 0.036], pale);
  for (const z of [-0.18, -0.1]) m.lathe([[0.028, 0], [0.002, 0.06]], { at: [-0.085, 0.135, z], turn: [z < -0.14 ? -0.25 : 0.25, 0, 0.1], sides: 6, mat: "cloth", color: fur });
  m.tube([[0.06, 0.05, 0.21], [-0.06, 0.045, 0.2], [-0.15, 0.04, 0.12], [-0.19, 0.035, 0], [-0.2, 0.035, -0.07]], 0.028, { mat: "cloth", color: fur, sides: 8, round: true });
  return m;
}

/** A flat railway cart. x is the way it is pulled. */
const BED = 0.46;
function cart() {
  const m = new Model(), wood: V3 = [0.15, 0.092, 0.055];
  m.box([3.36, 0.08, 1.12], { at: [0, BED - 0.04, 0], mat: "wood", color: wood, size: 0.19, bevel: 0.012, grain: "x" });
  for (const z of [-0.5, 0.5]) m.box([3.4, 0.13, 0.08], { at: [0, BED - 0.13, z], mat: "wood", color: TAR, size: 0.14, bevel: 0.012 });
  for (const x of [-1.68, 1.68]) m.box([0.05, 0.07, 1.16], { at: [x, BED - 0.02, 0], mat: "iron", color: IRON, bevel: 0.008 });
  [-1.12, 1.12].forEach((x, k) => {
    m.group({ at: [x, 0.19, 0], turn: [Math.PI / 2, 0, 0] }, () => m.rod(0.025, 1.16, { at: [0, -0.58, 0], mat: "iron", color: IRON, sides: 6 }));
    for (const z of [-0.5, 0.5]) m.group({ at: [x, 0.19, z], turn: [Math.PI / 2, 0, 0] }, () => {
      m.lathe([[0.14, -0.035], [0.19, -0.035], [0.19, 0.035], [0.14, 0.035]], { mat: "iron", color: IRON, sides: 18, part: 3 + k });
      m.lathe([[0.05, -0.045], [0.05, 0.045]], { mat: "iron", color: IRON, sides: 8, part: 3 + k });
      for (let i = 0; i < 6; i++) m.group({ turn: [0, (i * Math.PI) / 3, 0] }, () => m.box([0.12, 0.03, 0.025], { at: [0.095, 0, 0], mat: "iron", color: IRON, bevel: 0, part: 3 + k }));
    });
  });
  // the bar it is pulled by ends where a hand hangs
  m.tube([[1.66, BED - 0.06, 0], [2.0, 0.5, 0], [2.62, 0.84, 0]], 0.022, { mat: "iron", color: IRON, sides: 6 });
  m.tube([[2.62, 0.84, -0.16], [2.62, 0.84, 0.16]], 0.024, { mat: "wood", color: OLD, sides: 6 });
  return m;
}

/** Hangs from its own top: the cord, a shade that is white inside, and the bulb. */
const DROP = ROOF - LAMP_Y;
function lampshade() {
  const m = new Model(), green: V3 = [0.035, 0.05, 0.042];
  m.tube([[0, 0, 0], [0, -DROP + 0.5, 0]], 0.012, { mat: "iron", color: [0.02, 0.02, 0.02], sides: 5 });
  m.lathe([[0.56, -DROP + 0.02], [0.5, -DROP + 0.12], [0.2, -DROP + 0.3], [0.075, -DROP + 0.38], [0.07, -DROP + 0.52], [0, -DROP + 0.54]], { mat: "paint", color: green, sides: 26 });
  m.lathe([[0.18, -DROP + 0.28], [0.48, -DROP + 0.1], [0.55, -DROP + 0.02]], { mat: "paint", color: [0.75, 0.72, 0.66], sides: 26, glow: 3 });
  m.lathe([[0, -DROP - 0.02], [0.07, -DROP + 0.01], [0.105, -DROP + 0.09], [0.08, -DROP + 0.18], [0.04, -DROP + 0.26]], { mat: "lamp", glow: 1, sides: 12 });
  return m;
}

/** Two bays of roof. */
function truss() {
  const m = new Model(), wide = 6.4, pitch = Math.atan2(4.4, wide), long = Math.hypot(4.4, wide) + 0.3;
  m.box([wide * 2, 0.36, 0.3], { at: [0, ROOF, 0], mat: "wood", color: TAR, size: 0.4, bevel: 0.03 });
  m.box([0.26, 4.2, 0.24], { at: [0, ROOF + 2.1, 0], mat: "wood", color: TAR, size: 0.3, bevel: 0.02 });
  for (const s of [-1, 1]) {
    m.box([long, 0.3, 0.26], { at: [s * wide / 2, ROOF + 2.2, 0], turn: [0, 0, -s * pitch], mat: "wood", color: TAR, size: 0.32, bevel: 0.02 });
    m.box([2.6, 0.2, 0.2], { at: [s * 1.7, ROOF + 1.05, 0], turn: [0, 0, s * 0.62], mat: "wood", color: TAR, size: 0.24, bevel: 0.02 });
    m.box([1.9, 0.22, 0.2], { at: [s * 4.55, ROOF - 0.72, 0], turn: [0, 0, s * 0.8], mat: "wood", color: TAR, size: 0.24, bevel: 0.02 });
    m.box([long, 0.06, 3.2], { at: [s * wide / 2, ROOF + 2.45, 0], turn: [0, 0, -s * pitch], mat: "wood", color: [0.05, 0.034, 0.024], size: 0.28, bevel: 0, grain: "x" });
    if (s < 0) {
      // a long strip of glass under the ridge, with snow on it
      m.box([1.5, 0.05, 3.2], { at: [-1.9, ROOF + 3.02, 0], turn: [0, 0, pitch], mat: "lamp", glow: 4, bevel: 0 });
      for (let i = 0; i < 4; i++) m.box([1.5, 0.08, 0.06], { at: [-1.88, ROOF + 2.98, -1.6 + i * 0.8], turn: [0, 0, pitch], mat: "wood", color: TAR, bevel: 0 });
    }
    for (const k of [0.3, 0.7]) m.box([0.16, 0.18, 3.2], { at: [s * wide * k, ROOF + 4.4 * (1 - k) - 0.02, 0], mat: "wood", color: TAR, size: 0.2, bevel: 0 });
  }
  return m;
}

/** The end of the house: the wall with the name, the gate, and what lies outside it. */
function front() {
  const m = new Model(), w = GATE.wide / 2, h = GATE.high, wall: V3 = [0.105, 0.066, 0.042], side = 9.5;
  for (const s of [-1, 1]) {
    m.box([side - w, 18, 0.3], { at: [s * (w + (side - w) / 2), 9, -0.15], mat: "wood", color: wall, size: 0.27, bevel: 0, grain: "y" });
    m.box([0.34, h + 0.5, 0.5], { at: [s * (w + 0.17), (h + 0.5) / 2, 0.02], mat: "wood", color: OLD, size: 0.36, bevel: 0.03 });
    m.box([0.3, 13, 0.3], { at: [s * 6.4, 6.5, 0.12], mat: "wood", color: TAR, size: 0.32, bevel: 0.03 });
    m.box([0.1, 18, FIRST + 1], { at: [s * side, 9, FIRST / 2], mat: "wood", color: wall, size: 0.27, bevel: 0, grain: "y" });
    // the ends of the two long shelves
    m.box([side - FACE - DEEP + 0.4, 18, 0.12], { at: [s * ((side + FACE + DEEP) / 2 + 0.1), 9, FIRST + 0.1], mat: "wood", color: wall, size: 0.27, bevel: 0, grain: "y" });
    m.box([DEEP + 0.16, 12.7, 0.1], { at: [s * (FACE + DEEP / 2 + 0.02), 6.35, FIRST - 0.02], mat: "wood", color: OLD, size: 0.25, bevel: 0.02, grain: "y" });
    // braces beside the gate
    m.box([3.9, 0.2, 0.16], { at: [s * 4.55, 2.6, 0.08], turn: [0, 0, s * 0.62], mat: "wood", color: TAR, size: 0.24, bevel: 0.02 });
    // the two halves of the gate, each on a rail behind the wall
    m.group({ at: [s * (w / 2), h / 2, -0.42] }, () => {
      const part = s < 0 ? 1 : 2, o = { part, mat: "wood" as const };
      m.box([w + 0.12, h + 0.2, 0.08], { ...o, color: [0.12, 0.074, 0.046], size: 0.22, bevel: 0, grain: "y" });
      for (const y of [-2.45, 0, 2.45]) m.box([w, 0.24, 0.07], { ...o, at: [0, y, 0.07], color: OLD, size: 0.25, bevel: 0.012 });
      for (const y of [-1.22, 1.22]) m.box([3.2, 0.2, 0.05], { ...o, at: [0, y, 0.06], turn: [0, 0, s * 0.78], color: OLD, size: 0.21, bevel: 0.012 });
      m.box([0.05, 0.5, 0.1], { part, mat: "iron", at: [-s * (w / 2 - 0.16), -1.4, 0.13], color: IRON, bevel: 0.01 });
    });
  }
  m.box([GATE.wide + 1.1, 0.46, 0.56], { at: [0, h + 0.23, 0.04], mat: "wood", color: OLD, size: 0.48, bevel: 0.04 });
  m.box([GATE.wide, 18 - h, 0.3], { at: [0, h + (18 - h) / 2, -0.15], mat: "wood", color: wall, size: 0.27, bevel: 0, grain: "y" });
  // the pigeonholes, in a frame of their own
  const cw = COLS * HOLE, ch = ROWS * HOLE;
  m.box([cw, ch, 0.02], { at: [0, NAME_Y, 0.17], mat: "glass", color: [0.16, 0.098, 0.056], bevel: 0 });
  m.box([cw, ch, 0.16], { at: [0, NAME_Y, 0.07], mat: "wood", color: TAR, bevel: 0 });
  for (const s of [-1, 1]) {
    m.box([cw + 0.5, 0.2, 0.36], { at: [0, NAME_Y + s * (ch / 2 + 0.1), 0.14], mat: "wood", color: OLD, size: 0.21, bevel: 0.025 });
    m.box([0.2, ch + 0.1, 0.32], { at: [s * (cw / 2 + 0.1), NAME_Y, 0.13], mat: "wood", color: OLD, size: 0.21, bevel: 0.025, grain: "y" });
  }
  // outside: a ledge with snow on it, and the first posts of a bridge
  m.sheet((u, v) => { const x = (u - 0.5) * 30, z = -0.3 - v * 4.9; return [x, -0.03 + 0.05 * Math.sin(x * 1.3) * v - smooth(0.93, 1, v) * 0.8, z]; }, 24, 8, { mat: "snow", color: [0.8, 0.84, 0.92], flip: true });
  for (const s of [-1, 1]) {
    m.rod(0.13, 1.6, { at: [s * 0.85, -0.1, -4.6], mat: "wood", color: TAR, size: 0.2, sides: 10 });
    m.tube(Array.from({ length: 12 }, (_, i): V3 => [s * 0.8, 1.35 - 2.3 * Math.sin((i / 11) * 1.2), -4.6 - i * 1.6]), 0.03, { mat: "cloth", color: CLOTH, sides: 5 });
  }
  for (let i = 0; i < 26; i++) m.box([1.35, 0.05, 0.24], { at: [0, -0.02 - 2.0 * Math.sin((i / 26) * 1.2), -5.1 - i * 0.62], mat: "wood", color: OLD, size: 0.3, bevel: 0 });
  m.box([19, 18, 0.2], { at: [0, 9, LAST + 1.6], mat: "wood", color: wall, size: 0.27, bevel: 0, grain: "y" });
  // a ladder on each side
  for (const [s, z] of [[-1, 33.6], [1, 11.9]] as const) m.group({ at: [s * (FACE - 0.62), 0, z], turn: [0, 0, -s * 0.085] }, () => {
    for (const d of [-0.24, 0.24]) m.box([0.05, 7.4, 0.07], { at: [0, 3.7, d], mat: "wood", color: OLD, size: 0.09, bevel: 0.01 });
    for (let i = 0; i < 20; i++) m.box([0.04, 0.04, 0.46], { at: [0, 0.35 + i * 0.36, 0], mat: "wood", color: OLD, size: 0.05, bevel: 0 });
  });
  return m;
}

// ---- floor ---------------------------------------------------------------------------------------------------------

/**
 * The polished floor is a real mirror: before it is drawn, the house is drawn once more, small, as seen from below the boards.
 * How far the mirrored thing is from the floor says how much the boards have blurred it.
 */
const FLOOR_VERT = /* glsl */ `
in vec3 position; uniform mat4 viewMatrix, projectionMatrix; out vec3 vP;
void main() { vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }
`;
const FLOOR_FRAG = /* glsl */ `
${COMMON}
${SKY}
${LIGHT}
${WOOD}
in vec3 vP; layout(location = 0) out vec4 o;
uniform vec3 cameraPosition; uniform sampler2D uMirror; uniform vec2 uRes; uniform float uMirrorOn; uniform vec4 uUnder[4];
/** It is dark right under a cart and round a pair of boots. */
float under(vec2 p) {
  float s = 0.;
  for (int i = 0; i < 4; i++) {
    vec4 u = uUnder[i]; if (u.z <= -9.) continue; vec2 q = p - u.xy; float c = cos(u.z), d = sin(u.z); q = vec2(c * q.x + d * q.y, -d * q.x + c * q.y);
    if (u.w > .5) { vec2 b = abs(q) - vec2(1.6, .46); s = max(s, .85 * smoothstep(.42, -.30, length(max(b, 0.)) + min(max(b.x, b.y), 0.))); }
    else s = max(s, .8 * exp(-dot(q, q) * 9.));
  }
  return 1. - s;
}
void main() {
  vec3 V = cameraPosition - vP; float dist = length(V); V /= dist;
  float px = length(vec2(length(dFdx(vP.xz)), length(dFdy(vP.xz)))) * .7, ao = 1., size = .30, col = floor(vP.x / size), z = vP.z / 4.2 + h11(col * 1.9) * 7., len = floor(z), one = h21(vec2(col, len) + 5.), near = smoothstep(.10, .02, px);
  vec3 w = boards(vec2(vP.z + one * 9., vP.x), size, 0., px, ao);
  float butt = smoothstep(.004 + px / 4.2, .0, min(fract(z), 1. - fract(z))) * near;
  float scuff = noise(vP.xz * vec2(1.3, .5)) * .6 + noise(vP.xz * vec2(5., 2.1) + 7.) * .4, trod = exp(-pow(abs(vP.x) / 2.1, 4.));
  vec3 albedo = vec3(.060, .043, .031) * mix(1., w.x, .7) * .72 * (.65 + .6 * one) * (1. - .7 * butt) * mix(1., 1.5, trod * scuff);
  float rough = mix(.05, .42, scuff * scuff) * mix(1., 1.3, trod);
  vec2 lean = (vec2(one, h11(one * 77.)) - .5) * vec2(.030, .012) * near + (vec2(noise(vP.xz * vec2(3., 1.1)), noise(vP.xz * vec2(2.7, 1.3) + 31.)) - .5) * .018;
  vec3 N = normalize(vec3(lean.x, 1., lean.y)), dif, spec; hall(vP, N, V, 1., .35, dif, spec);
  float shade = under(vP.xz);
  vec3 c = albedo * dif * shade * (1. - .6 * smoothstep(.0, -.35, ${FACE.toFixed(2)} - abs(vP.x)) * step(${FIRST.toFixed(2)}, vP.z));
  float nv = sat(V.y), fres = (.10 + .90 * pow(1. - nv, 3.1)) * (1. - .4 * butt) * (1. - .35 * rough) * mix(1., ao, .7);
  if (uMirrorOn > .5) {
    vec2 uv = gl_FragCoord.xy / uRes; uv.x = 1. - uv.x; uv += vec2(-lean.x, lean.y) * 1.1;
    float far = textureLod(uMirror, uv, 1.5).a, more = max(far - dist, 0.), spread = rough * more / max(far, .1) * uRes.y * .115;
    float lod = clamp(log2(1. + spread), 0., 6.); vec3 r = vec3(0.); float sum = 0.;
    // worn boards stretch every light towards you
    for (int i = -2; i <= 2; i++) { float k = exp(-float(i * i) * .45); r += min(textureLod(uMirror, uv + vec2(0., float(i) * spread * 1.6 / uRes.y), lod).rgb, vec3(12.)) * k; sum += k; }
    c += r / sum * fres * mix(.5, 1., shade);
  }
  o = vec4(haze(c, vP, dist), dist);
}
`;

// ---- threads -------------------------------------------------------------------------------------------------------

const THREAD_VERT = /* glsl */ `
in vec3 position; in vec4 aRun; in vec4 aWay;
uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition; uniform vec2 uPx; uniform vec4 uHand[2]; uniform vec3 uFrom[2];
out vec2 vRun; flat out float vWho; out float vSide; out float vWide;
void main() {
  int who = int(aRun.z + .5); vec3 p = position;
  // the first stretch hangs from the hand and moves with it
  p += (uHand[who].xyz - uFrom[who]) * exp(-aRun.x * 1.6);
  vec3 V = cameraPosition - p; float far = length(V); vec3 side = normalize(cross(aWay.xyz, V)); float w = max(.055, far * uPx.x * 5.);
  vWide = w; vSide = aRun.y; vRun = vec2(aRun.x, aRun.w); vWho = aRun.z;
  p += side * aRun.y * w + V / far * .05;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}
`;
const THREAD_FRAG = /* glsl */ `
${COMMON}
in vec2 vRun; flat in float vWho; in float vSide; in float vWide; layout(location = 0) out vec4 o;
uniform vec4 uHead[2]; uniform vec3 uThread[2]; uniform vec2 uLast; uniform float uTime;
void main() {
  int who = int(vWho + .5); vec4 h = uHead[who]; float run = h.x - vRun.x; if (run < 0. || h.y <= .001) discard;
  float x = abs(vSide), core = exp(-x * x * 90.), halo = exp(-x * 4.2) * (1. - x), tip = exp(-run * 2.2);
  float beat = .72 + .28 * sin(vRun.x * 2.6 - uTime * 3.4) + .5 * pow(.5 + .5 * sin(vRun.x * .75 - uTime * 2.2), 14.);
  // where the words are about the last box, the way to it steps back
  float quiet = mix(1., .10, h.w * (1. - smoothstep(uLast[who] - .5, uLast[who] + .1, vRun.x)));
  vec3 c = uThread[who]; o = vec4((mix(c, vec3(dot(c, vec3(.45))), .22) * core * 3.6 + c * halo * .8) * (beat + tip * 3.) * h.y * quiet, 0.);
}
`;

/** Corners of a place: 0 near the gate below, 1 the other side below, 2 above that, 3 above 0. */
const corner = ([j, l]: Cell, k: number, inset: number): V3 => [FACE - 0.07, top(l) + 0.005 + (k > 1 ? LEVEL - inset : inset), FIRST + BAY * j + (k === 1 || k === 2 ? BAY - inset : inset)];

/** The way a list runs: from a hand to the shelf, round every place on it, and from one to the next along the ledges. `marks` says how far it is to the end of each. */
function route(from: V3, stops: readonly { cell: Cell; enter: number; leave: number; way: 1 | -1 }[], inset: number) {
  const line: V3[] = [], marks: number[] = [], starts: number[] = [], first = corner(stops[0].cell, stops[0].enter, inset);
  let run = 0;
  const go = (p: V3) => {
    const last = line[line.length - 1];
    if (!last) { line.push(p); return; }
    const d = Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]);
    if (d < 1e-4) return;
    const n = Math.max(1, Math.ceil(d / 0.35));
    for (let i = 1; i <= n; i++) line.push([lerp(last[0], p[0], i / n), lerp(last[1], p[1], i / n), lerp(last[2], p[2], i / n)]);
    run += d;
  };
  for (let i = 0; i <= 14; i++) { const u = i / 14, e = u * u * (3 - 2 * u); go([lerp(from[0], first[0], u), lerp(from[1], first[1], e) + 0.55 * Math.sin(Math.PI * u) * (1 - u), lerp(from[2], first[2], u)]); }
  for (const { cell, enter, leave, way } of stops) {
    go(corner(cell, enter, inset));
    starts.push(run);
    for (let i = 1; i <= 4; i++) go(corner(cell, (enter + way * i + 8) % 4, inset));
    marks.push(run);
    for (let k = enter; k !== leave; ) { k = (k + way + 4) % 4; go(corner(cell, k, inset)); }
  }
  return { line, marks, starts, length: run };
}

export function createStocklaneStage(): Stage {
  const group = new THREE.Group(), floats = new THREE.Group();

  // ---- who goes where ----
  const trail = new Trail([[-0.7, 64], [-0.9, 46], [-0.8, 38], [0.2, 31], [1.55, 26], [1.95, 23], [2.1, 18], [2.2, 12], [2.15, 9.4], [-0.35, 4.9], [-0.9, 1.5], [-0.8, -3]]);
  const other = new Trail([[9, 3.2], [5.5, 3.6], [2.6, 5.6], [1.7, 9], [1.9, 13], [2.2, 17], [2.2, 24]]);
  /** How far along a trail a point with this z is. */
  const along = (tr: Trail, z: number) => { let a = 0, b = tr.length; const down = tr.at(0).z > tr.at(b).z; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (tr.at(m).z > z === down) a = m; else b = m; } return a; };
  const rest = (s: number) => Math.round(s / STEP) * STEP; // both boots on the floor
  const START = along(trail, 37.6), STAND = rest(along(trail, 24.3)), GONE = rest(along(trail, 4.6)), THERE = rest(along(other, 16.9)), CAME = THERE - 10.5, HITCH = 2.75;

  const ours = (t: number) => lerp(START, STAND, smooth(0.0, 0.2, t) * 0.75 + 0.25 * clamp01(t / 0.2)) + (GONE - STAND) * smooth(0.85, 0.985, t);
  const theirs = (t: number) => lerp(CAME, THERE, smooth(0.02, 0.2, t));
  const lift = (t: number) => smooth(0.185, 0.21, t) * (1 - smooth(0.355, 0.4, t)) * 0.95 + 0.25;
  const liftTheirs = (t: number) => 0.95 * smooth(0.185, 0.21, t) * (1 - smooth(0.65, 0.7, t)) + 0.2 * (1 - smooth(0.65, 0.7, t));

  /** Where the lantern hangs when they stand still with their arm up. */
  const hand = (tr: Trail, s: number, up: number): V3 => { const { x, z, fx, fz } = tr.at(s), a = 0.31 + up * 0.1, b = 0.335; return [x + fx * a - fz * b, 0.79 + up * 0.52, z + fz * a + fx * b]; };
  const FROM = [hand(trail, STAND, 0.95), hand(other, THERE, 0.95)] as const;
  const WAY = [
    route(FROM[0], [{ cell: OURS[0], enter: 1, leave: 2, way: 1 }, { cell: OURS[1], enter: 0, leave: 2, way: 1 }, { cell: OURS[2], enter: 1, leave: 0, way: -1 }, { cell: OURS[3], enter: 2, leave: 0, way: 1 }, { cell: OURS[4], enter: 2, leave: 2, way: 1 }], 0),
    route(FROM[1], [{ cell: THEIRS[0], enter: 0, leave: 3, way: -1 }, { cell: THEIRS[1], enter: 1, leave: 3, way: -1 }, { cell: THEIRS[2], enter: 0, leave: 1, way: 1 }, { cell: THEIRS[3], enter: 3, leave: 1, way: -1 }, { cell: THEIRS[4], enter: 3, leave: 3, way: -1 }], 0.05),
  ] as const;

  // ---- the story, as numbers ----
  /** How far each thread has got, and how bright it is. */
  const thread = (who: 0 | 1, t: number): readonly [number, number] => {
    const w = WAY[who], reach = smooth(0.206, 0.29, t) * 0.4 + 0.6 * clamp01((t - 0.206) / 0.084);
    if (who === 0) return [w.length * reach, 1 - 0.72 * smooth(0.39, 0.47, t) - 0.28 * smooth(0.74, 0.82, t)];
    // it draws back from the place that is taken, tries once more, gets halfway round and dies away
    const short = w.starts[4], half = lerp(short, w.length, 0.72);
    let far = w.length * reach;
    if (t > 0.38) far = lerp(w.length, short, smooth(0.38, 0.42, t));
    if (t > 0.575) far = lerp(short, half, smooth(0.575, 0.605, t));
    if (t > 0.62) far = lerp(half, short, smooth(0.62, 0.642, t));
    if (t > 0.65) far = lerp(short, 0, smooth(0.65, 0.695, t));
    const flicker = t > 0.598 && t < 0.642 ? 0.55 + 0.45 * Math.sin(t * 900) * Math.sin(t * 2311) : 1;
    return [far, flicker * (1 - 0.35 * smooth(0.38, 0.42, t) + 0.35 * smooth(0.55, 0.57, t)) * (1 - smooth(0.685, 0.7, t))];
  };
  const checked = (who: 0 | 1, i: number, t: number) => { const [far] = thread(who, Math.min(t, 0.36)), m = WAY[who].marks[i]; return smooth(m - 1.2, m + 0.05, far); };
  /** The held breath before it happens, and the moment it does. */
  const breath = (t: number) => 1 - 0.65 * smooth(0.35, 0.368, t), taken = (t: number) => smooth(0.374, 0.386, t);
  const litOurs = (i: number, t: number) => { const now = taken(t); return lerp(checked(0, i, t) * 0.3 * breath(t), 1 + 0.7 * bump((t - 0.374) / 0.07), now) * (1 - 0.35 * smooth(0.9, 1, t)); };
  const litTheirs = (i: number, t: number) => lerp(checked(1, i, t) * 0.3 * breath(t) * (1 - 0.5 * smooth(0.38, 0.42, t)), 0.95, smooth(0.545, 0.565, t)) * (1 - smooth(0.65, 0.664, t));
  const outOurs = (t: number) => heave(0.382, 0.455, t), outTheirs = (t: number) => smooth(0.55, 0.595, t) * (1 - Math.pow(smooth(0.648, 0.684, t), 1.4));

  /** The cart follows a little way behind whoever pulls it. */
  const cartAt = (tr: Trail, s: number) => { const a = tr.at(s - HITCH + 1.12), b = tr.at(s - HITCH - 1.12), x = a.x - b.x, z = a.z - b.z, l = Math.hypot(x, z); return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, fx: x / l, fz: z / l, turn: Math.atan2(z, x) }; };
  const SLOTS: readonly V3[] = [[-1.04, 0, 0], [0.0, 0, 0.01], [-0.5, TALL, 0.02], [0.55, TALL, -0.02], [1.04, 0, 0]];
  const ORDER = [0, 1, 3, 4, 2];
  const boxOurs = (i: number, t: number, time: number, s: number): { at: V3; turn: number; roll: number } => {
    const [j, l] = OURS[i], out = outOurs(t), z = bayZ(j), home = FACE + 0.14 + CRATE / 2, gather = smooth(0.47, 0.56, t), live = out * (1 - smooth(0.77, 0.8, t));
    let at: V3 = [lerp(home, home - 1.28, out) - gather * (0.25 + 0.2 * rnd(i, 5)), top(l) + out * 0.05 + Math.sin(time * 0.9 + i * 1.9) * 0.035 * live - gather * l * 0.1, z + gather * (24.4 - z) * 0.34];
    let turn = Math.sin(time * 0.5 + i * 2.2) * 0.05 * live + gather * (rnd(i, 9) - 0.5) * 0.3, roll = Math.sin(time * 0.7 + i) * 0.02 * live;
    const k = ORDER[i], e = smooth(0.762 + k * 0.009, 0.808 + k * 0.009, t);
    if (e > 0) {
      const c = cartAt(trail, s), [a, y, b] = SLOTS[i], land: V3 = [c.x + c.fx * a - c.fz * b, BED + y, c.z + c.fz * a + c.fx * b];
      at = [lerp(at[0], land[0], e), lerp(at[1], land[1], Math.pow(e, 1.5)) + Math.sin(Math.PI * e) * 0.35 * (1 - e), lerp(at[2], land[2], e)];
      turn = lerp(turn, c.turn + Math.PI + (rnd(i, 2) - 0.5) * 0.08, e);
      roll *= 1 - e;
    }
    return { at, turn, roll };
  };
  const boxTheirs = (i: number, t: number): V3 => { const [j, l] = THEIRS[i]; return [FACE + 0.14 + CRATE / 2 - outTheirs(t) * 0.62, top(l), bayZ(j)]; };

  /** The lamps run on one after another, faster and faster, each with a flicker. */
  const lampOn = (i: number, t: number, frame: Frame) => {
    const x = frame.pass < 0 ? lerp(0.42, 1, (frame.pass + 0.5) / 0.5) : 1, k = Math.max(0, 4 - i);
    // the one right above our person is on when we come in, then a held breath, then the others towards the gate
    const start = k === 0 ? 0.36 : 0.40 + 0.52 * Math.pow(k / 4, 0.62), u = (x - start) / 0.045;
    const flick = u <= 0 ? 0 : u >= 1 ? 1 : u < 0.25 ? 0.7 : u < 0.45 ? 0.1 : u < 0.6 ? 0.9 : u < 0.72 ? 0.35 : 1;
    return flick;
  };
  /** The lamps right above the viewer stay low at first: a dark frame, and something calm behind the words. */
  const front0 = (i: number, t: number) => 1 - 0.6 * smooth(40, 44, LAMP_Z(i)) * (1 - smooth(0.06, 0.16, t));
  const dim = (t: number) => 1 - 0.66 * smooth(0.15, 0.215, t) - 0.12 * smooth(0.35, 0.37, t) + 0.10 * smooth(0.74, 0.82, t) - 0.24 * smooth(0.85, 0.92, t);
  const open = (t: number) => heave(0.862, 0.93, t) * smooth(0.858, 0.87, t);

  // ---- things ----
  let row: THREE.Vector4[] = [], spots: THREE.Vector4[] = [], cols: THREE.Vector3[] = [], uniforms: Uniforms = {}, heads: THREE.Vector4[] = [], hands: THREE.Vector4[] = [];
  let hero: Kit, carts: Kit, lamps: Kit, floor: THREE.Mesh, glows: Glows, beams: Beams, dust: THREE.Points, counts: Sign[], pale: Walker;
  let mirror: THREE.WebGLRenderTarget | null = null, dull: THREE.Mesh[] = [], cat: Kit;
  const parts = Array.from({ length: PARTS }, () => new THREE.Matrix4()), twin = new THREE.PerspectiveCamera(), size = new THREE.Vector2();
  twin.matrixAutoUpdate = twin.matrixWorldAutoUpdate = false;
  const sky = new THREE.Color(), BLACK = new THREE.Color(0, 0, 0), FAR = 60, FLIP = new THREE.Matrix4().makeScale(-1, 1, 1), DOWN = new THREE.Matrix4().makeScale(1, -1, 1);

  /** Draws the house as the floor sees it. */
  const reflect = (renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, share: number) => {
    const target = renderer.getRenderTarget();
    if (target) size.set(target.width, target.height); else renderer.getDrawingBufferSize(size);
    const w = Math.max(2, Math.round(size.x * share)), h = Math.max(2, Math.round(size.y * share));
    if (!mirror || mirror.width !== w || mirror.height !== h) {
      mirror?.dispose();
      mirror = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: true, stencilBuffer: false, colorSpace: THREE.NoColorSpace });
      uniforms.uMirror.value = mirror.texture;
    }
    twin.matrixWorldInverse.multiplyMatrices(FLIP, camera.matrixWorldInverse).multiply(DOWN);
    twin.matrixWorld.copy(twin.matrixWorldInverse).invert();
    twin.projectionMatrix.copy(camera.projectionMatrix);
    twin.projectionMatrix.elements[8] *= -1;
    twin.userData.below = true;
    twin.projectionMatrixInverse.copy(twin.projectionMatrix).invert();
    // only the house and whoever is in it. The mountains and the sky are too far down to be seen in old boards
    const hidden = scene.children.filter((o) => o.visible && o !== group && !((o as THREE.Mesh).material as THREE.ShaderMaterial | undefined)?.uniforms?.uScarf);
    for (const o of hidden) o.visible = false;
    for (const o of dull) o.visible = false;
    floor.visible = false;
    renderer.setRenderTarget(mirror);
    const o = uniforms.uOpen.value as number, h0 = uniforms.uHorizon.value as THREE.Vector3, m0 = uniforms.uMoonCol.value as THREE.Vector3;
    // what shows between the roof and the ground is the bright air outside the gate
    sky.setRGB((h0.x * 1.6 + m0.x * 0.16) * o / FAR, (h0.y * 1.6 + m0.y * 0.16) * o / FAR, (h0.z * 1.6 + m0.z * 0.16) * o / FAR);
    // the fourth number is a distance here, and the renderer multiplies the other three by it
    renderer.setClearColor(sky, FAR);
    renderer.clear();
    renderer.setClearColor(BLACK, 0);
    renderer.render(scene, twin);
    renderer.setRenderTarget(target);
    for (const o of dull) o.visible = true;
    floor.visible = true;
    for (const o of hidden) o.visible = true;
  };

  // ---- cameras ----
  type Stops = readonly (readonly [number, Pose])[];
  const HOME: Stops = [
    [0, { pos: [0.55, 0.95, 45.8], look: [0.1, 4.1, 20], fov: 52, shift: [-0.34, 0] }],
    [0.08, { pos: [0.5, 1.0, 44.0], look: [0.1, 4.0, 20], fov: 51, shift: [-0.34, 0] }],
    [0.145, { pos: [-0.4, 1.4, 36.5], look: [0.2, 3.6, 20], fov: 50, shift: [-0.1, 0.02] }],
    [0.215, { pos: [-3.1, 1.8, 28.4], look: [3.7, 2.6, 20.0], fov: 54, shift: [0, 0.14] }],
    [0.305, { pos: [-3.65, 1.6, 25.2], look: [4.2, 2.4, 20.65], fov: 57, shift: [0, 0.19] }],
    [0.40, { pos: [-3.9, 1.35, 23.4], look: [4.2, 2.5, 21.1], fov: 57, shift: [0, 0.17] }],
    [0.53, { pos: [-3.95, 1.3, 22.7], look: [4.2, 2.5, 21.5], fov: 57, shift: [0, 0.17] }],
    [0.585, { pos: [-3.4, 1.4, 21.9], look: [4.4, 2.3, 18.7], fov: 55, shift: [0, 0.18] }],
    [0.65, { pos: [-3.2, 1.4, 21.7], look: [4.4, 2.25, 18.9], fov: 54, shift: [0, 0.18] }],
    [0.735, { pos: [-3.6, 1.4, 21.9], look: [4.3, 2.35, 19.9], fov: 56, shift: [0, 0.18] }],
    [0.80, { pos: [-3.8, 1.3, 25.0], look: [3.4, 1.9, 25.4], fov: 56, shift: [0, 0.2] }],
    [0.845, { pos: [-3.5, 1.4, 25.3], look: [3.4, 1.9, 25.3], fov: 55, shift: [0, 0.2] }],
  ];
  /** On a phone the lane is as tall as the screen, and the wall is looked at in halves: first where both meet, then ours, then theirs. */
  const TALL_HOME: Stops = [
    [0, { pos: [0.5, 1.5, 45.2], look: [-0.1, 4.0, 20], fov: 60, shift: [0, -0.3] }],
    [0.08, { pos: [0.4, 1.5, 43.6], look: [-0.1, 3.9, 20], fov: 60, shift: [0, -0.3] }],
    [0.145, { pos: [-0.4, 1.8, 36.5], look: [0.4, 3.2, 20], fov: 60, shift: [0, -0.1] }],
    [0.225, { pos: [-3.3, 3.0, 30.6], look: [3.6, 2.4, 20.6], fov: 60, shift: [0, 0.05] }],
    [0.34, { pos: [-3.6, 2.5, 28.2], look: [4.2, 2.35, 19.5], fov: 64, shift: [0, 0.08] }],
    [0.40, { pos: [-3.9, 1.7, 23.8], look: [4.2, 2.6, 22.4], fov: 66, shift: [0, 0.08] }],
    [0.53, { pos: [-3.95, 1.6, 23.4], look: [4.2, 2.5, 22.5], fov: 66, shift: [0, 0.08] }],
    [0.585, { pos: [-3.85, 1.6, 21.0], look: [4.3, 2.4, 18.35], fov: 72, shift: [0, 0.08] }],
    [0.66, { pos: [-3.85, 1.6, 20.9], look: [4.3, 2.4, 18.4], fov: 72, shift: [0, 0.08] }],
    [0.735, { pos: [-3.95, 1.6, 21.4], look: [4.2, 2.4, 19.6], fov: 70, shift: [0, 0.08] }],
    [0.80, { pos: [-3.9, 1.5, 25.4], look: [3.2, 1.8, 25.8], fov: 58, shift: [0, 0.08] }],
    [0.845, { pos: [-3.7, 1.5, 25.6], look: [3.2, 1.8, 25.6], fov: 58, shift: [0, 0.08] }],
  ];
  const END: Pose = { pos: [0, 2.2, 15], look: [0, 3.5, 0], fov: 48, shift: [0.26, 0] }, TALL_END: Pose = { pos: [0, 2.2, 15], look: [0, 4.0, 0], fov: 65, shift: [0, 0.28] };
  /** The shapes of the screens these were set up on. */
  const MADE = (portrait: boolean) => (portrait ? 0.54 : 1.6);
  const pose = (t: number, { portrait, aspect, view }: Frame): Pose => {
    const stops = portrait ? TALL_HOME : HOME;
    const made = widen(t <= 0.845 ? path(stops, t) : swing(stops[stops.length - 1][1], portrait ? TALL_END : END, smooth(0.845, 0.985, t), smooth(0.845, 0.95, t)), aspect, MADE(portrait));
    // on a tablet held upright the words stand beside the sign and not above it
    const aside = portrait ? 0.39 * smooth(840, 1000, view) * (1 - smooth(0.09, 0.15, t)) : 0;
    return aside ? { ...made, shift: [(made.shift?.[0] ?? 0) - aside, made.shift?.[1] ?? 0] } : made;
  };

  /** One shot for every chapter, [desktop, phone]. The words are on the right, or below. */
  const SHOTS: readonly (readonly [Pose, Pose])[] = [
    // the name
    [{ pos: [0, 2.3, 18.6], look: [0, 4.75, 0], fov: 43, shift: [-0.45, 0] }, { pos: [0, 2.4, 16.5], look: [0, 5.2, 0], fov: 60, shift: [0, 0.3] }],
    // two lists, one box
    [{ pos: [-3.7, 1.9, 27.4], look: [4.2, 2.2, 20.4], fov: 50, shift: [-0.42, 0.1] }, { pos: [-3.7, 2.8, 28.0], look: [4.0, 2.2, 20.6], fov: 58, shift: [0, 0.34] }],
    // along the ledges, from the far side: everything is looked at first
    [{ pos: [-0.6, 4.4, 19.0], look: [4.2, 3.8, 21.8], fov: 43, shift: [-0.36, -0.05] }, { pos: [-0.6, 4.2, 19.0], look: [4.2, 3.5, 21.9], fov: 58, shift: [0, 0.14] }],
    // whoever brings the list
    [{ pos: [-0.9, 1.7, 27.3], look: [2.5, 1.45, 23.9], fov: 38, shift: [-0.42, 0.04], focus: [4.6, 1.6, 0.35] }, { pos: [-0.9, 1.8, 27.6], look: [2.5, 1.35, 23.8], fov: 50, shift: [0, 0.34], focus: [4.6, 1.6, 0.35] }],
    // the last box, close
    [{ pos: [0.9, 1.7, 18.4], look: [4.0, 2.0, 20.9], fov: 40, shift: [-0.42, 0.04] }, { pos: [1.0, 1.6, 18.2], look: [4.0, 1.9, 20.9], fov: 50, shift: [0, 0.32] }],
    // both lists at once
    [{ pos: [-3.95, 1.4, 22.6], look: [4.2, 2.1, 20.5], fov: 58, shift: [-0.38, 0.14] }, { pos: [-3.95, 1.8, 22.4], look: [4.2, 2.1, 20.6], fov: 72, shift: [0, 0.32] }],
    // the words on the ledges
    [{ pos: [-0.5, 1.9, 19.2], look: [4.15, 1.72, 20.75], fov: 44, shift: [-0.42, 0.02] }, { pos: [-1.5, 1.9, 19.3], look: [4.15, 1.55, 20.7], fov: 54, shift: [0, 0.3] }],
    // out it goes, past us. The camera turns with them, and there is the gate
    [{ pos: [-1.3, 1.45, 12.8], look: [2.0, 1.25, 20.5], fov: 36, shift: [-0.54, 0.02] }, { pos: [-1.0, 1.5, 11.8], look: [1.5, 1.2, 20], fov: 50, shift: [0, 0.34] }],
    // the floor, the moon
    [{ pos: [-1.9, 0.42, 15], look: [0.7, 0.95, 4], fov: 39, shift: [-0.4, 0] }, { pos: [-1.2, 0.5, 15.5], look: [0.5, 1.1, 4], fov: 46, shift: [0, 0.34] }],
    // the whole end of the house, from up among the shelves
    [{ pos: [0, 4.6, 21.5], look: [0, 4.1, 0], fov: 44, shift: [-0.42, 0] }, { pos: [0, 4.6, 21], look: [0, 4.2, 0], fov: 52, shift: [0, 0.36] }],
  ];

  /** On its own page: which shot is on, and how much of it. What nobody is talking about does not shine behind the words. */
  let part = -1, tall = false;
  const during = (i: number) => (part < 0 ? 0 : 1 - smooth(0.2, 0.8, Math.abs(part - i)));

  return {
    id: "stocklane", bare: true, object: group, floats, trail,

    async load({ shared, quality, texture }) {
      const low = quality.tier === "low";
      row = Array.from({ length: LAMPS }, () => new THREE.Vector4()); spots = Array.from({ length: SPOTS }, () => new THREE.Vector4()); cols = Array.from({ length: SPOTS }, () => new THREE.Vector3());
      heads = [new THREE.Vector4(), new THREE.Vector4()]; hands = [new THREE.Vector4(), new THREE.Vector4()];
      uniforms = {
        ...shared, uRow: { value: row }, uSpot: { value: spots }, uSpotCol: { value: cols }, uPart: { value: parts }, uHoles: { value: letters() },
        uDim: { value: new THREE.Vector3() }, uCool: { value: new THREE.Vector3() }, uHaze: { value: new THREE.Vector3() }, uRowCol: { value: new THREE.Vector3() }, uOpen: { value: 0 }, uName: { value: 1 },
        uMirror: { value: null }, uMirrorOn: { value: 1 }, uUnder: { value: Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, -99, 0)) },
        uHead: { value: heads }, uHand: { value: hands }, uFrom: { value: FROM.map((p) => new THREE.Vector3(...p)) }, uThread: { value: [new THREE.Vector3(1, 0.40, 0.09), new THREE.Vector3(0.20, 0.50, 1)] }, uLast: { value: new THREE.Vector2(WAY[0].starts[4], WAY[1].starts[4]) }, uPx: { value: new THREE.Vector2(0.0006, 0) },
      };
      const material = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG, uniforms, side: THREE.DoubleSide });

      const house = new Kit(front(), material, 1, 110).set(0, { at: [0, 0, 0] });
      const roof = new Kit(truss(), material, 20, 60);
      for (let i = 0; i < 20; i++) roof.set(i, { at: [0, 0, 1.4 + i * 3.2], warm: 1 });
      const make = () => (low ? new Plain() : new Model());
      // the left side ends behind the first camera; the right side is once looked along to its far end
      const LEFT = 26, shelves = new Kit(shelf(make()), material, BAYS + LEFT, 110);
      for (let i = 0; i < BAYS + LEFT; i++) { const right = i < BAYS, j = right ? i : i - BAYS; shelves.set(i, { at: [(right ? 1 : -1) * FACE, 0, bayZ(j)], turn: right ? 0 : Math.PI, seed: 0.1 + rnd(j * 2 + (right ? 1 : 0), 4) * 0.8 }); }
      shelves.thin([BAYS, BAYS + LEFT, BAYS, BAYS + LEFT]);

      // the stock. What is on a list keeps its place, and the last box of its kind has nothing else beside it
      const listed = new Set([...OURS, ...THEIRS].map(([j, l]) => `${j}:${l}`)), plan: Put[][] = STOCK.map(() => []);
      for (const s of [-1, 1]) for (let j = 0; j < BAYS; j++) for (let l = 0; l < LEVELS; l++) {
        if (s > 0 && listed.has(`${j}:${l}`)) continue;
        if (l === 0 && j === 8 && s > 0) { plan[4].push({ at: [FACE + 0.7, top(0), bayZ(8)], seed: 0.14, scale: 1, painted: 1 }); continue; } // what is still there, and somebody asleep on it
        if ((l > 5 && (j + l) % 2) || (low && (l > 6 || (l > 3 && (j + l) % 2) || (s < 0 && l > 0 && (j + l) % 2))) || (j > 25 && (s < 0 || l > 4))) continue; // nobody ever looks there
        const r = rnd(j * 3.1 + l * 17.7, s + 2), kind = r < 0.38 ? 0 : r < 0.56 ? 1 : r < 0.68 ? 2 : r < 0.8 ? 3 : r < 0.9 ? 4 : -1;
        if (kind < 0) continue;
        const a = rnd(j + l * 41, s + 9), b = rnd(j * 7 + l, s + 5);
        plan[kind].push({ at: [s * (FACE + 0.68 + a * 0.12), top(l), bayZ(j) + (b - 0.5) * 0.14], turn: (s > 0 ? 0 : Math.PI) + (a - 0.5) * 0.22, scale: 0.9 + 0.12 * b, seed: 0.05 + a * 0.9, painted: 1 });
      }
      // some of it waits at the end of the lane, on both sides of the gate
      ([[0, -5.6, 0, 2.2, 0.3], [0, -6.9, 0, 2.6, -0.1], [0, -6.2, 0.95, 2.4, 0.5], [2, -4.4, 0, 1.5, 0], [2, 4.6, 0, 1.6, 1], [2, 5.7, 0, 1.3, 2], [0, 7.2, 0, 2.6, 1.7], [4, 6.4, 0, 3.6, 1.4], [3, -5.2, 0, 4.2, 0.6]] as const).forEach(([k, x, y, z, turn], i) => plan[k].push({ at: [x, y, z], turn, seed: 0.1 + i * 0.09, painted: 1 }));
      const stock = plan.map((list, k) => {
        // old boards show nothing of what stands high up, so the mirror leaves that out
        const line = top(low ? 2 : 3) - 0.1, rank = (p: Put) => (p.at[1] < line ? 0 : 2) + (p.at[0] > 0 || p.at[2] < 5 ? 0 : 1), upTo = (n: number) => list.filter((p) => rank(p) <= n).length;
        list.sort((a, b) => rank(a) - rank(b));
        const kit = new Kit(STOCK[k](make()), material, Math.max(1, list.length), 32);
        list.forEach((p, i) => kit.set(i, p));
        kit.thin([upTo(0), upTo(1), upTo(2), list.length]);
        return kit;
      });

      hero = new Kit(crate(), material, 9, 60);
      carts = new Kit(cart(), material, 2, 60);
      lamps = new Kit(lampshade(), material, LAMPS, 60);

      const plane = new THREE.BufferGeometry();
      plane.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-9.5, 0, -0.3, 9.5, 0, -0.3, -9.5, 0, 66, 9.5, 0, 66]), 3));
      plane.setIndex([0, 2, 1, 1, 2, 3]);
      floor = new THREE.Mesh(plane, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FLOOR_VERT, fragmentShader: FLOOR_FRAG, uniforms, side: THREE.DoubleSide }));
      floor.frustumCulled = false;
      floor.onBeforeRender = (renderer, scene, camera) => reflect(renderer, scene, camera, low ? 0.34 : 0.5);

      // the threads lie in the world itself, so that ledges hide them and the floor shows them. They leave the distance of what is behind them alone
      const pos: number[] = [], runs: number[] = [], ways: number[] = [], index: number[] = [], a = new THREE.Vector3(), b = new THREE.Vector3();
      WAY.forEach(({ line }, who) => {
        let run = 0;
        line.forEach((p, i) => {
          a.fromArray(line[Math.max(0, i - 1)]); b.fromArray(line[Math.min(line.length - 1, i + 1)]);
          if (i) run += Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1], p[2] - line[i - 1][2]);
          b.sub(a).normalize();
          const first = pos.length / 3;
          for (const s of [-1, 1]) { pos.push(...p); runs.push(run, s, who, 0); ways.push(b.x, b.y, b.z, 0); }
          if (i) index.push(first - 2, first - 1, first, first - 1, first + 1, first);
        });
      });
      const strip = new THREE.BufferGeometry();
      strip.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); strip.setAttribute("aRun", new THREE.Float32BufferAttribute(runs, 4)); strip.setAttribute("aWay", new THREE.Float32BufferAttribute(ways, 4));
      strip.setIndex(index);
      const threads = new THREE.Mesh(strip, new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3, vertexShader: THREAD_VERT, fragmentShader: THREAD_FRAG, uniforms, side: THREE.DoubleSide, transparent: true, depthWrite: false,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      }));
      threads.frustumCulled = false;
      threads.renderOrder = 20;

      // the other one: the same coat, a pale lantern, and no red scarf
      pale = new Walker(shared);
      pale.uniforms.uLanternCol = { value: new THREE.Vector3() };
      pale.uniforms.uMoonDir = { value: new THREE.Vector3(0.62, 0.55, 0.3).normalize() };
      pale.uniforms.uMoonCol = { value: new THREE.Vector3() };
      pale.uniforms.uAmbient = { value: new THREE.Vector3() };
      const skin = pale.mesh.material as THREE.RawShaderMaterial;
      skin.fragmentShader = skin.fragmentShader.replace("vec3(.560, .085, .045)", "vec3(.16, .20, .26)");

      cat = new Kit(sleeper(), material, 1, 40);
      dull = [roof.mesh, cat.mesh];
      group.add(cat.mesh, house.mesh, roof.mesh, shelves.mesh, ...stock.map((k) => k.mesh), hero.mesh, carts.mesh, lamps.mesh, floor, threads, pale.mesh);

      // ---- in the air ----
      beams = new Beams(LAMPS + 8, shared);
      glows = new Glows(LAMPS + 3, shared);
      const words = await texture("words-stocklane.webp");
      // where the last box was, the shelf now says what the app says
      counts = (["on hand 1", "reserved 1", "available 0"] as const).map((text, i) => new Sign(words, "stocklane", text, shared, { tint: i === 1 ? WARM : [0.62, 0.72, 0.88], halo: 0.7 })
        .place([FACE - 0.42, top(CONTESTED[1]) + 0.93 - i * 0.33, bayZ(CONTESTED[0]) - 0.66], [0, 0, 1], [0, 1, 0], 0.135));

      const n = low ? 700 : 1600, snow = low ? 160 : 320, seeds = new Float32Array((n + snow) * 4);
      for (let i = 0; i < n + snow; i++) seeds.set([rnd(i, 1), rnd(i, 2), rnd(i, 3), i < n ? 0 : 1], i * 4);
      const specks = new THREE.BufferGeometry();
      specks.setAttribute("position", new THREE.BufferAttribute(new Float32Array((n + snow) * 3), 3));
      specks.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
      dust = new THREE.Points(specks, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: DUST_VERT, fragmentShader: DUST_FRAG, uniforms, ...OVER }));
      dust.frustumCulled = false;
      dust.renderOrder = 15;
      floats.add(beams.mesh, glows.mesh, ...counts.map((sign) => sign.mesh), dust);
    },

    walker: (t): Steps => ({ s: ours(t), raise: lift(t), power: 0.8, glow: 0.06 }),

    pose(t, frame) {
      part = -1;
      return pose(t, frame);
    },

    view(k, _t, { portrait, aspect }) {
      part = k;
      tall = portrait;
      const at = (i: number) => widen(SHOTS[Math.min(i, SHOTS.length - 1)][portrait ? 1 : 0], aspect, MADE(portrait));
      const i = Math.floor(k), x = k - i;
      return x < 1e-4 ? at(i) : swing(at(i), at(i + 1), x, x);
    },

    air(t): Partial<Air> {
      // the lamps overhead are the moon for whoever walks under them. When the gate opens the real one takes over
      const night = smooth(0.868, 0.905, t), turned = smooth(0.845, 0.866, t), k = dim(t), near = smooth(0.37, 0.4, t) * (1 - smooth(0.82, 0.86, t));
      const mix = (a: V3, b: V3): V3 => [lerp(a[0], b[0], night), lerp(a[1], b[1], night), lerp(a[2], b[2], night)];
      return {
        moonAz: lerp(lerp(24, 8, near), -3.5, turned), moonEl: lerp(lerp(62, 24, near), 10.4, turned), moonPower: lerp(0.25 + 0.7 * k + 0.6 * near, 1.15, night), moonSize: 1.8,
        moonTint: mix(LAMP, [0.78, 0.88, 1]), zenith: mix([0.002, 0.002, 0.002], [0.0075, 0.016, 0.04]), horizon: mix([0.02, 0.013, 0.008], [0.034, 0.058, 0.1]),
        ambient: mix([0.045 + 0.05 * k, 0.034 + 0.032 * k, 0.03 + 0.016 * k], [0.03, 0.035, 0.05]), glow: night, stars: night,
        fog: 0.004, dust: 0, snow: 0, halo: 0, ring: 0, hand: 0, ink: [1.04, 0.99, 0.93], contrast: 0.44,
      };
    },

    update(t, frame) {
      const { time } = frame, u = uniforms, k = dim(t), walking = frame.pass < 0 ? frame.pass * 7 : 0, s = ours(t) + walking;

      // lamps: they hang on long cords, and coming on sets them swinging
      const kick = 0.008 + 0.05 * Math.min(1, -Math.min(frame.pass, 0) * 3);
      let lit = 0;
      for (let i = 0; i < LAMPS; i++) {
        const on = lampOn(i, t, frame) * front0(i, t) * (0.96 + 0.04 * Math.sin(time * 1.3 + i * 5)), z = LAMP_Z(i), a = Math.sin(time * 1.1 + i * 1.7) * kick, b = Math.sin(time * 0.83 + i * 2.9) * kick * 0.8, x = Math.sin(a) * DROP, dz = Math.sin(b) * DROP;
        lit += on / LAMPS;
        lamps.set(i, { at: [0, ROOF, z], pitch: a, roll: b, warm: on * (0.35 + 0.65 * k), seed: 0 });
        row[i].set(x, LAMP_Y, z + dz, on * k);
        beams.set(i, [x, LAMP_Y - 0.02, z + dz], [x * 0.6, 0.1, z + dz * 0.6], 0.42, 3.3, [LAMP[0] * 0.62 * on * k, LAMP[1] * 0.62 * on * k, LAMP[2] * 0.62 * on * k], 0.75);
        glows.set(i, [x, LAMP_Y - 0.05, z + dz], 0.1, [LAMP[0] * on * (0.25 + 0.5 * k), LAMP[1] * on * (0.25 + 0.5 * k), LAMP[2] * on * (0.25 + 0.5 * k)], 14);
      }
      (u.uRowCol.value as THREE.Vector3).fromArray(LAMP);
      (u.uDim.value as THREE.Vector3).set(0.074, 0.074, 0.084).multiplyScalar(lit);
      (u.uCool.value as THREE.Vector3).set(0.05, 0.078, 0.13).multiplyScalar(lit);
      (u.uHaze.value as THREE.Vector3).set(0.13, 0.078, 0.04).multiplyScalar(lit * (0.25 + 0.75 * k));
      u.uName.value = smooth(-0.1, -0.02, frame.pass) * (1 - 0.55 * smooth(0.18, 0.24, t) + 0.25 * smooth(0.86, 0.92, t)) * (1 - (tall ? 0.8 : 0) * during(9));

      // the gate slides open
      const gap = open(t) * (GATE.wide / 2 + 0.05);
      u.uOpen.value = Math.min(1, open(t));
      parts[1].makeTranslation(-gap, 0, 0);
      parts[2].makeTranslation(gap, 0, 0);

      // the boxes, and the light they give
      const quiet = 1 - 0.88 * Math.max(tall ? 0 : during(6), during(8));
      OURS.forEach((_, i) => {
        const b = boxOurs(i, t, time, s), w = litOurs(i, t) * quiet, c = i === 4 ? checked(1, 4, t) * 0.3 * breath(t) * (1 - taken(t)) : 0;
        hero.set(i, { ...b, warm: w, pale: c, seed: 0.31 + i * 0.13 });
        spots[i].set(b.at[0], b.at[1] + TALL / 2, b.at[2], (w + c) * 1.5);
        cols[i].set(lerp(PALE[0], WARM[0], w / (w + c + 1e-4)), lerp(PALE[1], WARM[1], w / (w + c + 1e-4)), lerp(PALE[2], WARM[2], w / (w + c + 1e-4)));
      });
      for (let i = 0; i < 4; i++) {
        const at = boxTheirs(i, t), w = litTheirs(i, t);
        hero.set(5 + i, { at, pale: w, seed: 0.22 + i * 0.17 });
        spots[5 + i].set(at[0], at[1] + TALL / 2, at[2], w * 1.3);
        cols[5 + i].fromArray(PALE);
      }

      cat.set(0, { at: [FACE + 0.66, top(0) + 0.735, bayZ(8) + 0.16], turn: 0.25, scale: 1.12 + 0.012 * Math.sin(time * 1.4) });

      // carts
      const load = ORDER.reduce((sum, k) => sum + bump((t - 0.806 - k * 0.009) / 0.014), 0), cs = theirs(t), a = cartAt(trail, s), b = cartAt(other, cs);
      carts.set(0, { at: [a.x, -0.02 * load, a.z], turn: a.turn, roll: 0.012 * load, seed: 0.4 });
      // whoever leaves with nothing leaves while nobody is looking
      carts.set(1, { at: [b.x, 0, b.z], turn: b.turn, seed: 0.55, scale: t < 0.805 ? 1 : 0 });
      const below = u.uUnder.value as THREE.Vector4[], me = trail.at(s), they = other.at(cs), here = t < 0.805;
      below[0].set(a.x, a.z, a.turn, 1); below[1].set(b.x, b.z, here ? b.turn : -99, 1); below[2].set(me.x, me.z, 0, 0); below[3].set(they.x, they.z, here ? 0 : -99, 0);
      [-1.12, 1.12].forEach((x, i) => { parts[3 + i].makeRotationZ(-s / 0.19).setPosition(0, 0, 0); const c = Math.cos(-s / 0.19), d = Math.sin(-s / 0.19); parts[3 + i].setPosition(x - (c * x - d * 0.19), 0.19 - (d * x + c * 0.19), 0); });

      // the other one
      const up = 1 - 0.85 * smooth(0.65, 0.72, t), there = 1 - smooth(0.79, 0.81, t);
      pale.set(other, { s: cs, raise: liftTheirs(t), on: there }, time, new THREE.Vector2(0.4, 0.2), 0.05, (x, z) => -ground(x, z));
      (pale.uniforms.uLanternCol.value as THREE.Vector3).set(1.1, 1.9, 2.9).multiplyScalar(0.9 * up * lit);
      (pale.uniforms.uMoonCol.value as THREE.Vector3).set(0.30, 0.38, 0.5).multiplyScalar(lit * (0.35 + 0.65 * k + 0.5 * outTheirs(t)));
      (pale.uniforms.uAmbient.value as THREE.Vector3).set(0.045, 0.055, 0.075).multiplyScalar(lit);
      spots[11].set(pale.lantern.x, pale.lantern.y, pale.lantern.z, 0.9 * up * there * lit);
      cols[11].fromArray(PALE);
      glows.set(LAMPS, pale.lantern.toArray(), 0.06, [PALE[0] * 1.3 * up * there * lit, PALE[1] * 1.3 * up * there * lit, PALE[2] * 1.3 * up * there * lit], 16);

      // the threads, and a small light that runs ahead of each
      for (const who of [0, 1] as const) {
        const [far, power] = thread(who, t), { line, length } = WAY[who];
        heads[who].set(far, power, length, tall ? 0 : during(4));
        // points on the line are not evenly spaced, so walk to the right one
        let run = 0, n = 1;
        for (; n < line.length - 1; n++) { const d = Math.hypot(line[n][0] - line[n - 1][0], line[n][1] - line[n - 1][1], line[n][2] - line[n - 1][2]); if (run + d >= far) break; run += d; }
        const p = line[Math.min(n, line.length - 1)], moving = who === 0 ? bump((t - 0.206) / 0.095) : Math.max(bump((t - 0.206) / 0.095), bump((t - 0.57) / 0.08), bump((t - 0.648) / 0.05));
        const w = Math.min(1, moving * 3) * power;
        spots[9 + who].set(p[0] - 0.1, p[1], p[2], w * 0.35);
        cols[9 + who].fromArray(who ? PALE : WARM);
        const c = who ? PALE : WARM;
        glows.set(LAMPS + 1 + who, [p[0] - 0.05, p[1], p[2]], 0.035, [c[0] * w, c[1] * w, c[2] * w], 14);
      }
      const h = trail.at(s), arm = lift(t), A = 0.31 + arm * 0.1;
      hands[0].set(h.x + h.fx * A - h.fz * 0.335, 0.79 + arm * 0.52, h.z + h.fz * A + h.fx * 0.335, 0);
      hands[1].set(pale.lantern.x, pale.lantern.y, pale.lantern.z, 0);

      // one line after another as soon as the box has left. When the second order asks for it, the last line answers
      const answer = Math.max(bump((t - 0.59) / 0.05), 0.6 * smooth(0.64, 0.66, t) * (1 - smooth(0.74, 0.8, t)));
      counts.forEach((sign, i) => sign.show(smooth(0.55 + i * 0.012, 0.575 + i * 0.012, t), (i === 1 ? 1.2 : 0.95 + (i === 2 ? 1.5 * answer : 0)) * smooth(0.55 + i * 0.012, 0.56 + i * 0.012, t) * (1 - smooth(0.845, 0.866, t))));
      // night comes in through the roof: thin, cold, far above everybody
      for (let i = 0; i < 8; i++) { const z = 5.4 + (i + 1) * 6.4; beams.set(LAMPS + i, [-1.9, ROOF + 2.9, z], [3.6, 5.2, z - 1.6], 0.55, 1.1, [0.11 * lit, 0.17 * lit, 0.27 * lit], 0.45); }
      // and enough light to see what is still there
      spots[12].set(FACE - 0.02, top(0) + 1.02, bayZ(8) - 0.2, 0.08 * lit + 0.42 * smooth(0.765, 0.8, t));
      cols[12].set(0.95, 0.82, 0.62);
      return false;
    },
  };
}

// ---- dust ----------------------------------------------------------------------------------------------------------

/** Golden dust that shows wherever light falls, and a few flakes that the wind brings in when the gate opens. */
const DUST_VERT = /* glsl */ `
${COMMON}
${SKY}
${LIGHT}
in vec3 position; in vec4 aSeed;
uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition; uniform float uTime; uniform vec2 uRes;
out vec3 vCol; out float vFar;
void main() {
  vec3 r = aSeed.xyz, p, dif, spec; float size = .006, keep = 1.;
  if (aSeed.w < .5) {
    float L = 26., z = r.z * L + uTime * .03 * (r.x - .5);
    p = vec3((r.x - .5) * 8.2 + sin(uTime * .21 + r.y * 40.) * .25, mod(r.y * 8. - uTime * (.02 + .03 * r.z), 8.), cameraPosition.z + 3. - L + mod(z - cameraPosition.z, L));
    p.x += sin(uTime * .13 + r.z * 50.) * .2; size = mix(.0035, .009, r.x * r.y);
  } else {
    float a = fract(r.z + uTime * mix(.05, .10, r.x)); p = vec3((r.x - .5) * 4.6 + sin(uTime * .8 + r.y * 30.) * .35 * a, (.2 + r.y * 5.2) * (1. - a * .75) + .05 * sin(uTime * 2. + r.x * 40.), -2.5 + a * 15.);
    size = mix(.012, .024, r.y); keep = uOpen * (1. - smoothstep(.6, 1., a)) * step(abs(p.x), 2.5 * uOpen + max(p.z, 0.) * .1);
  }
  vec3 V = cameraPosition - p; float far = length(V); V /= far;
  hall(p, V, V, 1., .1, dif, spec);
  vCol = dif * (aSeed.w < .5 ? .9 : .8) * keep * smoothstep(.3, 1.2, far); vFar = far;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
  float d = size * projectionMatrix[1][1] * uRes.y / far; gl_PointSize = max(d, 1.3); vCol *= min(1., d * d / 1.7);
}
`;
const DUST_FRAG = /* glsl */ `
${COMMON}
${AIR}
in vec3 vCol; in float vFar; layout(location = 0) out vec4 o;
void main() { vec2 q = gl_PointCoord * 2. - 1.; float r = dot(q, q); if (r > 1. || hidden(vFar)) discard; o = vec4(vCol * (1. - r), 0.); }
`;
