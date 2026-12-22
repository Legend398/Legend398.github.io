import * as THREE from "three";
import { COMMON, SKY } from "../glsl";
import { ground } from "../land";
import { UNGRADE } from "../photo";
import { FOG } from "../terrain";
import { STEP, Trail } from "../trail";
import { Trees, treeShadows, type Tree } from "../trees";
import type { Air, Frame, Lamp, Pose, Stage, StageContext, Steps, V3 } from "../types";
import { NIGHT, clamp01, lerp, mix3, path, smooth } from "../types";

type Point = readonly [number, number];

// ---- where things are ----------------------------------------------------------------------------------------------

/** The front wall stands at z = WALL and looks at the camera. The window is centred on x = 0, which puts it near the right-hand corner. */
const WALL = -2;
/** Everything built is measured from the snow in front of the window. */
const FLOOR = ground(0, WALL + 0.8);
const HUT = { left: -3.25, right: 1.12, deep: 3.2, eave: FLOOR + 2.02, out: 0.5, pitch: 0.84 };
/** The glass, and how far in front of it the camera is when the film goes on indoors. */
const PANE = { x: 0, y: FLOOR + 1.39, z: WALL - 0.03, w: 0.8, h: 0.872 }, CLOSE = { wide: 2.2, tall: 2.4 };
/** pane.webp is the room behind it, drawn from right in front of the glass: how much it shows to each side and up, and how far away its back wall is. */
const INSIDE = { x: 1.19, y: 0.65, deep: 4.3, from: 0.15 };
const HOOK: V3 = [0.65, FLOOR + 1.72, WALL + 0.17];
/** The lantern hangs this far below its hook. */
const DROP = 0.25;
const STACK: V3 = [-2.0, FLOOR + 4.72, WALL - 1.15];

/** Into the wind, blind. Then there is a light, and the path turns towards it, round the corner and in at the door. */
const WAY = new Trail([[6.4, 12.2], [3.4, 9.2], [1.95, 7.75], [1.05, 6.6], [0.68, 5.4], [0.7, 4.0], [0.86, 2.3], [1.04, 0.6], [1.26, -1.0], [1.6, -2.45], [1.56, -3.35], [0.95, -3.85], [-0.4, -3.95]]);

/** Distance along the way at its closest approach to a point. */
const along = ([x, z]: Point) => {
  let best = 0, near = 1e9;
  for (let s = 0; s < WAY.length; s += 0.02) { const p = WAY.at(s), d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < near) { near = d; best = s; } }
  return best;
};
const START = along([3.4, 9.2]), SEEN = along([0.7, 5.6]), HOME = WAY.length;

const TREES: readonly Tree[] = [
  { x: -5.9, z: -4.9, height: 8.8 }, { x: -4.6, z: -8.6, height: 10.8, width: 0.9 }, { x: -8.3, z: -2.2, height: 9.6 }, { x: -10.2, z: -7.4, height: 12 }, { x: -7.4, z: 2.6, height: 7.8 },
  { x: 4.7, z: -5.4, height: 7.4 }, { x: 6.5, z: -8.4, height: 11.2 }, { x: 7.6, z: -3.1, height: 9.4, width: 0.92 }, { x: 10.6, z: -5.8, height: 11.4 }, { x: 7.9, z: 2.9, height: 8.2 },
  { x: 0.2, z: -17.5, height: 10.9 }, { x: 1.75, z: -15.2, height: 8.3 }, { x: 3.8, z: -18.8, height: 10.6 }, { x: -7.2, z: -14.5, height: 12 }, { x: -13.5, z: -12.5, height: 12.5 },
  { x: 9.2, z: -14.6, height: 12 }, { x: 14.2, z: -10.5, height: 12.4 }, { x: -14.8, z: -4, height: 11 }, { x: 15.2, z: -2.6, height: 10.6 },
];

// ---- the snow ------------------------------------------------------------------------------------------------------

/** The storm has packed a drift against the wall, nearly up to the sill, and left the corner by the door clear. Same sums in both languages. */
const drift = (x: number, z: number) => {
  const d = z - WALL, front = Math.pow(1 - clamp01(d / 2.8), 2.2), side = smooth(2.15, 0.0, x) * smooth(-5.2, -2.8, x);
  return (0.72 + 0.05 * Math.sin(x * 1.9 + 0.6)) * front * side * smooth(-3.4, -1.6, d);
};
const RELIEF = /* glsl */ `
uniform vec4 uSpill;   // the window's light on the snow, how much of the moon is out to throw shadows, how far the door is open, how far the light reaches
float drift(vec2 p) {
  float d = p.y - (${WALL.toFixed(2)}), front = pow(1. - sat(d / 2.8), 2.2), side = smoothstep(2.15, .0, p.x) * smoothstep(-5.2, -2.8, p.x);
  return (.72 + .05 * sin(p.x * 1.9 + .6)) * front * side * smoothstep(-3.4, -1.6, d);
}
vec4 relief(vec2 p) {
  float d = p.y - (${WALL.toFixed(2)}), h = drift(p);
  // what slid off the roof lies in a row under the eave
  float row = exp(-pow((d - .62) / .20, 2.)) * smoothstep(-3.9, -3.2, p.x) * smoothstep(1.3, .5, p.x);
  h += row * (.02 + .07 * noise(p * vec2(2.7, 4.1) + 3.) * noise(p * vec2(6.1, 5.) + 9.));
  // the window is a soft, near source: brightest a step out from the wall, then spreading and fading
  float wide = .34 + .34 * d, soft = .26 + .42 * d;
  float near = d > 0. ? .19 * d / pow(d * d + .40, 2.) : 0., far = smoothstep(0., .8, d) * exp(-d / 1.6) * .06;
  float spill = (near + far) * smoothstep(wide + soft, wide - soft, abs(p.x)) * smoothstep(uSpill.w, uSpill.w * .25, d) * (.70 + .36 * noise(p * vec2(3.1, 5.)) + .24 * noise(p * vec2(9., 13.)));
  // round the corner somebody opens a door, and closes it again
  float e = p.x - ${HUT.right.toFixed(2)}, a = p.y + 3.75, fan = .34 + .70 * e;
  if (e > 0.) spill += uSpill.z * smoothstep(fan + .30 + .2 * e, fan - .25, abs(a)) * .26 * e / (.16 + e * e) * exp(-e / 2.4);
  // things that only throw a shadow: the trees, and the hut under its roof
  vec2 q = vec2(p.x - ${((HUT.left + HUT.right) / 2).toFixed(3)}, d + ${(HUT.deep / 2).toFixed(3)});
  float roof = ${(HUT.eave - FLOOR + 0.4 + HUT.pitch * (HUT.deep / 2 + HUT.out)).toFixed(3)} - abs(q.y) * ${HUT.pitch.toFixed(3)};
  float hut = step(abs(q.x), ${((HUT.right - HUT.left) / 2 + 0.3).toFixed(3)}) * step(abs(q.y), ${(HUT.deep / 2).toFixed(3)}) * roof;
  return vec4(h, 0., spill * uSpill.x, max(trees(p), hut) * uSpill.y);
}
`;

// ---- building the hut ----------------------------------------------------------------------------------------------

/** What a point of the hut is made of. Iron and flame with the seed HUNG belong to the lantern and swing from the hook. */
const LOG = 0, BOARD = 1, SNOW = 2, STONE = 3, ICE = 4, IRON = 5, FLAME = 6, GLASS = 7, LINING = 8;
const HUNG = 9;

const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
/** Smooth random wandering between -0.5 and 0.5. */
const wander = (x: number, seed: number) => { const i = Math.floor(x), f = x - i; return lerp(hash(i + seed * 57), hash(i + 1 + seed * 57), f * f * (3 - 2 * f)) - 0.5; };

type Beam = { w: number; h?: number; kind: number; seed?: number; square?: number; along?: number; round?: number; taper?: (u: number) => number; crooked?: number; caps?: boolean };

/** Collects surfaces into one mesh, so the whole hut is a single draw. */
class Joinery {
  private pos: number[] = [];
  private nor: number[] = [];
  private mat: number[] = [];
  private index: number[] = [];

  /** A surface given as a function of two numbers from 0 to 1. `inside` is any point behind it, which decides where its normals point. */
  sheet(nu: number, nv: number, at: (u: number, v: number) => V3, inside: (u: number, v: number) => V3, kind: number, seed = 0, skin: (u: number, v: number) => Point = (u, v) => [u, v]) {
    const first = this.pos.length / 3, e = 0.002;
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
      const u = i / nu, v = j / nv, p = at(u, v), q = inside(u, v);
      // measured slightly inward, so the point of a cone still has a normal
      const cu = Math.min(1 - e * 2, Math.max(e * 2, u));
      const a = at(cu + e, v), b = at(cu - e, v), c = at(cu, v + e), d = at(cu, v - e);
      const x1 = a[0] - b[0], y1 = a[1] - b[1], z1 = a[2] - b[2], x2 = c[0] - d[0], y2 = c[1] - d[1], z2 = c[2] - d[2];
      let nx = y1 * z2 - z1 * y2, ny = z1 * x2 - x1 * z2, nz = x1 * y2 - y1 * x2;
      const l = Math.hypot(nx, ny, nz) || 1, way = nx * (p[0] - q[0]) + ny * (p[1] - q[1]) + nz * (p[2] - q[2]) < 0 ? -1 : 1;
      nx *= way / l; ny *= way / l; nz *= way / l;
      this.pos.push(...p);
      this.nor.push(nx, ny, nz);
      this.mat.push(kind, ...skin(u, v), seed);
    }
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const o = first + i * (nv + 1) + j;
      this.index.push(o, o + 1, o + nv + 1, o + 1, o + nv + 2, o + nv + 1);
    }
  }

  /** A log, a board or a rod from a to b. `square` 2 is round, 8 is a board with softened edges. */
  beam(a: V3, b: V3, { w, h = w, kind, seed = 0, square = 2, along = 1, round = 12, taper = () => 1, crooked = 0, caps = true }: Beam) {
    const axis = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), length = axis.length();
    axis.normalize();
    const side = new THREE.Vector3().crossVectors(Math.abs(axis.y) > 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0), axis).normalize();
    const up = new THREE.Vector3().crossVectors(axis, side), power = 2 / square;
    const middle = (u: number): V3 => {
      const s = u * length, x = wander(s * 1.3, seed + 1) * crooked, y = wander(s * 1.1, seed + 2) * crooked;
      return [a[0] + axis.x * s + side.x * x + up.x * y, a[1] + axis.y * s + side.y * x + up.y * y, a[2] + axis.z * s + side.z * x + up.z * y];
    };
    const at = (u: number, v: number, k = 1): V3 => {
      const m = middle(u), t = taper(u) * k, c = Math.cos(v * 2 * Math.PI), s = Math.sin(v * 2 * Math.PI);
      const x = Math.sign(c) * Math.pow(Math.abs(c), power) * (w / 2) * t, y = Math.sign(s) * Math.pow(Math.abs(s), power) * (h / 2) * t;
      return [m[0] + side.x * x + up.x * y, m[1] + side.y * x + up.y * y, m[2] + side.z * x + up.z * y];
    };
    this.sheet(along, round, (u, v) => at(u, v), (u) => middle(u), kind, seed, (u, v) => [u * length, v]);
    if (!caps) return;
    for (const end of [0, 1]) this.sheet(1, round, (u, v) => at(end, v, u), () => middle(0.5), kind, seed, (u) => [-1 - u, 0]);
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("aMat", new THREE.Float32BufferAttribute(this.mat, 4));
    g.setIndex(this.index);
    return g;
  }
}

function hut() {
  const j = new Joinery(), { left, right, deep, eave, out, pitch } = HUT, W = WALL;
  const ridge = eave + pitch * (deep / 2 + out), hw = PANE.w / 2, hh = PANE.h / 2;
  const roofAt = (z: number) => ridge - Math.abs(z - (W - deep / 2)) * pitch;

  // logs, crossed at the corners
  for (let i = 0; i < 12; i++) {
    const y = FLOOR - 0.05 + i * 0.213, r = 0.232 + wander(i * 1.7, 3) * 0.02, z = W - 0.112 + wander(i * 2.3, 5) * 0.018;
    const a = left - 0.16 - hash(i) * 0.1, b = right + 0.16 + hash(i + 40) * 0.1;
    const log = { w: r, kind: LOG, along: 14, round: 16, crooked: 0.018 };
    if (Math.abs(y - PANE.y) < hh + 0.15) {
      j.beam([a, y, z], [-hw - 0.04, y, z], { ...log, seed: i + 1 });
      j.beam([hw + 0.04, y, z], [b, y, z], { ...log, seed: i + 21, along: 4 });
    } else j.beam([a, y, z], [b, y, z], { ...log, seed: i + 1 });
    for (const [k, x] of [left + 0.11, right - 0.11].entries()) j.beam([x, y + 0.106, W + 0.14 + hash(i + k * 9 + 60) * 0.1], [x, y + 0.106, W - deep - 0.15], { ...log, seed: i + 41 + k * 20, along: 3 });
  }

  // roof boards, rafters under them, and the boards that close the edges
  const x0 = left - 0.36, x1 = right + 0.34, zf = W + out, zr = W - deep / 2, zb = W - deep - out;
  for (const [from, to] of [[zf, zr], [zb, zr]]) j.sheet(2, 6, (u, v) => { const z = lerp(from, to, v); return [lerp(x0, x1, u), roofAt(z) - 0.01, z]; }, (u, v) => [lerp(x0, x1, u), 99, lerp(from, to, v)], BOARD, 71, (u, v) => [u * 5, v]);
  for (let i = 0; i < 9; i++) {
    const x = left + 0.28 + i * 0.49 + wander(i, 9) * 0.08;
    j.beam([x, roofAt(zf - 0.13) - 0.055, zf - 0.13], [x, roofAt(W - 0.3) - 0.055, W - 0.3], { w: 0.095, kind: LOG, seed: 80 + i, round: 10 });
  }
  j.beam([x0, eave - 0.005, zf], [x1, eave + 0.012, zf], { w: 0.035, h: 0.1, kind: BOARD, seed: 90, square: 7, along: 10, round: 20, crooked: 0.012 });
  for (const x of [x0, x1]) for (const z of [zf, zb]) j.beam([x, eave - 0.02, z], [x, ridge - 0.02, zr], { w: 0.12, h: 0.035, kind: BOARD, seed: 91 + x, square: 7, round: 16 });
  for (const x of [left + 0.05, right - 0.05]) j.sheet(2, 1, (u, v) => { const z = lerp(W, W - deep, u); return [x, lerp(FLOOR + 2.2, Math.max(roofAt(z), FLOOR + 2.2), v), z]; }, () => [(left + right) / 2, FLOOR + 2, zr], BOARD, 95, (u, v) => [v * 2, u * 3]);

  // the frame: four boards somebody cut by hand, and a sill
  const b = { kind: BOARD, square: 7, round: 24, along: 6, crooked: 0.006 }, zw = W + 0.012;
  j.beam([-hw - 0.055, PANE.y - hh - 0.02, zw], [-hw - 0.05, PANE.y + hh + 0.01, zw], { ...b, w: 0.11, h: 0.075, seed: 100 });
  j.beam([hw + 0.052, PANE.y - hh - 0.02, zw], [hw + 0.057, PANE.y + hh + 0.01, zw], { ...b, w: 0.108, h: 0.075, seed: 101 });
  j.beam([-hw - 0.15, PANE.y + hh + 0.056, zw + 0.012], [hw + 0.165, PANE.y + hh + 0.062, zw + 0.012], { ...b, w: 0.09, h: 0.118, seed: 102, along: 10 });
  j.beam([-hw - 0.17, PANE.y - hh - 0.045, zw + 0.05], [hw + 0.18, PANE.y - hh - 0.04, zw + 0.05], { ...b, w: 0.19, h: 0.07, seed: 103, along: 10 });
  // the thickness of the wall, seen from outside, and the glass
  const z0 = W + 0.045, z1 = W - 0.05;
  const corners: Point[] = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
  corners.forEach(([ax, ay], i) => {
    const [bx, by] = corners[(i + 1) % 4];
    j.sheet(1, 1, (u, v) => [lerp(ax, bx, u), PANE.y + lerp(ay, by, u), lerp(z0, z1, v)], (u) => [lerp(ax, bx, u) * 3, PANE.y + lerp(ay, by, u) * 3, z0], LINING, 0, (u, v) => [v, u]);
  });
  j.sheet(1, 1, (u, v) => [lerp(-hw, hw, u), PANE.y + lerp(-hh, hh, v), W - 0.03], () => [0, PANE.y, W - 9], GLASS);

  // snow on the roof: one thick, soft slab that has crept over the eave
  const lift = (x: number, k: number) => 0.40 * (1 + wander(x * 0.9 + k * 1.3, 11) * 0.34 + wander(x * 2.6 + k * 3.1, 12) * 0.16) + 0.05;
  const tilt = [Math.cos(Math.atan(pitch)), Math.sin(Math.atan(pitch))];
  const slab = (u: number, v: number): V3 => {
    const x = lerp(x0 - 0.1, x1 + 0.1, u), end = Math.min(x - x0 + 0.1, x1 + 0.1 - x) / 0.34, round = Math.sqrt(1 - (1 - clamp01(end)) ** 2);
    const front = v < 0.5, w = front ? v * 2 : (1 - v) * 2, sag = -0.07 * Math.sin(Math.PI * u);
    const lip = 0.2, T = lift(x, w) * round * (1 + (front ? 0.12 : 0) * wander(x * 1.4, 14));
    // normal of the roof here, turning over smoothly at the ridge
    const turn = smooth(1, 0.72, w), ny = lerp(1, tilt[0], turn), nz = lerp(0, tilt[1], turn) * (front ? 1 : -1), l = Math.hypot(ny, nz);
    const s = clamp01((w - lip) / (1 - lip)), z = lerp(front ? zf - 0.1 : zb + 0.1, zr, s), y = roofAt(z) + sag;
    if (w >= lip) return [x, y + (ny / l) * T, z + (nz / l) * T];
    const a = (w / lip) * Math.PI - Math.PI / 2, reach = Math.cos(a) * (T * 0.62 + 0.05 * wander(x * 3.3, 15)), h = (Math.sin(a) * 0.5 + 0.5) * T;
    // down the slope is out over the edge
    return [x, y + tilt[0] * h - tilt[1] * reach * 0.75, z + (tilt[1] * h + tilt[0] * reach) * (front ? 1 : -1)];
  };
  j.sheet(84, 72, slab, (u, v) => { const x = lerp(x0 + 0.1, x1 - 0.1, u), z = lerp(zf - 0.1, zb + 0.1, v); return [x, roofAt(z) - 0.05, z]; }, SNOW, 1);

  // snow on the sill, banked into the corner the wind blew towards, and a little on top of the frame
  const cushion = (zBack: number, zFront: number, tall: (x: number) => number, from: number, to: number, y: number) =>
    j.sheet(36, 12, (u, v) => {
      const px = lerp(from, to, u), end = Math.sqrt(1 - (1 - clamp01(Math.min(u, 1 - u) * 9)) ** 2), a = v * Math.PI;
      return [px, y + Math.pow(Math.max(0, Math.sin(a)), 0.72) * tall(px) * end, lerp(zBack, zFront, 0.5 - 0.5 * Math.cos(a)) + wander(px * 7, 21) * 0.012 * end];
    }, (u) => [lerp(from, to, u), y - 0.05, (zBack + zFront) / 2], SNOW, 2);
  cushion(W - 0.028, W + 0.155, (x) => 0.052 + wander(x * 4.1, 17) * 0.026 + 0.06 * smooth(0.18, 0.42, x) + 0.02 * smooth(-0.25, -0.42, x), -hw - 0.16, hw + 0.17, PANE.y - hh - 0.012);
  cushion(W - 0.02, W + 0.068, (x) => 0.045 + wander(x * 5.3, 18) * 0.03, -hw - 0.14, hw + 0.155, PANE.y + hh + 0.115);

  // chimney: field stones, a slab on top, more snow
  const [cx, cy, cz] = STACK;
  j.beam([cx, eave + 0.7, cz], [cx + 0.03, cy, cz], { w: 0.6, h: 0.56, kind: STONE, seed: 110, square: 7, along: 14, round: 28, crooked: 0.03, taper: (u) => 1.04 - 0.08 * u + 0.05 * wander(u * 11, 23) });
  j.beam([cx + 0.03, cy, cz], [cx + 0.03, cy + 0.07, cz], { w: 0.74, h: 0.7, kind: STONE, seed: 111, square: 6, round: 24 });
  j.sheet(24, 10, (u, v) => {
    // open in the middle, where the warm air comes out
    const a = u * 2 * Math.PI, t = v * Math.PI, r = lerp(0.36, 0.12, 0.5 - 0.5 * Math.cos(t)) * (1 + 0.1 * wander(u * 9 + 0.001, 24) * Math.sin(Math.PI * u));
    return [cx + 0.03 + Math.cos(a) * r, cy + 0.06 + Math.sin(t) * 0.15, cz + Math.sin(a) * r * 0.95];
  }, (u) => [cx + 0.03 + Math.cos(u * 2 * Math.PI) * 0.24, cy, cz + Math.sin(u * 2 * Math.PI) * 0.23], SNOW, 3);

  // icicles, in twos and threes where the roof drips
  for (const [x, long] of [[-3.32, 0.2], [-3.2, 0.36], [-3.05, 0.17], [-2.35, 0.13], [-1.62, 0.24], [-1.5, 0.12], [-0.72, 0.16], [0.63, 0.13], [0.95, 0.3], [1.06, 0.18], [1.27, 0.38]]) {
    const z = zf + 0.035 + wander(x * 9, 31) * 0.03, y = eave + 0.03;
    j.beam([x, y, z], [x + wander(x * 5, 32) * 0.03, y - long, z], { w: 0.02 + long * 0.075, kind: ICE, seed: x, along: 9, round: 9, caps: false, taper: (u) => Math.pow(1 - u, 0.8) * (1 + 0.16 * Math.sin(u * 26 + x * 9)) + 0.03 });
  }

  // the hook, and the lantern that ends up on it
  const [hx, hy, hz] = HOOK, iron = { kind: IRON, seed: 0, round: 8, along: 1 };
  j.beam([hx, hy + 0.1, W - 0.01], [hx, hy + 0.1, hz], { ...iron, w: 0.016 });
  j.beam([hx, hy - 0.06, W + 0.012], [hx, hy + 0.13, W + 0.012], { ...iron, w: 0.03, h: 0.012 });
  j.beam([hx, hy + 0.105, hz], [hx, hy - 0.005, hz], { ...iron, w: 0.012 });
  const hung = { ...iron, seed: HUNG, round: 16 }, ly = hy - DROP;
  j.sheet(20, 6, (u, v) => { const a = u * 2 * Math.PI, c = v * 2 * Math.PI, r = 0.052 + Math.cos(c) * 0.005; return [hx + Math.cos(a) * r, ly + 0.155 + Math.sin(a) * r * 1.9 + 0.02, hz + Math.sin(c) * 0.005]; }, (u) => [hx + Math.cos(u * 2 * Math.PI) * 0.052, ly + 0.175 + Math.sin(u * 2 * Math.PI) * 0.099, hz], IRON, HUNG);
  j.beam([hx, ly - 0.098, hz], [hx, ly - 0.07, hz], { ...hung, w: 0.128 });
  j.beam([hx, ly + 0.07, hz], [hx, ly + 0.125, hz], { ...hung, w: 0.128, along: 4, taper: (u) => 1 - 0.62 * u * u });
  for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + (i * Math.PI) / 2, x = hx + Math.cos(a) * 0.054, z = hz + Math.sin(a) * 0.054; j.beam([x, ly - 0.075, z], [x, ly + 0.08, z], { ...hung, w: 0.007, round: 6, caps: false }); }
  j.beam([hx, ly - 0.072, hz], [hx, ly + 0.072, hz], { kind: FLAME, seed: HUNG, w: 0.1, round: 20, along: 6, caps: false });
  return j.geometry();
}

const HUT_VERT = /* glsl */ `
in vec3 position; in vec3 normal; in vec4 aMat;
uniform mat4 viewMatrix, projectionMatrix;
uniform vec4 uHook;   // where the lantern hangs, and how far it has swung
uniform float uLit;
out vec3 vP; out vec3 vN; out vec4 vM;
void main() {
  vP = position; vN = normal; vM = aMat;
  if (aMat.w > ${(HUNG - 0.5).toFixed(1)} && aMat.w < ${(HUNG + 0.5).toFixed(1)} && aMat.x > ${(IRON - 0.5).toFixed(1)}) {
    if (uLit <= 0.) { gl_Position = vec4(2., 2., 2., 1.); return; }
    float c = cos(uHook.w), s = sin(uHook.w); mat2 R = mat2(c, s, -s, c);
    vP.xy = uHook.xy + R * (vP.xy - uHook.xy); vN.xy = R * vN.xy;
  }
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
}
`;

const HUT_FRAG = /* glsl */ `
${COMMON}
${SKY}
${FOG}
in vec3 vP; in vec3 vN; in vec4 vM;
layout(location = 0) out vec4 o;
uniform vec3 cameraPosition, uAmbient, uLanternCol;
uniform vec4 uLantern;
uniform sampler2D uInside;
uniform vec4 uPane;     // centre of the glass
uniform vec4 uHalf;     // half the glass
uniform vec4 uRoom;     // how bright it is in there, how well our eyes have got used to it
uniform vec2 uFilm;     // contrast and exposure of this shot
uniform float uLit, uFloor, uClear;   // uClear: how far the storm has let go of the hut, 0 to 1
${UNGRADE}
const vec3 FIRE = vec3(1., .46, .16);

/** Light from the window on a point near it. The glass shines straight ahead, so the wall itself gets none. */
vec3 fromWindow(vec3 P, vec3 N, float wrap) {
  vec3 q = P - uPane.xyz, near = vec3(clamp(q.xy, -uHalf.xy, uHalf.xy), 0.) * .7;
  vec3 l = near - q; float d2 = dot(l, l) + 1e-4; l /= sqrt(d2);
  return FIRE * uRoom.x * sat(-l.z * 1.1) * sat((dot(N, l) + wrap) / (1. + wrap)) * .26 / (.08 + d2);
}
/** The lit snow in front of the window throws some of it back up at the wall. */
vec3 fromSnow(vec3 P, vec3 N) {
  vec3 l = vec3(uPane.x, uFloor + .45, uPane.z + .8) - P; float d2 = dot(l, l); l /= sqrt(d2);
  return FIRE * uRoom.x * .15 * sat((dot(N, l) + .25) / 1.25) / (.25 + d2 * 1.3);
}
/** Ferns of frost growing in from one side of the glass: a is along that side, b away from it, in widths of the glass. */
float fern(vec2 p, float seed) {
  float frost = 0., cell = floor(p.x / .055);
  for (float k = -1.; k <= 1.; k++) {
    vec3 r = h32(vec2(cell + k, seed)); float x0 = (cell + k + .2 + .6 * r.x) * .055, tall = .030 + .062 * r.y;
    float lean = (r.z - .5) * 1.5, x = p.x - x0 - lean * p.y - (r.x - .5) * 9. * p.y * p.y;
    if (p.y > tall) continue;
    float stem = smoothstep(.0016, .0004, abs(x) - .0010 * (1. - p.y / tall));
    float root = p.y - abs(x) * .85, reach = (tall - root) * .55;
    float barb = smoothstep(.30, .12, abs(fract(root / .0062 + r.y * 9.) - .5)) * smoothstep(reach, reach * .6, abs(x)) * step(0., root + .004);
    frost = max(frost, max(stem, barb * .85));
  }
  return frost;
}
vec3 timber(float s, float round, float seed) {
  float grain = noise(vec2(s * 2.3 + seed * 17., round * 26.)) * .6 + noise(vec2(s * 7. + seed * 5., round * 71.)) * .4;
  float split = smoothstep(.035, .0, abs(noise(vec2(s * .33 + seed * 31., round * 15.)) - .5)) * smoothstep(.45, .8, noise(vec2(s * .9, seed * 3.7 + floor(round * 15.))));
  return mix(vec3(.062, .053, .047), vec3(.205, .172, .142), grain) * (.70 + .60 * h11(seed * 7.31 + .7)) * (1. - .8 * split);
}

void main() {
  float kind = floor(vM.x + .5); vec3 toEye = cameraPosition - vP; float dist = length(toEye); vec3 V = toEye / dist, N = normalize(vN);
  if (kind == ${GLASS.toFixed(1)}) {
    // straight through the glass: what is on the far wall slides behind the frame as the camera moves
    vec2 p = vP.xy - uPane.xy, g = p / uHalf.xy * .5 + .5, e = min(g, 1. - g) * vec2(1., uHalf.y / uHalf.x);
    float edge = min(e.x, e.y);
    vec2 to = (p - V.xy / V.z * ${INSIDE.deep.toFixed(2)}) / ${(INSIDE.deep + INSIDE.from).toFixed(2)};
    vec3 seen = texture(uInside, to / vec2(${INSIDE.x}, ${-INSIDE.y}) * .5 + .5).rgb;
    if (edge < .1) {
      // frost grows in from the frame, with the light of the room in it
      seen *= mix(.62, 1., smoothstep(0., .022, edge));
      float a = g.x, b = g.y * uHalf.y / uHalf.x, top = uHalf.y / uHalf.x - b;
      float frost = max(max(fern(vec2(a, b), 1.), fern(vec2(a, top), 2.)), max(fern(vec2(b, a), 3.), fern(vec2(b, 1. - a), 4.)));
      float thin = smoothstep(.030, .0, edge - .020 * noise(p * 60.)) * .40;
      seen = mix(seen, vec3(.80, .66, .50), max(frost * .62 * smoothstep(.1, .06, edge), thin));
    }
    // from far away: a warm room, too bright for eyes that come from the dark
    vec2 k = (g - vec2(.36, .66)) * vec2(1.3, 1.5); float lamp = exp(-dot(k, k) * 4.);
    vec3 room = uRoom.x * (vec3(1.9, .90, .32) * (.26 + .95 * lamp) + vec3(1., .72, .40) * lamp * lamp);
    room *= (1. - .5 * smoothstep(.84, .90, g.y)) * mix(.40, 1., smoothstep(.13, .22, g.y)) * mix(.5, 1., smoothstep(0., .1, edge));
    vec3 c = mix(airlight(room, vP, cameraPosition), ungrade(seen, uFilm, vec2(0.)), uRoom.y);
    o = vec4(mix(skyBase(-V), c, smoothstep(0., .60, uClear)), dist);
    return;
  }

  float up = vP.y - uFloor;
  // the roof keeps the sky off the wall
  float under = up < 2.3 && vP.z < ${(WALL + 0.3).toFixed(2)} && vP.z > ${(WALL - 0.4).toFixed(2)} ? mix(.30, 1., smoothstep(2.25, .9, up)) : 1.;
  float ao = under, snow = 0.; vec3 albedo = vec3(.1);
  if (kind < 1.5 || kind == ${LINING.toFixed(1)}) {
    bool cut = vM.y < -.5;   // the sawn end of a log shows its rings
    albedo = cut ? mix(vec3(.115, .090, .067), vec3(.155, .123, .091), sat(sin((vM.y + 1.) * 34. + noise(vP.xy * 22.) * 4.) * .5 + .5)) * .8 : timber(vM.y, vM.z, vM.w);
    if (kind == ${BOARD.toFixed(1)}) albedo *= 1.35;
    if (kind == ${LOG.toFixed(1)} && !cut) {
      float face = length(N.xz); ao *= mix(.16, 1., smoothstep(.20, .92, face));
      // the storm has packed snow into the seams
      snow = smoothstep(.80, .97, N.y + (noise(vec2(vP.x * 2.3 + vM.w * 5., vM.w * 3.)) - .60) * .5 + (noise(vP.xy * vec2(9., 31.)) - .5) * .22) * .55;
    }
    N = normalize(N + vec3(noise(vec2(vM.y * 5., vM.z * 60.)) - .5, noise(vec2(vM.y * 5. + 9., vM.z * 60.)) - .5, 0.) * .22);
  } else if (kind == ${SNOW.toFixed(1)}) {
    snow = 1.;
    N = normalize(N + (vec3(noise(vP.xz * 7. + vP.y * 5.), noise(vP.xy * 7.), noise(vP.yz * 7. + 3.)) - .5) * .16 + (vec3(noise(vP.xz * 31. + vP.y * 23.), noise(vP.xy * 31.), noise(vP.yz * 31. + 3.)) - .5) * .10);
    ao = mix(.55, 1., sat(N.y * .5 + .6));
  } else if (kind == ${STONE.toFixed(1)}) {
    float row = floor(vP.y / .155), u = abs(N.x) > .7 ? vP.z : vP.x; vec2 g = vec2(u / .24 + .5 * mod(row, 2.) + h11(row) * .4, vP.y / .155), id = floor(g), f = fract(g) - .5;
    float gap = max(abs(f.x) + (noise(vP.xy * 19.) - .5) * .12, abs(f.y) + (noise(vP.xy * 17. + 5.) - .5) * .16);
    albedo = vec3(.075, .080, .092) * (.55 + 1.1 * h21(id)) * mix(1., .35, smoothstep(.38, .47, gap));
    N = normalize(N + vec3(f.x * .6, f.y * .7, 0.)); snow = smoothstep(.5, .8, N.y + (noise(vP.xy * 13.) - .5) * .5);
  } else if (kind == ${IRON.toFixed(1)}) {
    albedo = vec3(.030, .029, .030);
  }
  albedo = mix(albedo, vec3(.88, .91, .96), snow);

  float ndl = dot(N, uMoonDir), soft = mix(.06, .28, snow);
  vec3 sky = mix(uHorizon * mix(.95, .55, snow), uAmbient * 1.1, sat(N.y * .5 + .5));
  vec3 light = uMoonCol * sat((ndl + soft) / (1. + soft)) * mix(.3, 1., under) + sky * ao * (kind < 1.5 ? 1.7 : 1.);
  light += (fromWindow(vP, N, mix(.2, .8, snow)) + fromSnow(vP, N) * ao) * smoothstep(2.35, 2.05, up);
  if (uLantern.w > 0. && kind != ${FLAME.toFixed(1)}) {
    vec3 l = uLantern.xyz - vP; float d2 = dot(l, l); l /= sqrt(d2);
    light += uLanternCol * sat((dot(N, l) + .04) / 1.04) * .16 / (.05 + d2 * 2.4) * ao;
  }
  vec3 c = albedo * light;
  // snow lets light through its edges when the moon is behind it
  float rim = pow(1. - sat(dot(N, V)), 3.) * pow(sat(dot(-V, normalize(uMoonDir + vec3(0., .15, 0.)))), 3.);
  c += uMoonCol * rim * snow * .9;
  if (kind == ${ICE.toFixed(1)}) {
    float f = pow(1. - sat(dot(N, V)), 1.6);
    c = uHorizon * (.25 + 1.5 * f) + uMoonCol * (pow(sat(dot(reflect(-V, N), uMoonDir)), 60.) * 3. + .10 * f) + (fromWindow(vP, N, .2) + fromSnow(vP, N)) * (.25 + .9 * f);
  } else if (kind == ${LINING.toFixed(1)}) {
    c += albedo * FIRE * uRoom.x * mix(1.6, 7., vM.y * vM.y);
  } else if (kind == ${FLAME.toFixed(1)}) {
    // looking through the glass at a small flame: how far this ray passes from the wick, and at what height
    float n = sat(dot(N, V)), x = .05 * sqrt(1. - n * n), h = (vM.y - .030) / (.064 + .006 * sin(uTime * 7.3) * sin(uTime * 3.1));
    float wide = .0165 * sqrt(sat(h * 1.6)) * pow(sat(1. - h), .8) + .0004, flame = smoothstep(1.25, .35, x / wide) * step(0., h) * step(h, 1.);
    float q = x * x + pow(vM.y - .055, 2.);
    c = uLit * (vec3(1.5, .60, .17) * (.10 + .75 * exp(-q / .0011) + .22 * pow(1. - n, 2.)) + vec3(5.2, 3.3, 1.5) * flame);
  }
  float late = sat(max(smoothstep(.7, 3.1, abs(vP.x)), smoothstep(1.7, 4.4, up)));
  o = vec4(mix(skyBase(-V), airlight(c, vP, cameraPosition), smoothstep(.40 * late, .60 + .40 * late, uClear)), dist);
}
`;

// ---- everything in the air -----------------------------------------------------------------------------------------

/** Sheets of driven snow, the glow of a light in it, smoke, and flakes: threads tearing past in the storm, later the ones that fall through the window's light. One draw of soft squares. */
const SHEET = 0, GLOW = 1, SMOKE = 2, FLAKE = 3, STROKE = 4;
/** Distances of the sheets behind the walker (or in front of them), and how thick each one is. */
const SHEETS: readonly Point[] = [[7.5, 0.72], [4.6, 0.62], [2.7, 0.5], [1.4, 0.36], [0.55, 0.22], [-0.55, 0.62], [-1.5, 0.5]];
/** Flakes in the storm. Afterwards one in six of them falls close to the window and the others all over the clearing. */
const FLAKES = 1500;

function squares(few: boolean) {
  const what: number[] = [];
  // each sheet covers the picture, so small devices get one less, and the one in front of it is thicker
  SHEETS.forEach(([d, a], i) => { if (!few || i !== 3) what.push(SHEET, d, few && i === 4 ? 0.4 : a, i); });
  what.push(GLOW, 0, 0, 0, GLOW, 1, 0, 0, SMOKE, 0, 0, 0);
  for (let i = 0; i < FLAKES; i++) what.push(FLAKE, hash(i + 0.1), hash(i + 200.3), hash(i + 400.7));
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute("aWhat", new THREE.InstancedBufferAttribute(new Float32Array(what), 4));
  g.instanceCount = what.length / 4;
  return g;
}

const AIR_VERT = /* glsl */ `
${COMMON}
in vec3 position; in vec4 aWhat;
uniform mat4 viewMatrix, projectionMatrix;
uniform vec3 cameraPosition, uStack;
uniform vec4 uPane, uHalf, uRoom, uLantern;
uniform vec4 uStorm;   // how much of it, distance of the walker, strength of the glow round the window and round the lantern
uniform vec2 uRes;
uniform float uTime, uFall, uFloor, uSnowline[${SHEETS.length}];   // height of the snow where each sheet stands
out vec2 vQ; out vec3 vP; out vec3 vW; flat out int vKind;
void main() {
  int kind = int(aWhat.x + .5);
  vQ = position.xy; vW = aWhat.yzw; vKind = kind; gl_Position = vec4(2., 2., 2., 1.);
  mat3 back = transpose(mat3(viewMatrix));
  if (kind == ${SHEET}) {
    if (uStorm.x <= .003) return;
    // fills the picture at one distance from the lens
    float d = max(uStorm.y + aWhat.y, .9);
    vec3 v = vec3((position.x + projectionMatrix[2][0]) / projectionMatrix[0][0], (position.y + projectionMatrix[2][1]) / projectionMatrix[1][1], -1.) * d;
    vP = cameraPosition + back * v; vW.z = uSnowline[int(aWhat.w + .5)]; gl_Position = projectionMatrix * vec4(v, 1.);
  } else if (kind == ${GLOW}) {
    bool hut = aWhat.y < .5; float power = hut ? uStorm.z : uStorm.w * step(.001, uLantern.w);
    if (power <= .002) return;
    vW.y = power;
    vP = hut ? uPane.xyz + vec3(position.xy * 4.4, .95) : uLantern.xyz + back * vec3(position.xy * 1.5, 0.); gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
  } else if (kind == ${SMOKE}) {
    if (uStorm.x >= .99) return;
    vec3 away = normalize(vec3(cameraPosition.x - uStack.x, 0., cameraPosition.z - uStack.z)), side = vec3(away.z, 0., -away.x);
    float h = position.y * .5 + .5; vW.x = h;
    vP = uStack + vec3(.03, .05 + h * 5.2, 0.) + side * (position.x * 1.1 + 1.5 * h * h); gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
  } else if (uStorm.x > .003) {
    // while the storm lasts: thousands of short strokes tearing past, thicker in the gusts
    float s = fract(aWhat.y * 7.7 + aWhat.z * 3.1), q = fract(s * 9.1); vec3 box = vec3(7.6, 4.4, 6.2), go = vec3(.86, -.12 + .20 * (q - .5), .51) * (12. + 9. * s);
    vec3 p = mod(aWhat.yzw * box + go * uTime - cameraPosition + box * .5, box) - box * .5 + cameraPosition;
    vec3 v = (viewMatrix * vec4(p, 1.)).xyz, w = mat3(viewMatrix) * go; float d = length(v);
    vec2 a = normalize(w.xy - v.xy * w.z / min(v.z, -.3)), n = vec2(-a.y, a.x);
    // never thinner than a pixel, only fainter. Those close to the lens are out of focus
    float near = smoothstep(2.4, .7, d), r = (.0042 + .0050 * q) * (1. + near * 5.), px = 2.4 * d / (projectionMatrix[1][1] * uRes.y);
    v.xy += a * position.x * (.07 + .20 * s * s) * (1. + near) + n * position.y * max(r, px);
    float gust = noise(vec2(dot(p.xz, vec2(.86, .51)) * .34 - uTime * 3.1, p.y * .85));
    vP = p; vKind = ${STROKE}; vW.x = uStorm.x * smoothstep(.5, 1.2, d) * smoothstep(5., 3.2, d) * mix(.9, .16, near) * (.35 + .65 * q) * min(1., r / px) * smoothstep(.12, .62, gust);
    gl_Position = projectionMatrix * vec4(v, 1.);
  } else {
    if (uFall <= .003) return;
    float s = fract(aWhat.y * 7.7 + aWhat.z * 3.1); bool by = fract(s * 57.3) < .17; vec3 box = by ? vec3(4.2, 2.7, 2.9) : vec3(14., 6.2, 12.);
    vec3 p = aWhat.yzw * box; p.y -= uTime * (.26 + .22 * s); p.x += uTime * .10;
    p = mod(p, box); vec2 rim = min(p.xy, box.xy - p.xy);   // near the edge of their box they fade, because that is where they leave and come in again
    p += (by ? vec3(-2.4, uFloor + .2, uPane.z + .20) : vec3(-7., uFloor + .1, uPane.z + .20)) + vec3(sin(uTime * .7 + s * 40.) * .10, 0., cos(uTime * .6 + s * 60.) * .08);
    vec3 q = p - uPane.xyz; float d2 = dot(q, q);
    // never in front of the face
    vec3 ray = p - cameraPosition; vec2 on = (cameraPosition + ray * ((uPane.z - cameraPosition.z) / ray.z)).xy - uPane.xy;
    float over = max(abs(on.x) / uHalf.x, abs(on.y) / uHalf.y);
    float r = .0065 + .006 * s, px = 1.7 * dot(p - cameraPosition, -back[2]) / (projectionMatrix[1][1] * uRes.y);
    vW.x = uFall * mix(1., smoothstep(1., 1.06, over), uRoom.y) * smoothstep(0., .35, rim.x) * smoothstep(0., .35, rim.y) * min(1., r * r / (px * px) + .12);
    vW.y = (.10 + .90 * sat(q.z / sqrt(d2))) / (.30 + d2) * uRoom.x;
    vP = p + back * vec3(position.xy * max(r, px), 0.); gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
  }
}
`;

const AIR_FRAG = /* glsl */ `
${COMMON}
${SKY}
in vec2 vQ; in vec3 vP; in vec3 vW; flat in int vKind;
layout(location = 0) out vec4 o;
uniform vec3 cameraPosition, uAmbient, uLanternCol;
uniform vec4 uLantern, uStorm, uPane, uHalf, uRoom;
uniform float uTime, uFloor;
void main() {
  float r = length(vQ), up = vP.y - (vKind == ${SHEET} ? vW.z : uFloor);
  if (vKind == ${SHEET}) {
    if (vW.x < 0. && up > .85) discard;   // in front of the walker there is only a river of it along the ground
    // the wind blows towards +x and a little towards us; everything is drawn out along it
    float s = dot(vP.xz, vec2(.86, .51)), y = vP.y + s * .10, k = vW.x * 3.7;
    float gust = noise(vec2(s * .34 - uTime * 3.1 + k, y * .85 + k - uTime * .3));
    float band = noise(vec2(s * .62 - uTime * 8.5 + k, y * 6.1 + k)), fine = vW.x > 4. ? .5 : noise(vec2(s * .95 - uTime * 17. + k * 3., y * 31.));   // too fine to see far off
    float torn = smoothstep(.45, .80, fine * .7 + band * .42), near = smoothstep(9., 2., vW.x);   // single streaks can only be told apart close by
    float thick = .22 + .95 * gust + .50 * (smoothstep(.2, .85, band) - .5) + mix(.20, .60, near) * (torn - .35) * (.35 + gust), a;
    if (vW.x > 0.) a = vW.y * uStorm.x * sat(thick * 1.25 + .3 * exp(-max(up, 0.) * 2.6) * band) * smoothstep(.0, .8, up);
    else {
      float threads = noise(vec2(s * 1.3 - uTime * 11. + k, y * 15.)) * .55 + noise(vec2(s * 1.9 - uTime * 15. - k, (y + s * .07) * 41.)) * .45;
      a = vW.y * uStorm.x * smoothstep(.0, .20, up) * exp(-up * up * 7.) * smoothstep(.22, .75, gust * .55 + band * .45) * mix(.30, .85, smoothstep(.28, .74, threads));
    }
    // the moon is somewhere behind all this: snow in front of it lights up, and away from it there is only dark
    vec3 v = normalize(vP - cameraPosition); float mu = sat(dot(v, uMoonDir));
    vec3 c = mix(uHorizon, uZenith, .30) * (.40 + .85 * thick) + uMoonCol * (.18 * pow(mu, 7.) + .64 * pow(mu, 30.)) * (.35 + 1.1 * thick);
    if (uLantern.w > 0.) { vec3 l = uLantern.xyz - vP; c += uLanternCol * .012 / (.05 + dot(l, l)); }
    o = vec4(c * a, a);
  } else if (vKind == ${GLOW}) {
    if (r > 1.) discard;
    float g = exp(-r * r * 9.) * .65 + exp(-r * 5.) * .35; g *= smoothstep(1., .55, r) * smoothstep(-.05, .9, up);
    // light in the air is in front of the wall, but never in front of whoever stands in the window
    vec3 ray = vP - cameraPosition; vec2 on = (cameraPosition + ray * ((uPane.z - cameraPosition.z) / ray.z)).xy - uPane.xy;
    g *= mix(1., step(1., max(abs(on.x) / uHalf.x, abs(on.y) / uHalf.y)), uRoom.y);
    o = vec4(vec3(1., .47, .17) * g * vW.y, 0.);
  } else if (vKind == ${SMOKE}) {
    float h = vW.x, wide = .045 + .34 * h, bend = (noise(vec2(h * 3.2 - uTime * .22, 1.)) - .5) * .55 * h + (noise(vec2(h * 9. - uTime * .5, 5.)) - .5) * .16 * h;
    float x = (vQ.x - bend) / wide, body = exp(-x * x * 3.2);
    float torn = .35 + 1.1 * noise(vec2(vQ.x * 7. + h * 2., h * 13. - uTime * .9)) * noise(vec2(vQ.x * 15., h * 27. - uTime * 1.3) + 4.);
    float a = body * torn * smoothstep(0., .03, h) * pow(1. - h, 1.5) * .55 * (1. - uStorm.x);
    o = vec4((uHorizon * 1.5 + uMoonCol * .10) * a, a);
  } else if (vKind == ${FLAKE}) {
    if (r > 1.) discard;
    float a = exp(-r * r * 2.4) * vW.x;
    o = vec4((uAmbient * .8 + vec3(1., .50, .20) * vW.y * .55) * a, a * .3);
  } else {
    float a = exp(-vQ.x * vQ.x * 3. - vQ.y * vQ.y * 3.) * smoothstep(1., .7, abs(vQ.x)) * vW.x, mu = sat(dot(normalize(vP - cameraPosition), uMoonDir));
    vec3 c = uHorizon * 2.6 + uMoonCol * (.24 + .75 * pow(mu, 5.) + .8 * pow(mu, 24.));
    if (uLantern.w > 0.) { vec3 l = uLantern.xyz - vP; c += uLanternCol * .06 / (.08 + dot(l, l)); }
    o = vec4(c * a, a);
  }
}
`;

// ---- when ----------------------------------------------------------------------------------------------------------

/** A curve through [progress, value, slope]. */
type Knot = readonly [number, number, number];
function through(knots: readonly Knot[], t: number) {
  if (t <= knots[0][0]) return knots[0][1];
  for (let i = 1; i < knots.length; i++) {
    const [b, y1, m1] = knots[i];
    if (t > b) continue;
    const [a, y0, m0] = knots[i - 1], w = b - a, k = (t - a) / w, q = k * k, c = q * k;
    return y0 * (2 * c - 3 * q + 1) + m0 * w * (c - 2 * q + k) + y1 * (3 * q - 2 * c) + m1 * w * (c - q);
  }
  return knots[knots.length - 1][1];
}

/** They fight for every step, stop when they see the light, then go straight to it. Out of sight round the corner by GONE. */
const GONE = 0.575;
const STEPS: readonly Knot[] = [[0.03, START, 0], [0.09, START + 0.75, 17], [0.3, SEEN - 0.35, 14], [0.355, SEEN, 2], [0.43, SEEN + 2.3, 48], [0.545, SEEN + 8.1, 50], [GONE, HOME, 70]];

const storm = (t: number) => 1 - smooth(0.29, 0.45, t);
const haze = (wild: number) => lerp(0.015, 0.075, wild);
const RAD = Math.PI / 180;

const BLIZZARD = { zenith: [0.038, 0.061, 0.113] as V3, horizon: [0.084, 0.123, 0.196] as V3, ambient: [0.045, 0.065, 0.105] as V3 };
const DUSK = { zenith: [0.0170, 0.0370, 0.0900] as V3, horizon: [0.078, 0.134, 0.230] as V3, ambient: [0.036, 0.062, 0.120] as V3 };

export function createWindowStage(): Stage {
  const group = new THREE.Group();
  const relief = { uSpill: { value: new THREE.Vector4(1, 1, 0, 6) } };
  const own = {
    uPane: { value: new THREE.Vector4(PANE.x, PANE.y, PANE.z, 0) }, uHalf: { value: new THREE.Vector4(PANE.w / 2, PANE.h / 2, 0, 0) }, uRoom: { value: new THREE.Vector4(1, 0, 0, 0) },
    uFilm: { value: new THREE.Vector2(0.42, 1) }, uLit: { value: 0 }, uFloor: { value: FLOOR }, uHook: { value: new THREE.Vector4(...HOOK, 0) }, uInside: { value: null as THREE.Texture | null },
    uStack: { value: new THREE.Vector3(...STACK) }, uStorm: { value: new THREE.Vector4() }, uFall: { value: 0 }, uSnowline: { value: SHEETS.map(() => 0) }, uClear: { value: 0 },
  };
  /** What light reaches the trees, and the air in front of them. */
  const gloom = { value: new THREE.Vector3() }, moonshine = { value: new THREE.Vector3() }, mist = { value: new THREE.Vector2() };
  let trees: Trees | null = null, house: THREE.Mesh | null = null;

  const walked = (t: number) => through(STEPS, t);
  /** The lantern in the hand goes out behind the corner; the same lantern is then on the hook. The lamp never dips to nothing, because the snow by the window is lit through it. */
  const carried = (t: number) => lerp(1, 0.3, smooth(GONE - 0.02, GONE, t)), hung = (t: number) => (t < GONE ? 0 : lerp(0.3, 0.8, smooth(GONE, GONE + 0.05, t)));

  /** Distance to the walker in the storm: wide enough at first for them to walk into the picture, then closer and closer. */
  const away = (t: number, portrait: boolean) => (portrait ? lerp(5.2, 4.1, smooth(0.03, 0.3, t)) : lerp(4.4, 3.05, smooth(0.03, 0.3, t)));
  /** Still swinging from the hand that hung it there, then only stirred by the air. */
  const swing = (t: number, { time, still }: Frame) => { const since = Math.max(0, t - GONE); return 0.34 * Math.exp(-since * 26) * Math.cos(since * 150) + (still ? 0 : Math.sin(time * 1.15) * 0.012); };
  const eye = (t: number, { portrait, time, still }: Frame): Pose => {
    // in the storm: beside them, looking across the wind, so they lean one way and the snow flies the other. When they see the light we let them go
    const at = WAY.at(Math.min(walked(t), SEEN)), g = ground(at.x, at.z), az = (portrait ? 14 : 27) * RAD, far = away(t, portrait), shake = still ? 0 : storm(t) * 0.022;
    return {
      pos: [at.x - Math.sin(az) * far + Math.sin(time * 5.3) * shake, g + 1.12 + Math.sin(time * 6.7 + 1) * shake, at.z + Math.cos(az) * far],
      look: [at.x, g + 1.0 + Math.sin(time * 4.1) * shake * 0.6, at.z], fov: portrait ? 46 : 42,
      shift: portrait ? [lerp(0.1, 0.32, smooth(0.27, 0.36, t)), -0.12] : [lerp(0.12, 0.26, smooth(0.03, 0.3, t)), -0.06], focus: [far, 1.3, 0.35],
    };
  };

  const stage: Stage = {
    id: "window",
        trail: WAY,
    tall: 12.6,
    object: group,
    rise: drift,
    relief: { uniforms: relief, glsl: treeShadows(TREES) + RELIEF },
    async load(context: StageContext) {
      own.uInside.value = await context.texture("pane.webp");
      const uniforms = { ...context.shared, ...own };
      house = new THREE.Mesh(hut(), new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: HUT_VERT, fragmentShader: HUT_FRAG, uniforms, side: THREE.DoubleSide }));
      trees = new Trees(TREES, context.shared);
      trees.uniforms.uLoad.value = 1;
      // plastered by the storm, but in their own shade, darker than the open snow, so the hut is the light thing among them
      Object.assign(trees.uniforms, { uAmbient: gloom, uMoonCol: moonshine, uFog: mist });
      // drawn over the finished world without touching the distances it keeps in alpha
      const air = new THREE.Mesh(squares(context.quality.tier === "low"), new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3, vertexShader: AIR_VERT, fragmentShader: AIR_FRAG, uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      }));
      house.frustumCulled = air.frustumCulled = false;
      group.add(house, trees.mesh, air);
    },
    walker(t): Steps | null {
      const wild = storm(t), s = walked(t);
      // the wind fills their prints as fast as they make them, until it drops
      const steps: Steps = { s, from: walked(Math.min(t, 0.31)) - STEP * 6, lean: lerp(0, 1, smooth(0.36, 0.26, t)), raise: 0.75 * smooth(0.325, 0.36, t) * (1 - smooth(0.42, 0.5, t)), power: carried(t), reach: lerp(2.0, 1.35, wild), glow: 0.07 * (1 - smooth(0.26, 0.3, t) * (1 - smooth(0.41, 0.44, t))) * (1 - smooth(0.485, 0.515, t)) };
      // indoors: too small to see or to cost anything, but still there, so the prints they left stay in the snow. Once those are out of the picture, nobody
      if (t < GONE) return steps;
      return t < 0.92 ? { ...steps, s: HOME, size: 0.01 } : null;
    },
    lamp(t, frame): Lamp | null {
      if (t < GONE) return null;
      const a = swing(t, frame);
      return { pos: [HOOK[0] + Math.sin(a) * DROP, HOOK[1] - Math.cos(a) * DROP, HOOK[2]], reach: frame.portrait ? lerp(1.5, 0.85, smooth(0.62, 0.86, t)) : 1.5, power: hung(t), size: 0.05 * (1 - smooth(0.61, 0.69, t)) };
    },
    update(t, frame) {
      const wild = storm(t);
      own.uRoom.value.y = smooth(0.68, 0.94, t);
      own.uStorm.value.set(wild, away(t, frame.portrait), 1.25 * smooth(0.29, 0.36, t) * (1 - smooth(0.36, 0.52, t) * 0.8) * (1 - smooth(0.6, 0.8, t)), 0.3 * wild);
      if (wild > 0) {
        const { pos, look } = stage.pose(t, frame), fx = look[0] - pos[0], fz = look[2] - pos[2], l = Math.hypot(fx, fz);
        SHEETS.forEach(([d], i) => {
          const far = away(t, frame.portrait) + d;
          let top = -9;
          for (let k = -2; k <= 2; k++) top = Math.max(top, ground(pos[0] + ((fx - fz * k * 0.36) / l) * far, pos[2] + ((fz + fx * k * 0.36) / l) * far));
          own.uSnowline.value[i] = top;
        });
      }
      own.uFall.value = smooth(0.44, 0.56, t);
      own.uLit.value = hung(t);
      own.uHook.value.w = swing(t, frame);
      if (trees) trees.uniforms.uSway.value = lerp(0.35, 2.4, wild);
      if (house && trees) house.visible = trees.mesh.visible = t > 0.295;
      // the storm lets go of the window first, then of the corners and the chimney, and of the trees last
      own.uClear.value = clamp01((t - 0.3) / 0.14);
      const veil = 1 - smooth(0.32, 0.45, t);
      mist.value.set(lerp(lerp(0.036, 0.075, wild), 0.7, veil * veil), lerp(0.045, 0, veil));
      gloom.value.set(...mix3(DUSK.ambient, BLIZZARD.ambient, wild)).multiplyScalar(lerp(0.36, 1, wild));
      moonshine.value.set(...NIGHT.moonTint).multiplyScalar(lerp(0.045, 0.62, wild));
      // eyes get used to the bright glass, so the snow in front of it seems to dim as we come close
      const near = smooth(0.62, 0.86, t), far = frame.portrait ? lerp(6, 0.95, near) : lerp(6, 3.2, near);
      const spill = (smooth(0.3, 0.36, t) * lerp(1, frame.portrait ? 0.5 : 0.7, near)) / (t < GONE ? carried(t) : hung(t)), shade = smooth(0.3, 0.42, t), door = smooth(0.535, 0.55, t) * (1 - smooth(0.575, 0.6, t));
      const was = relief.uSpill.value, shape = was.y !== shade;
      if (!shape && Math.abs(spill - was.x) + Math.abs(door - was.z) + Math.abs(far - was.w) < 1e-3) return false;
      was.set(spill, shade, door, far);
      return shape ? "shape" : "glow";
    },
    pose(t, frame): Pose {
      // the whole hut, once; then one straight line from there to the glass, faster and faster
      const seen: Pose = frame.portrait
        ? { pos: [-0.3, FLOOR + 1.62, 10.6], look: [0, FLOOR + 1.6, PANE.z], fov: 50, shift: [0.16, 0.2] }
        : { pos: [-0.35, FLOOR + 1.62, 9.6], look: [0, FLOOR + 1.62, PANE.z], fov: 37, shift: [0.16, -0.09] };
      if (t <= 0.555) return path([[0.335, eye(t, frame)], [0.555, seen]], t);
      const go = through([[0.555, 0, 0], [1, 1, 3.4]], t), aim = smooth(0, 1, go), from = seen.pos[2] - PANE.z, far = from * Math.pow((frame.portrait ? CLOSE.tall : CLOSE.wide) / from, go), y = lerp(seen.look[1], PANE.y, aim);
      return { pos: [lerp(seen.pos[0], PANE.x, aim), lerp(seen.pos[1], PANE.y, aim), PANE.z + far], look: [PANE.x, y, PANE.z], fov: lerp(seen.fov, frame.portrait ? 54 : 44, aim), shift: [lerp(seen.shift![0], 0, aim), lerp(seen.shift![1], 0, aim)] };
    },
    air(t): Partial<Air> {
      const wild = storm(t);
      return {
        moonAz: lerp(64, 33, wild), moonEl: lerp(22, 14, wild), moonPower: lerp(0.13, 0.62, wild), glow: lerp(1, 1.6, wild), hand: 0.15,
        zenith: mix3(DUSK.zenith, BLIZZARD.zenith, wild), horizon: mix3(DUSK.horizon, BLIZZARD.horizon, wild), ambient: mix3(DUSK.ambient, BLIZZARD.ambient, wild),
        fog: haze(wild), snow: lerp(lerp(0.05, 0.2, smooth(0.68, 0.84, t)), 1, wild), wind: lerp(0.8, 12, wild), grains: lerp(0.2, 0.5, wild), dust: 0.25 * (1 - wild),
        halo: 0, ring: 0, stars: 0.3 * (1 - wild), exposure: 1, contrast: 0.42,
      };
    },
  };
  // the place before this one has already been a storm, so the film comes in when most of this one is over
  const late = (t: number) => lerp(0.13, 1, t);
  return {
    ...stage, walker: (t, frame) => stage.walker!(late(t), frame), lamp: (t, frame) => stage.lamp!(late(t), frame), update: (t, frame) => stage.update!(late(t), frame), pose: (t, frame) => stage.pose(late(t), frame), air: (t, frame) => stage.air!(late(t), frame),
  };
}
