import * as THREE from "three";
import { ground } from "../land";
import { Beams, Glows } from "../lights";
import { Model, Props } from "../model";
import { Puffs, type Puff } from "../puffs";
import { Sign } from "../signs";
import { Trail } from "../trail";
import { Trees, type Tree } from "../trees";
import type { Air, Change, Frame, Pose, Stage, StageContext, Steps, V3 } from "../types";
import { clamp01, lerp, mix3, path, smooth, swing, widen } from "../types";
import { INK, phrase } from "../writing";

/**
 * The night train. The train is the work, its five carriages are the files, one round is one run of the tests. Under the signal
 * bridge every carriage is checked and its windows light up; when all five are lit the signal drops to green. Then one of them is
 * changed: its boards turn over, one after another, and come out in another colour. It is no longer the train that was tested, and
 * it has to go round again.
 */

const RAD = Math.PI / 180;

// ---- the line ------------------------------------------------------------------------------------------------------

/** The ring lies round 0, 0. Angles are counted from the front, nearest to the camera, the way the train goes: to the right, and round the back. */
const R = 11.5, LAP = 2 * Math.PI * R;
const IN = -50 * RAD, BRIDGE = 52 * RAD, OUT = 64 * RAD;
/** Height of the bed the sleepers lie on, of the snow beside it, and of the top of the rails above the bed. */
const BED = 0.22, SNOW = 0.46, RAIL = 0.17;
const onRing = (a: number, r = R) => [Math.sin(a) * r, Math.cos(a) * r] as const;

/** Distances along the whole way, in metres: a line in, the ring twice and a bit, a line out. */
const INTO = 50, ALONG = 130, AT = INTO + (BRIDGE - IN) * R, LEAVE = INTO + (OUT - IN) * R + 2 * LAP, END = LEAVE + ALONG;
const GATE = LEAVE + 60;

type Spot = { x: number; y: number; z: number; fx: number; fz: number };

/** Everything on wheels takes its place from this: where the track is after so many metres. */
class Way {
  private step = 0.25;
  private p: Float32Array;
  readonly count: number;
  constructor() {
    const n = (this.count = Math.floor(END / this.step) + 1), p = (this.p = new Float32Array(n * 3)), high = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const [x, z] = Way.plan(i * this.step), [ax, az] = Way.plan(i * this.step + 0.1), l = Math.hypot(ax - x, az - z), sx = -(az - z) / l, sz = (ax - x) / l;
      p[i * 3] = x; p[i * 3 + 2] = z;
      for (const side of [-1.7, -0.8, 0, 0.8, 1.7]) high[i] = Math.max(side === -1.7 ? -9 : high[i], ground(x + sx * side, z + sz * side) + 0.04);
      high[i] = Math.max(high[i], BED);
    }
    // a railway does not follow every bump: the highest ground nearby, made smooth twice over
    const wide = (from: Float32Array, reach: number, how: (a: number, b: number) => number, first: number) => from.map((_, i) => { let a = first; for (let k = -reach; k <= reach; k++) a = how(a, from[Math.min(n - 1, Math.max(0, i + k))]); return a; });
    let h = wide(high, 9, Math.max, -9);
    for (let k = 0; k < 2; k++) h = wide(h, 10, (a, b) => a + b, 0).map((v) => v / 21);
    for (let i = 0; i < n; i++) p[i * 3 + 1] = lerp(BED, h[i], smooth(15, 22, Math.hypot(p[i * 3], p[i * 3 + 2])));
  }
  private static plan(d: number): readonly [number, number] {
    if (d >= INTO && d <= LEAVE) return onRing(IN + (d - INTO) / R);
    const a = d < INTO ? IN : OUT, past = d < INTO ? d - INTO : d - LEAVE, [x, z] = onRing(a);
    return [x + Math.cos(a) * past, z - Math.sin(a) * past];
  }
  at(d: number): Spot {
    const f = Math.min(this.count - 1.001, Math.max(0, d / this.step)), i = Math.floor(f), k = f - i, p = this.p, j = i * 3, x = lerp(p[j], p[j + 3], k), z = lerp(p[j + 2], p[j + 5], k);
    let fx = p[j + 3] - p[j], fz = p[j + 5] - p[j + 2];
    if (d >= INTO && d <= LEAVE) { const a = IN + (d - INTO) / R; fx = Math.cos(a); fz = -Math.sin(a); }
    const l = Math.hypot(fx, fz) || 1;
    return { x, y: lerp(p[j + 1], p[j + 4], k), z, fx: fx / l, fz: fz / l };
  }
  /** A point beside the track, `side` metres to the right of it. */
  beside(d: number, side: number, up = 0): V3 {
    const p = this.at(d);
    return [p.x - p.fz * side, p.y + up, p.z + p.fx * side];
  }
}

/** A vehicle on its two axles: its middle at rail height, its heading, and how much it climbs. */
type Seat = { x: number; y: number; z: number; turn: number; pitch: number; c: number; s: number };
const seat = (way: Way, d: number, base: number): Seat => {
  const a = way.at(d + base / 2), b = way.at(d - base / 2), l = Math.hypot(a.x - b.x, a.z - b.z) || 1;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + RAIL, z: (a.z + b.z) / 2, turn: Math.atan2(a.z - b.z, a.x - b.x), pitch: Math.atan2(a.y - b.y, l), c: (a.x - b.x) / l, s: (a.z - b.z) / l };
};
/** Where a point of a vehicle is in the world. */
const of = (q: Seat, [x, y, z]: V3): V3 => [q.x + q.c * x - q.s * z, q.y + y + x * q.pitch, q.z + q.s * x + q.c * z];

/** How far behind the nose of the engine everything is. */
const CARS = 5, ENGINE = 2.5, TENDER = 5.55, FIRST = 8.75, PITCH = 3.9, DECK = 1.46;
const behind = (k: number) => FIRST + PITCH * k;
const PLATFORM = behind(CARS - 1) + DECK;
/** The one that is changed. */
const HIT = 2;

// ---- when ----------------------------------------------------------------------------------------------------------

/** A curve through [progress, value, slope]: nothing this heavy starts or stops at once. */
type Knot = readonly [number, number, number];
function through(knots: readonly Knot[], t: number) {
  if (t <= knots[0][0]) return knots[0][1] + (t - knots[0][0]) * knots[0][2];
  for (let i = 1; i < knots.length; i++) {
    const [b, y1, m1] = knots[i];
    if (t > b) continue;
    const [a, y0, m0] = knots[i - 1], w = b - a, k = (t - a) / w, q = k * k, c = q * k;
    return y0 * (2 * c - 3 * q + 1) + m0 * w * (c - 2 * q + k) + y1 * (3 * q - 2 * c) + m1 * w * (c - q);
  }
  const [b, y, m] = knots[knots.length - 1];
  return y + (t - b) * m;
}
const STAND = 2.4;
/** Where the keeper of the signal stands, and is picked up. */
const KEEPER = AT + 2 * LAP + 1.2;
const KNOTS: readonly Knot[] = [
  [0, INTO - 0.5, 120], [0.115, AT - 1, 180], [0.15, AT + 6.2, 235], [0.235, AT + 26.5, 260], [0.342, AT + LAP - STAND, 0],
  [0.6, AT + LAP - STAND, 0], [0.655, AT + LAP + 7.4, 220], [0.735, AT + LAP + 26, 270], [0.835, AT + 2 * LAP - STAND, 0],
  [0.855, AT + 2 * LAP - STAND, 0], [0.93, KEEPER + PLATFORM, 520], [1, KEEPER + PLATFORM + 36, 470],
];
/** The nose of the engine, in metres along the way. While this place comes and goes the train keeps rolling. */
const nose = (t: number, pass: number) => through(KNOTS, t) + (pass < 0 ? 58 * pass : 100 * pass);
/** The boards begin to turn here. From then on it runs on the clock, because nobody turns half a board. */
const FALL = 0.479, GREEN = 0.357, GO = 0.838;

// ---- the forest ----------------------------------------------------------------------------------------------------

/** The tall one beside the place where the train waits. */
const FIR: Tree = (() => { const [x, z] = onRing(-54 * RAD, 14.1); return { x, z, height: 13.6, width: 0.7, turn: 0.7 }; })();

function forest(thin: boolean) {
  const near: Tree[] = [], far: Tree[] = [];
  let seed = 77;
  const rand = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const [ix, iz] = onRing(IN), [ox, oz] = onRing(OUT);
  /** Distance to one of the two straight lines. */
  const aside = (x: number, z: number, px: number, pz: number, dx: number, dz: number) => { const s = Math.max(0, (x - px) * dx + (z - pz) * dz); return Math.hypot(x - px - dx * s, z - pz - dz * s); };
  const free = (x: number, z: number, room: number) => {
    if (Math.hypot(x, z) < 15.6 || Math.hypot(x - FIR.x, z - FIR.z) < 3) return false;
    if (aside(x, z, ix, iz, -Math.cos(IN), Math.sin(IN)) < room || aside(x, z, ox, oz, Math.cos(OUT), -Math.sin(OUT)) < room) return false;
    // the side the camera is on stays open, with a few trees at its edges
    if (Math.hypot(x - 17, z - 13) < 8) return false;
    return !(z > 3 && Math.abs(x) < 13.5 + Math.max(0, z - 8) * 0.55) && z < 34;
  };
  const sow = (into: Tree[], from: number, to: number, gap: number, low: number, tall: number) => {
    for (let z = -to; z < 34; z += gap) for (let x = -to; x < to; x += gap) {
      const px = x + (rand() - 0.5) * gap * 0.75, pz = z + (rand() - 0.5) * gap * 0.75, h = low + rand() * tall, w = 0.95 + rand() * 0.3, turn = rand() * 6.28, r = Math.hypot(px, pz);
      if (r >= from && r < to && free(px, pz, 5.0 + rand() * 0.9)) into.push({ x: px, z: pz, height: h, width: w, turn });
    }
  };
  sow(near, 15.6, 25, 3.3, 7.5, 5.5);
  sow(far, 25, thin ? 58 : 74, thin ? 6.2 : 5.55, 9, 6.5);
  return { near, far };
}

/** Every whorl of boughs is open in the middle. From above that shows, so each is drawn up into a point inside the one above it. */
function pointed(trees: Trees, reach: number) {
  const at = trees.mesh.geometry.getAttribute("position"), tip = trees.mesh.geometry.getAttribute("aTip");
  for (let i = 0; i < at.count; i++) if (tip.getX(i) === 0 && at.getY(i) > 0.31) at.setXYZ(i, 0, at.getY(i) + reach, 0);
  return trees;
}

// ---- the snow ------------------------------------------------------------------------------------------------------

const f = (x: number) => x.toFixed(4);
/** The moon stands low behind the trees on the left. */
const MOON = -34, MX = Math.sin(MOON * RAD), MZ = -Math.cos(MOON * RAD);
/** The search for shadows takes long strides far from a tree and would step over the edge of a cone, so in here trees are short ridges that run along the light. The shadow is the same, without holes. */
const ridges = (trees: readonly Tree[]) => /* glsl */ `
float trees(vec2 p) {
  p += (vec2(noise(p * .62), noise(p * .62 + 40.)) - .5) * .7;
  vec2 q = vec2(dot(p, vec2(${f(-MZ)}, ${f(MX)})), dot(p, vec2(${f(MX)}, ${f(MZ)}))); float h = 0.;
${trees.filter((t) => Math.max(Math.abs(t.x), Math.abs(t.z)) < 23).map((t) => `  h = max(h, ${f(t.height)} * (1. - length(vec2(q.x - ${f(t.x * -MZ + t.z * MX)}, max(abs(q.y - ${f(t.x * MX + t.z * MZ)}) - 1.2, 0.))) / ${f(t.height * 0.19 * (t.width ?? 1))}));`).join("\n")}
  float tier = h / 1.15, k = floor(tier);
  return mix(h, (k + smoothstep(.1, .5, tier - k)) * 1.15, .7) * smoothstep(0., 1.6, h);
}`;
/** What never changes is drawn once: how much snow makes the clearing level, how high the trees are, how far it is to the track, and how far to the lines that lead in and out. */
const still = (trees: readonly Tree[]) => {
  const [ix, iz] = onRing(IN), [ox, oz] = onRing(OUT);
  return /* glsl */ `
${ridges(trees)}
const mat2 T2 = mat2(.8, -.6, .6, .8);
float land(vec2 p) { float r = dot(p, p), far = r / (r + 1500.), A = .62 + 3.3 * far; return noise(p * .043 + 3.1) * A + noise(T2 * p * .105 + 17.) * .40 * A + noise(T2 * T2 * p * .26 + 41.) * .06 - .47 - 2.3 * far; }
// the ripples of the open plain (see field.ts) do not reach in here, so they are buried again
float train(float x) { x = fract(x); return x < .76 ? smoothstep(0., .76, x) : smoothstep(1., .76, x); }
float ripples(vec2 p) {
  vec2 w = vec2(.86, .51), q = vec2(dot(p, w), dot(p, vec2(-w.y, w.x)));
  float bend = (noise(p * .075 + 9.) - .5) * 7. + (noise(p * .23 + 3.) - .5) * 1.7 + (noise(vec2(q.x * .5, q.y * 1.1)) - .5) * .34;
  float here = smoothstep(.40, .78, noise(p * .115 + 30.)), fine = train((q.x + bend) * 1.18) * .0135 * here * (.45 + 1.1 * noise(p * .6 + 5.));
  float tongue = 1. - abs(2. * noise(vec2(q.x * .15 + 4., (q.y + bend * .4) * .62)) - 1.), edge = 1. - abs(2. * noise(vec2(q.x * .34 + 14., (q.y + bend * .3) * 1.6)) - 1.);
  return (fine + (tongue * tongue * tongue * .050 + edge * edge * edge * .012) * (1. - .6 * here)) * smoothstep(20.5, 8., length(p) + (noise(p * .16 + 70.) - .5) * 13.);
}
float line(vec2 p, vec2 a, vec2 d) { return length(p - a - d * max(dot(p - a, d), 0.)); }
vec4 bake(vec2 p) {
  float lines = min(line(p, vec2(${f(ix)}, ${f(iz)}), vec2(${f(-Math.cos(IN))}, ${f(Math.sin(IN))})), line(p, vec2(${f(ox)}, ${f(oz)}), vec2(${f(Math.cos(OUT))}, ${f(-Math.sin(OUT))})));
  float ring = abs(length(p) - ${f(R)}), d = min(ring, lines);
  float soft = (noise(p * .33 + 2.) - .5) * .20 + (noise(p * 1.1 + 6.) - .5) * .05, calm = smoothstep(1.4, 3.6, d);
  float keep = smoothstep(20.2, 16.2, length(p));
  return vec4((${f(SNOW)} + soft * calm - land(p) - ripples(p)) * keep, trees(p), d, lines);
}
`;
};

/** The name lies in the snow inside the ring, bent like a rainbow, its letters drawn out away from the camera so they stand upright for it. Upright screens get it in two rows. */
const NAME = { cap: 1.0, long: 3.7, middle: 16.0, radius: 18.6 }, ROWS = { cap: 1.5, long: 2.0, first: -1.9, second: 2.1 };
const TEXT = phrase("loop", "Loop Engineering"), SPLIT = TEXT.letters[5], LOOP_END = TEXT.letters[4];

const RELIEF = /* glsl */ `
${INK}
uniform sampler2D uStill, uWords; uniform vec4 uBox; uniform vec3 uLine;
uniform vec4 uCar[6];  // x, z, and which way it is heading; the last one is the engine
uniform float uLit[6];
uniform vec4 uTold;    // the name: how much of it is lit, how much has gone out again; 1 on upright screens; snow that has slid off a roof
uniform vec2 uHeap;
/** Letters of the name: distance to their edge in capital heights, and how far along the name we are. */
vec2 name(vec2 p) {
  vec2 q;
  if (uTold.z > .5) {
    bool top = p.y < ${f((ROWS.first * 0.45 + (ROWS.second - ROWS.cap * ROWS.long) * 0.55))};
    q = top ? vec2(p.x / ${f(ROWS.cap)} + ${f(LOOP_END / 2)}, (${f(ROWS.first)} - p.y) / ${f(ROWS.cap * ROWS.long)}) : vec2(p.x / ${f(ROWS.cap)} + ${f((TEXT.length + SPLIT) / 2)}, (${f(ROWS.second)} - p.y) / ${f(ROWS.cap * ROWS.long)});
    if (top ? q.x > ${f(LOOP_END + 0.2)} : q.x < ${f(SPLIT - 0.2)}) return vec2(-.41, 0.);
  } else {
    vec2 c = vec2(p.x, ${f(NAME.middle)} - p.y); float r = length(c);
    q = vec2(atan(c.x, c.y) * ${f(NAME.radius / NAME.cap)} + ${f(TEXT.length / 2)}, (r - ${f(NAME.radius)}) / ${f(NAME.cap * NAME.long)});
  }
  if (q.y < -.75 || q.y > 1.5) return vec2(-.41, 0.);
  return vec2(ink(uWords, uBox, uLine, q), q.x / ${f(TEXT.length)});
}
vec4 relief(vec2 p) {
  vec4 s = texture(uStill, p / uPatch + .5); float r = length(p), keep = smoothstep(20.2, 16.2, r);
  float rough = (noise(p * 2.7) - .5) * .30 + (noise(p * 7.) - .5) * .12, d = s.b + rough * smoothstep(.7, 1.2, s.b);
  // the train keeps its way open: a cutting with steep walls, and what the plough threw up beside it
  float cut = smoothstep(1.62, 1.28, d), lumps = noise(p * 5.3) * .5 + noise(p * 11.7 + 4.) * .5;
  float h = s.r - cut * (${f(SNOW - BED)} - .075) * keep + (.17 * exp(-pow((d - 1.95) / .34, 2.)) * (.55 + .9 * lumps) + (lumps - .5) * .05 * cut) * keep;
  // out here a bank made of its own snow carries the line
  h -= .30 * smoothstep(15.6, 16.6, r) * smoothstep(2.9, 2.2, s.a) * keep;
  float ice = cut * .22, held = 0.;
  if (r < 10.3) {
    vec2 n = name(p); float wide = .055 + .02 * lumps, in_ = smoothstep(-.045, .075, n.x + (lumps - .5) * .03);
    float lit = smoothstep(-.02, .035, uTold.x * 1.06 - n.y) * (1. - smoothstep(-.10, .04, uTold.y * .84 - .12 - abs(n.y - .5) + (noise(p * 1.7) - .5) * .10));
    h -= .26 * in_ * smoothstep(10.3, 9.8, r); ice = max(ice, in_ * .5);
    h += .035 * exp(-pow((n.x + .11) / .06, 2.));
    held += lit * (in_ * (.30 + .28 * smoothstep(.0, .11, n.x)) * mix(.78, 1.2, lumps) + .042 * exp(min(n.x, 0.) * 9.));
  }
  // what has come down off the roof lies on both sides of the track
  vec2 heap = p - uHeap; float fell = uTold.w * smoothstep(2.7, .8, length(heap * vec2(.8, 1.)) + rough * 2.) * smoothstep(1.0, 1.5, s.b);
  h += fell * (.10 + .20 * lumps);
  float stands = max(s.g, 0.);
  for (int i = 0; i < 6; i++) {
    vec4 c = uCar[i]; vec2 v = p - c.xy; if (dot(v, v) > 90.) continue;
    vec2 q = vec2(dot(v, c.zw), dot(v, vec2(-c.w, c.z))); float b = abs(q.y), a = abs(q.x), half_ = i == 5 ? 2.9 : 1.8;
    float body = smoothstep(half_ + .08, half_ - .08, a) * smoothstep(.92, .78, b);
    stands = max(stands, body * (i == 5 ? 2.2 : 2.5) + (body > 0. ? h : 0.));
    if (uLit[i] <= .001) continue;
    if (i < 5) {
      // light falls out of every window: five bars on the snow that run into one another
      float out_ = max(b - .85, 0.), bars = smoothstep(-.55, .75, cos(q.x / .46 * 6.2832)), run = mix(bars, .55, smoothstep(.3, 2.6, out_));
      held += uLit[i] * run * smoothstep(1.35 + out_ * .55, 1.0 + out_ * .25, a) * smoothstep(.84, 1.0, b) * exp(-out_ / 1.05) * .40 * (.75 + .5 * lumps);
    } else {
      // the lamp in front, and the fire under the cab
      float on = q.x - 2.4, cone = smoothstep(.75 + on * .42, .0, b) * smoothstep(0., 1.6, on) * exp(-on / 4.2);
      held += uLit[i] * (cone * .30 + .13 * exp(-dot(q - vec2(-1.5, 0.), q - vec2(-1.5, 0.)) / 2.1));
    }
  }
  return vec4(h, ice * keep, held * keep, stands > .02 ? stands : 0.);
}
`;

// ---- what is built -------------------------------------------------------------------------------------------------

const IRON: V3 = [0.028, 0.034, 0.036], STEEL: V3 = [0.20, 0.21, 0.22], BRASS: V3 = [0.42, 0.25, 0.085], GREENISH: V3 = [0.020, 0.042, 0.036], TEAK: V3 = [0.17, 0.075, 0.032], OAK: V3 = [0.26, 0.14, 0.066], DARK: V3 = [0.008, 0.008, 0.009];
const LYING: V3 = [0, 0, -Math.PI / 2];

/** Wheels with spokes, turned to roll along x, on both sides of the middle. */
function wheels(m: Model, x: number, r: number, wide: number, part: number, spokes = 9) {
  for (const s of [-1, 1]) m.group({ at: [x, r, s * wide], turn: [Math.PI / 2, 0, 0] }, () => {
    m.lathe([[r - 0.075, -0.045], [r, -0.05], [r, 0.05], [r - 0.075, 0.045], [r - 0.075, -0.045]], { mat: "iron", color: STEEL, part, sides: 26 });
    m.rod(r * 0.2, 0.14, { at: [0, -0.07, 0], mat: "iron", color: IRON, part, sides: 10 });
    for (let i = 0; i < spokes; i++) m.box([r - 0.1, 0.045, 0.05], { turn: [0, (i / spokes) * Math.PI * 2, 0], at: [Math.cos((i / spokes) * Math.PI * 2) * r * 0.52, 0, -Math.sin((i / spokes) * Math.PI * 2) * r * 0.52], mat: "paint", color: [0.10, 0.028, 0.02], part, bevel: 0.01 });
  });
}
const arch = (half: number, y: number, rise: number, long: number, over = 0) => (u: number, v: number): V3 => { const a = (v - 0.5) * 2; return [(u - 0.5) * long, y + rise * Math.sqrt(Math.max(0, 1 - a * a * 0.94)) - over * Math.abs(a), a * half]; };

const DRIVE = 0.48, CRANK = 0.2, ROD = 1.62;
function engine() {
  const m = new Model(), iron = { mat: "iron", color: IRON } as const, paint = { mat: "paint", color: GREENISH } as const, brass = { mat: "iron", color: BRASS } as const;
  m.box([4.0, 0.2, 0.86], { at: [0.05, 0.66, 0], ...iron });
  m.box([3.3, 0.05, 1.5], { at: [0.32, 0.98, 0], ...iron, cap: 0.35 });
  for (const s of [-1, 1]) m.box([3.3, 0.09, 0.03], { at: [0.32, 0.94, s * 0.75], ...brass, bevel: 0.008 });
  // boiler, smokebox and the round door in front
  m.group({ at: [-0.75, 1.56, 0], turn: LYING }, () => {
    m.lathe([[0.55, 0], [0.53, 1.95]], { ...paint, sides: 30 });
    for (const y of [0.12, 0.62, 1.14, 1.66]) m.lathe([[0.54, y - 0.028], [0.565, y - 0.02], [0.565, y + 0.02], [0.54, y + 0.028]], { ...brass, sides: 30 });
    m.lathe([[0.57, 1.95], [0.59, 1.97], [0.59, 2.6], [0.55, 2.65], [0, 2.65]], { ...iron, sides: 30 });
    m.lathe([[0.45, 2.65], [0.44, 2.7], [0.25, 2.78], [0.06, 2.8], [0.05, 2.87], [0, 2.88]], { mat: "iron", color: [0.06, 0.066, 0.07], sides: 26 });
  });
  m.box([0.03, 0.05, 0.5], { at: [2.03, 1.72, -0.1], ...iron }).box([0.03, 0.05, 0.5], { at: [2.03, 1.42, -0.1], ...iron });
  // chimney, steam dome, sand dome, whistle
  m.lathe([[0.25, 2.02], [0.18, 2.16], [0.155, 2.3], [0.17, 2.62], [0.27, 2.8], [0.30, 2.84], [0.30, 2.91], [0.22, 2.93], [0.17, 2.8]], { at: [1.55, 0, 0], ...iron, sides: 22 });
  m.lathe([[0.27, 2.02], [0.215, 2.1], [0.205, 2.3], [0.16, 2.44], [0.08, 2.5], [0, 2.51]], { at: [0.72, 0, 0], ...brass, sides: 22 });
  m.lathe([[0.22, 2.02], [0.17, 2.1], [0.165, 2.22], [0.11, 2.31], [0, 2.34]], { at: [0.05, 0, 0], ...paint, sides: 18, cap: 0.6 });
  m.rod(0.025, 0.28, { at: [-0.5, 2.05, 0.12], ...brass, sides: 8 });
  for (const s of [-1, 1]) {
    m.tube([[-0.7, 1.86, s * 0.52], [1.9, 1.86, s * 0.57]], 0.016, { mat: "iron", color: STEEL, sides: 6 });
    m.group({ at: [1.02, 0.56, s * 0.66], turn: LYING }, () => m.lathe([[0, 0], [0.18, 0.02], [0.2, 0.05], [0.2, 0.58], [0.18, 0.61], [0, 0.62]], { ...paint, sides: 18 }));
    m.box([0.62, 0.3, 0.1], { at: [1.33, 0.82, s * 0.66], ...iron });
  }
  // cab: high enough to stand in, open behind, with the fire in it
  for (const s of [-1, 1]) {
    m.box([1.12, 0.62, 0.05], { at: [-1.32, 1.28, s * 0.76], ...paint });
    m.box([1.12, 0.03, 0.07], { at: [-1.32, 1.6, s * 0.76], ...brass, bevel: 0.008 });
    for (const x of [-0.8, -1.32, -1.85]) m.box([0.06, 0.72, 0.05], { at: [x, 1.94, s * 0.76], ...paint });
    m.box([1.12, 0.09, 0.05], { at: [-1.32, 2.28, s * 0.76], ...paint });
    m.box([0.3, 0.04, 0.16], { at: [-1.5, 0.38, s * 0.72], ...iron }).box([0.3, 0.04, 0.16], { at: [-1.5, 0.64, s * 0.76], ...iron });
  }
  m.box([0.05, 0.95, 1.5], { at: [-0.77, 1.42, 0], ...paint });
  for (const s of [-1, 1]) m.box([0.05, 0.7, 0.26], { at: [-0.77, 1.95, s * 0.62], ...paint }).box([0.02, 0.42, 0.34], { at: [-0.76, 2.02, s * 0.32], mat: "glass", glow: 2 });
  m.sheet(arch(0.93, 2.3, 0.24, 1.5), 4, 14, { at: [-1.36, 0, 0], ...paint, cap: 1, both: true, flip: true });
  m.box([0.04, 0.44, 0.52], { at: [-0.82, 1.3, 0], mat: "iron", color: DARK }).box([0.03, 0.3, 0.38], { at: [-0.85, 1.28, 0], mat: "lamp", glow: 2 });
  // front: beam, buffers, plough, the big lamp
  m.box([0.13, 0.3, 1.62], { at: [2.02, 0.74, 0], mat: "paint", color: [0.12, 0.022, 0.015] });
  for (const s of [-1, 1]) m.group({ at: [2.06, 0.76, s * 0.56], turn: LYING }, () => m.lathe([[0.06, 0], [0.06, 0.18], [0.15, 0.2], [0.15, 0.235], [0, 0.26]], { mat: "iron", color: STEEL, sides: 14 }));
  for (const s of [-1, 1]) m.sheet((u, v) => { const y = 0.06 + v * 0.52, bow = 0.10 * Math.sin(v * Math.PI); return [2.52 - u * 0.5 - v * 0.14 - bow, y, s * (0.02 + u * 0.86)]; }, 6, 6, { mat: "iron", color: [0.075, 0.08, 0.085], both: true });
  m.group({ at: [1.9, 2.3, 0], turn: LYING }, () => {
    m.lathe([[0, -0.16], [0.15, -0.15], [0.19, -0.1], [0.19, 0.12], [0.225, 0.14], [0.225, 0.18], [0.18, 0.18], [0.17, 0.1]], { ...brass, sides: 22 });
    m.lathe([[0.17, 0.12], [0.1, 0.16], [0, 0.17]], { mat: "lamp", glow: 1, sides: 18 });
  });
  m.box([0.2, 0.1, 0.24], { at: [1.86, 2.13, 0], ...iron });
  wheels(m, -0.62, DRIVE, 0.52, 1, 11);
  wheels(m, 0.5, DRIVE, 0.52, 2, 11);
  wheels(m, 1.42, 0.27, 0.5, 3, 7);
  // rods: between the two big wheels, and from the piston
  for (const s of [-1, 1]) {
    m.box([1.24, 0.08, 0.045], { at: [-0.06, DRIVE, s * 0.63], mat: "iron", color: STEEL, part: s > 0 ? 4 : 5, bevel: 0.01 });
    m.box([ROD, 0.065, 0.04], { at: [-0.62 + ROD / 2, DRIVE, s * 0.69], mat: "iron", color: STEEL, part: s > 0 ? 6 : 7, bevel: 0.01 });
  }
  return m.build(64);
}

function tender() {
  const m = new Model(), paint = { mat: "paint", color: GREENISH } as const;
  m.box([2.0, 0.16, 0.9], { at: [0, 0.6, 0], mat: "iron", color: IRON });
  m.box([1.9, 0.8, 1.5], { at: [0, 1.1, 0], ...paint, bevel: 0.05 });
  for (const y of [0.8, 1.46]) m.box([1.92, 0.035, 1.53], { at: [0, y, 0], mat: "iron", color: BRASS, bevel: 0.01 });
  for (const s of [-1, 1]) m.box([1.9, 0.18, 0.05], { at: [0, 1.6, s * 0.77], turn: [s * 0.3, 0, 0], ...paint, cap: 0.7 });
  m.sheet((u, v) => { const x = (u - 0.5) * 1.8, z = (v - 0.5) * 1.36, k = Math.max(0, 1 - (x / 0.95) ** 2) * Math.max(0, 1 - (z / 0.72) ** 2); return [x, 1.46 + 0.42 * Math.sqrt(k) + 0.05 * Math.sin(x * 17 + z * 9) * Math.sin(z * 21 - x * 5) * k, z]; }, 20, 16, { mat: "rock", color: [0.02, 0.021, 0.024], cap: 0.62, flip: true });
  m.box([0.5, 0.06, 0.14], { at: [1.14, 0.56, 0], mat: "iron", color: IRON });
  for (const x of [-0.58, 0.58]) wheels(m, x, 0.3, 0.5, 0, 7);
  for (const s of [-1, 1]) m.box([1.7, 0.14, 0.06], { at: [0, 0.42, s * 0.62], mat: "iron", color: IRON });
  return m.build(48);
}

const PANE = 0.46;
function carriage() {
  const m = new Model(), teak = { mat: "wood", color: TEAK, size: 0.1 } as const, oak = { mat: "wood", color: OAK, size: 0.3 } as const, iron = { mat: "iron", color: IRON } as const;
  m.box([3.5, 0.14, 0.7], { at: [0, 0.5, 0], ...iron });
  m.box([3.46, 0.07, 1.6], { at: [0, 0.62, 0], mat: "wood", color: [0.12, 0.07, 0.04], size: 0.14, grain: "z", cap: 0.5 });
  m.box([2.3, 1.36, 1.44], { at: [0, 1.35, 0], mat: "paint", color: DARK });
  for (const s of [-1, 1]) {
    m.box([2.42, 0.6, 0.06], { at: [0, 0.96, s * 0.77], ...teak, grain: "y" });
    m.box([2.48, 0.06, 0.1], { at: [0, 1.27, s * 0.775], ...oak, bevel: 0.015, cap: 0.75 });
    m.box([2.48, 0.05, 0.08], { at: [0, 0.68, s * 0.775], ...oak });
    for (let i = 0; i <= 5; i++) m.box([i % 5 ? 0.085 : 0.12, 0.66, 0.075], { at: [(i - 2.5) * PANE + (i === 0 ? 0.02 : i === 5 ? -0.02 : 0), 1.62, s * 0.77], ...oak });
    m.box([2.42, 0.17, 0.075], { at: [0, 2.03, s * 0.77], ...teak });
    for (let i = 0; i < 5; i++) {
      m.box([0.4, 0.68, 0.02], { at: [(i - 2) * PANE, 1.62, s * 0.755], mat: "glass", glow: 1, bevel: 0.002 });
      m.box([0.4, 0.028, 0.045], { at: [(i - 2) * PANE, 1.78, s * 0.768], ...oak, bevel: 0.006 });
    }
  }
  for (const e of [-1, 1]) {
    for (const s of [-1, 1]) m.box([0.06, 1.44, 0.5], { at: [e * 1.19, 1.38, s * 0.52], ...teak, grain: "y" });
    m.box([0.05, 0.75, 0.56], { at: [e * 1.18, 1.03, 0], ...oak }).box([0.05, 0.12, 0.56], { at: [e * 1.18, 2.05, 0], ...oak });
    m.box([0.02, 0.6, 0.5], { at: [e * 1.19, 1.7, 0], mat: "glass", glow: 1, bevel: 0.002 });
    // the open platform: railing, posts under the roof, steps, buffers
    for (const s of [-1, 1]) {
      m.rod(0.025, 1.5, { at: [e * 1.68, 0.64, s * 0.74], ...iron, sides: 7 });
      m.tube([[e * 1.68, 1.28, s * 0.74], [e * 1.68, 1.28, s * 0.28]], 0.02, { mat: "iron", color: BRASS, sides: 6 });
      for (let i = 0; i < 4; i++) m.rod(0.011, 0.62, { at: [e * 1.68, 0.64, s * (0.3 + i * 0.13)], ...iron, sides: 5 });
      m.box([0.36, 0.035, 0.2], { at: [e * 1.46, 0.2, s * 0.8], ...oak, cap: 0.6 }).box([0.36, 0.035, 0.18], { at: [e * 1.46, 0.42, s * 0.78], ...oak, cap: 0.5 });
      m.box([0.03, 0.44, 0.05], { at: [e * 1.3, 0.4, s * 0.74], ...iron });
      m.group({ at: [e * 1.74, 0.56, s * 0.5], turn: [0, 0, -e * Math.PI / 2] }, () => m.lathe([[0.045, 0], [0.045, 0.1], [0.11, 0.115], [0.11, 0.14], [0, 0.155]], { mat: "iron", color: STEEL, sides: 10 }));
      m.box([0.95, 0.12, 0.05], { at: [e * 0.95, 0.34, s * 0.56], ...iron });
    }
    for (const x of [0.65, 1.25]) for (const s of [-1, 1]) m.group({ at: [e * x, 0.23, s * 0.46], turn: [Math.PI / 2, 0, 0] }, () => m.lathe([[0, 0.035], [0.06, 0.05], [0.09, 0.02], [0.2, 0.015], [0.23, 0.035], [0.23, -0.035], [0, -0.04]], { mat: "iron", color: STEEL, sides: 16 }));
  }
  // chain and drawbar to whatever is in front
  m.tube(Array.from({ length: 7 }, (_, i): V3 => [1.72 + i * 0.075, 0.5 - Math.sin((i / 6) * Math.PI) * 0.13, 0.1]), 0.022, { ...iron, sides: 5 });
  m.box([0.52, 0.05, 0.07], { at: [1.96, 0.54, 0], ...iron });
  // the round roof, thick at its edge, and the stove pipe
  m.sheet(arch(0.96, 2.1, 0.36, 3.62), 6, 18, { ...iron, cap: 1, flip: true });
  m.sheet(arch(0.94, 2.05, 0.36, 3.6), 4, 14, { mat: "wood", color: [0.10, 0.06, 0.035] });
  for (const s of [-1, 1]) m.box([3.62, 0.075, 0.05], { at: [0, 2.15, s * 0.945], ...oak, bevel: 0.015, cap: 0.7 });
  for (const e of [-1, 1]) m.sheet((u, v) => { const [x, y, z] = arch(0.95, 2.08, 0.37, 3.62)(e > 0 ? 1 : 0, v); return [x, y + (u - 0.5) * 0.08, z]; }, 1, 14, { ...oak, both: true });
  m.rod(0.05, 0.42, { at: [0.72, 2.36, 0.3], ...iron, sides: 9 }).lathe([[0, 0.1], [0.11, 0], [0.09, -0.01]], { at: [0.72, 2.86, 0.3], ...iron, sides: 9, cap: 0.8 });
  return m.build(60);
}

/** Two boards of a carriage's side, seen from the front as they always were, and from behind freshly painted. */
const FLAPS = 12, FLAP = 2.42 / FLAPS, FRESH: V3 = [0.78, 0.75, 0.66];
function flap() {
  const m = new Model();
  m.box([FLAP - 0.006, 0.6, 0.014], { at: [0, 0, 0.007], mat: "wood", color: TEAK, size: 0.1, grain: "y", bevel: 0.002 });
  m.box([FLAP - 0.006, 0.6, 0.014], { at: [0, 0, -0.007], mat: "wood", color: FRESH, size: 0.1, grain: "y", bevel: 0.002 });
  return m.build(12);
}
/** The change goes along a carriage from its back to its front. Everything behind that line is painted, and has shaken off its snow. */
function repainted(cars: Props) {
  const m = cars.mesh.material as THREE.RawShaderMaterial, put = (from: string, a: string, b: string) => { if (!from.includes(a)) throw new Error(`the prop shader no longer says ${a}`); return from.replace(a, b); };
  m.vertexShader = put(put(m.vertexShader, "flat out float vOne;", "flat out float vOne; flat out float vLine;"), "vOne = float(gl_InstanceID);", "vOne = float(gl_InstanceID); vLine = aLit.w;");
  m.fragmentShader = put(put(put(m.fragmentShader, "flat in float vOne;", "flat in float vOne; flat in float vLine;"), "  N = bump(N, h);", `  float fresh = smoothstep(.05, -.05, vQ.x - vLine + (vQ.y - .96) * .12);
  if (m > .5 && m < 1.5) albedo = mix(albedo, vec3(${FRESH.map(f).join(", ")}) * (vCol.r > .2 ? .62 : 1.) * min(albedo / max(vCol, vec3(1e-3)), vec3(1.25)), fresh);
  N = bump(N, h);`), "float lies = vTag.z * uSnowed", "float lies = vTag.z * uSnowed * (1. - fresh)");
}

function lump() {
  const m = new Model();
  // it stops just short of its two poles, where a sheet has no direction and would show a bright spot
  m.sheet((u, v) => { const a = u * Math.PI * 2, b = (0.02 + v * 0.96) * Math.PI, r = 0.42 * (1 + 0.15 * Math.sin(a * 2 + 1) * Math.sin(b) + 0.09 * Math.sin(a * 3 + b * 5) * Math.sin(b)); return [Math.cos(a) * Math.sin(b) * r, Math.cos(b) * r * 0.8, Math.sin(a) * Math.sin(b) * r]; }, 14, 9, { mat: "snow", color: [0.84, 0.88, 0.95] });
  return m.build(16);
}

const ARM: V3 = [-0.16, 7.15, 1.0], RED: V3 = [-0.2, 6.35, 1.0], GO_LAMP: V3 = [-0.2, 5.85, 1.0];
/** The signal bridge. The train comes from -x; the arm reaches out over the track. */
function bridge() {
  const m = new Model(), oak = { mat: "wood", color: [0.15, 0.085, 0.045] as V3, size: 0.2 } as const, iron = { mat: "iron", color: IRON } as const;
  for (const s of [-1, 1]) {
    for (const x of [-0.3, 0.3]) m.box([0.2, 4.4, 0.2], { at: [x, 2.1, s * 1.95], ...oak });
    m.box([1.0, 0.5, 0.62], { at: [0, 0.05, s * 1.95], mat: "stone", color: [0.24, 0.24, 0.23], size: 0.2, cap: 1 });
    for (const y of [1.0, 2.2, 3.4]) m.box([0.56, 0.1, 0.1], { at: [0, y, s * 1.95], ...oak });
    m.box([0.1, 1.7, 0.1], { at: [0, 3.72, s * 1.42], turn: [s * 0.8, 0, 0], ...oak });
  }
  for (const x of [-0.3, 0.3]) { m.box([0.16, 0.3, 4.5], { at: [x, 4.4, 0], ...oak, cap: 0.9 }); m.box([0.08, 0.1, 4.3], { at: [x, 3.75, 0], ...oak }); }
  for (let i = -3; i <= 3; i++) for (const x of [-0.3, 0.3]) m.box([0.06, 0.62, 0.06], { at: [x, 4.06, i * 0.56], turn: [i % 2 ? 0.7 : -0.7, 0, 0], ...oak });
  m.box([0.86, 0.06, 4.6], { at: [0, 4.6, 0], ...oak, size: 0.16, cap: 1 });
  for (const z of [-2.2, -1.1, 0, 2.2]) m.rod(0.02, 0.75, { at: [0.4, 4.6, z], ...iron, sides: 6 });
  m.tube([[0.4, 5.32, -2.2], [0.4, 5.32, 2.2]], 0.02, { ...iron, sides: 6, cap: 0.5 });
  // the mast, a ladder up to its lamps, and the arm
  m.rod(0.085, 3.0, { at: [0, 4.6, 1.0], top: 0.06, ...iron, sides: 12 }).lathe([[0.09, 7.6], [0.09, 7.66], [0.03, 7.72], [0.06, 7.82], [0, 7.95]], { at: [0, 0, 1.0], mat: "iron", color: BRASS, sides: 12 });
  for (const z of [1.35, 1.6]) m.tube([[0.1, 4.6, z], [0.1, 6.7, z]], 0.016, { ...iron, sides: 5 });
  for (let i = 0; i < 8; i++) m.tube([[0.1, 4.8 + i * 0.25, 1.35], [0.1, 4.8 + i * 0.25, 1.6]], 0.012, { ...iron, sides: 5 });
  for (const [y, glow] of [[RED[1], 2], [GO_LAMP[1], 3]] as const) m.group({ at: [-0.02, y, 1.0], turn: [0, 0, Math.PI / 2] }, () => {
    m.lathe([[0, -0.1], [0.2, -0.09], [0.22, 0], [0.22, 0.34], [0.2, 0.34], [0.2, 0.16]], { ...iron, sides: 18 });
    m.lathe([[0.2, 0.14], [0.12, 0.2], [0, 0.22]], { mat: "lamp", color: glow === 2 ? [0.05, 0.004, 0.003] : [0.004, 0.03, 0.012], glow, sides: 16 });
  });
  m.box([0.06, 0.34, 1.75], { at: [ARM[0], ARM[1], ARM[2] - 0.95], mat: "lamp", color: [0.30, 0.29, 0.27], glow: 4, part: 1, bevel: 0.015 });
  m.box([0.066, 0.345, 0.2], { at: [ARM[0], ARM[1], ARM[2] - 1.5], mat: "paint", color: [0.85, 0.85, 0.8], part: 1, bevel: 0.015 });
  m.box([0.07, 0.16, 0.5], { at: [ARM[0], ARM[1], ARM[2] + 0.2], ...iron, part: 1 });
  // three lamps under the beam: this is where a carriage is looked at
  for (const z of [-0.95, 0, 0.95]) m.lathe([[0.15, 0.02], [0.07, 0.12], [0.03, 0.16], [0.02, 0.3]], { at: [0, 3.42, z], ...iron, sides: 12, cap: 0.4 }).lathe([[0, 0], [0.07, 0.01], [0.1, 0.05], [0.1, 0.09]], { at: [0, 3.4, z], mat: "lamp", color: [0.05, 0.04, 0.03], glow: 1, sides: 10 });
  return m.build(64);
}

/** Rails, and the banks of snow that carry the two lines through the forest. All in world coordinates. */
function rails(way: Way) {
  const m = new Model(), steel = { mat: "iron", color: [0.24, 0.25, 0.26] as V3, sides: 5 } as const;
  const run = (from: number, to: number, step: number) => { for (const s of [-0.45, 0.45]) m.tube(Array.from({ length: Math.ceil((to - from) / step) + 1 }, (_, i) => way.beside(Math.min(to, from + i * step), s, RAIL - 0.038)), 0.038, steel); };
  run(INTO, INTO + LAP, 0.6);
  run(6, INTO, 1.5);
  run(LEAVE, GATE + 14, 1.5);
  const bank = (from: number, to: number) => m.sheet((u, v) => {
    const d = lerp(from, to, u), side = (v - 0.5) * 14, b = Math.abs(side), n = Math.sin(d * 1.3 + side) * 0.05 + Math.sin(d * 0.41 + 2 * Math.sign(side)) * 0.07, p = way.beside(d, side);
    const floor = ground(p[0], p[2]) - 0.25, top = p[1] + 0.075 + smooth(1.15, 1.7, b) * 0.24 + n * smooth(1.2, 2, b);
    return [p[0], lerp(top, floor, smooth(1.8, 7, b)), p[2]];
  }, Math.ceil((to - from) / 0.9), 44, { mat: "snow", color: [0.40, 0.46, 0.46], flip: true });
  bank(4, INTO - 10);
  bank(LEAVE + 10, GATE + 1);
  return m.build(90);
}
function sleeper() {
  const m = new Model();
  m.box([0.22, 0.13, 1.5], { at: [0, 0.055, 0], mat: "wood", color: [0.10, 0.062, 0.038], size: 0.12, cap: 0.22, bevel: 0.02 });
  return m.build(20);
}

/** A big dark building at the end of the line with an open gate. Nothing in it is lit. */
function shed() {
  const m = new Model(), stone = { mat: "stone", color: [0.17, 0.175, 0.17] as V3, size: 0.42 } as const, W = 5.6, H = 6.6, w = 2.1, h = 3.1;
  const opening = Array.from({ length: 13 }, (_, i) => { const a = (i / 12) * Math.PI; return [Math.cos(a) * -w, h + Math.sin(a) * w * 0.9] as const; });
  m.group({ turn: [0, -Math.PI / 2, 0] }, () => {
    m.slab([[-W, -4], [-w, -4], ...opening, [w, -4], [W, -4], [W, H], [0, H + 3.6], [-W, H]], 0.7, { ...stone });
    for (let i = 0; i < 11; i++) { const a = ((i + 0.5) / 11) * Math.PI; m.box([0.34, 0.6, 0.86], { at: [Math.cos(a) * (w + 0.28), h + Math.sin(a) * (w * 0.9 + 0.28), 0], turn: [0, 0, a - Math.PI / 2], mat: "rock", color: [0.22, 0.22, 0.21] }); }
    m.lathe([[0, 0], [0.7, 0], [0.7, 0.12]], { at: [0, H + 1.4, -0.36], turn: [Math.PI / 2, 0, 0], mat: "paint", color: DARK, sides: 20 });
  });
  for (const s of [-1, 1]) {
    m.box([16, H + 4, 0.6], { at: [8.2, H / 2 - 2, s * (W - 0.3)], ...stone });
    m.box([17.4, 0.3, 7.4], { at: [7.9, H + 1.75, s * 3.0], turn: [s * 0.565, 0, 0], mat: "wood", color: [0.07, 0.05, 0.035], size: 0.5, grain: "x", cap: 1 });
    // the leaves of the gate stand open, iron on old boards
    m.box([1.9, 5.3, 0.12], { at: [-1.25, 1.7, s * (w + 0.35)], turn: [0, s * 0.35, 0], mat: "wood", color: [0.09, 0.055, 0.032], size: 0.24, grain: "y", cap: 0.5 });
    for (const y of [0.7, 3.4]) m.box([1.9, 0.1, 0.16], { at: [-1.25, y, s * (w + 0.35)], turn: [0, s * 0.35, 0], mat: "iron", color: IRON });
  }
  // inside there is only dark
  m.sheet((u, v) => { const a = v * Math.PI; return [0.1 + u * 14, Math.max(-1, Math.sin(a) * 5.4 - 0.4), Math.cos(a) * 2.9]; }, 2, 14, { mat: "cloth", color: [0.002, 0.002, 0.002], both: true });
  m.box([14, 0.4, 7], { at: [7.3, -0.16, 0], mat: "cloth", color: [0.004, 0.004, 0.004] });
  m.box([0.2, 9, 9], { at: [14, 3, 0], mat: "cloth", color: [0.001, 0.001, 0.001] });
  return m.build(60);
}

// ---- smoke ---------------------------------------------------------------------------------------------------------

type Whiff = { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; from: number; to: number; thick: number; seed: number; hot: number; on: boolean };
/** Steam lives on its own clock: it rises where it was let go, drifts off and thins out, whatever the train does. */
class Smoke {
  readonly all: Whiff[];
  private next = 0;
  constructor(count: number) { this.all = Array.from({ length: count }, (_, i) => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 1, life: 1, from: 0, to: 0, thick: 0, seed: i * 0.377, hot: 0, on: false })); }
  clear() { for (const w of this.all) w.on = false; this.next = 0; }
  /** `ago`: how many seconds before this picture it was let go. */
  puff(at: V3, v: V3, life: number, from: number, to: number, thick: number, hot: number, ago = 0) {
    const w = this.all[this.next++ % this.all.length], j = Math.sin(this.next * 12.9) * 0.5, k = Math.cos(this.next * 7.3) * 0.5;
    w.x = at[0] + j * from * 0.5; w.y = at[1]; w.z = at[2] + k * from * 0.5;
    w.vx = v[0] + j * 0.35; w.vy = v[1] * (1 + j * 0.25); w.vz = v[2] + k * 0.35;
    w.life = life * (1 + k * 0.3); w.age = ago / w.life; w.from = from; w.to = to * (1 + j * 0.3); w.thick = thick; w.hot = hot; w.on = true;
  }
  step(dt: number) {
    const slow = Math.exp(-dt * 1.15);
    for (const w of this.all) {
      if (!w.on) continue;
      w.age += dt / w.life;
      if (w.age >= 1) { w.on = false; continue; }
      w.vx = 0.5 + (w.vx - 0.5) * slow; w.vz = 0.12 + (w.vz - 0.12) * slow; w.vy = 0.42 + (w.vy - 0.42) * slow;
      w.x += w.vx * dt; w.y += w.vy * dt; w.z += w.vz * dt;
    }
  }
}

// ---- the camera ----------------------------------------------------------------------------------------------------

const lookFrom = (pos: V3, look: V3, fov: number, shift: readonly [number, number] = [0, 0], focus?: Pose["focus"]): Pose => ({ pos, look, fov, shift, focus });

export function createLoopStage(): Stage {
  const way = new Way(), group = new THREE.Group(), floats = new THREE.Group();
  const gate = way.at(GATE), stop = AT + LAP - STAND, hit = seat(way, stop - behind(HIT), 1.9), arch_ = seat(way, AT, 0.5);
  const heap = way.beside(stop - behind(HIT), 0.9);

  // The keeper waits beside the track just behind the bridge. When the last platform comes by they step on, and the trail runs on along the rails.
  const post = way.beside(KEEPER, 2.05), trail = new Trail([
    [post[0] + 5, post[2] + 13], [post[0] + 3.2, post[2] + 7], [post[0] + 1.2, post[2] + 2.6], [post[0], post[2]],
    ...[1.2, 2.4, 3.6].map((d) => { const p = way.beside(KEEPER + d, 2.05 * (1 - smooth(0, 3.4, d))); return [p[0], p[2]] as const; }),
    ...Array.from({ length: 34 }, (_, i) => { const p = way.at(KEEPER + 5.5 + i * 3.5); return [p.x, p.z] as const; }),
  ]);
  /** How far along the trail the keeper is beside a point of the track. */
  const stepped = (() => {
    const out: number[] = [];
    let s = 0;
    for (let d = 0; d <= 116; d += 0.5) {
      const off = 2.05 * (1 - smooth(0, 3.4, d)), [x, , z] = way.beside(KEEPER + d, off);
      let best = s, near = 1e9;
      for (let k = d === 0 ? 0 : s; k < (d === 0 ? 24 : s + 2); k += 0.02) { const p = trail.at(k), e = (p.x - x) ** 2 + (p.z - z) ** 2; if (e < near) { near = e; best = k; } }
      out.push((s = best));
    }
    return (d: number) => { const q = Math.min(out.length - 1.001, Math.max(0, d * 2)), i = Math.floor(q); return lerp(out[i], out[i + 1], q - i); };
  })();

  // ---- what is going on at progress t

  const now = { nose: 0, pace: 0, drop: 0, arm: 0, speed: 0, first: true, was: 0, portrait: false, clock: 0, chuff: 0, wisp: 0, pipe: 0 };
  const lit = new Float32Array(CARS), flash = new Float32Array(CARS);
  /** As soon as the first boards turn its own lights go out, and from there the dark runs along the train to both ends. */
  const gone = (k: number) => smooth(0.14 + 0.2 * Math.abs(k - HIT), 0.2 + 0.2 * Math.abs(k - HIT), now.drop);
  /** How far along the carriage the change has come, and when it gets to a place. */
  const TURNED = 1.9, line_ = () => lerp(-TURNED, TURNED + 0.1, clamp01((now.drop - 0.08) / 0.62)), when = (x: number) => 0.08 + 0.62 * ((x + TURNED) / (2 * TURNED + 0.1));
  const wanted = (t: number) => ((t >= GREEN && now.drop < 0.86) || t >= GO ? 1 : 0);

  const seats = Array.from({ length: CARS }, () => hit);
  let front = hit, coal = hit;
  const put = (t: number, frame: Frame) => {
    const d = nose(t, frame.pass);
    front = seat(way, d - ENGINE, 1.5); coal = seat(way, d - TENDER, 1.2);
    for (let k = 0; k < CARS; k++) seats[k] = seat(way, d - behind(k), 1.9);
    return d;
  };

  const uniforms = {
    uStill: { value: null as THREE.Texture | null }, uWords: { value: null as THREE.Texture | null }, uBox: { value: TEXT.box }, uLine: { value: TEXT.line },
    uCar: { value: Array.from({ length: 6 }, () => new THREE.Vector4(99, 99, 1, 0)) }, uLit: { value: new Float32Array(6) }, uTold: { value: new THREE.Vector4() }, uHeap: { value: new THREE.Vector2(heap[0], heap[2]) },
  };
  let loco: Props, box: Props, cars: Props, flaps: Props, lumps: Props, signal: Props, line: Props, house: Props, passed: Sign, changed: Sign;
  let puffs: Puffs, glows: Glows, beams: Beams, smoke: Smoke, low = false;
  const list: Puff[] = [], spare: Puff[] = [];
  /** Where the camera is, and which chapter it is in: the title card shows the name and nothing else. On a phone the words soon slide over the name, and it goes out for them. */
  const eye = { at: [0, 0, 0] as V3, title: false, under: 0 };

  /** Let go whatever leaves the chimney, the cylinders and the stoves in `dt` seconds. `pace` is metres a second, `moved` how far the train really came: whoever goes on fast makes it fly. */
  const breathe = (dt: number, pace: number, t: number, moved = pace * dt) => {
    const chimney = of(front, [1.55, 2.95, 0]), run = Math.min(1, Math.abs(pace) / 4), dir = Math.sign(pace || 1), vx = front.c * pace, vz = front.s * pace;
    // four beats to every turn of the wheels; standing, one slow breath after another. However fast it flies, one breath still touches the next: it has to be as wide as the gap
    const real = Math.max(Math.abs(pace), Math.abs(moved) / dt), rate = Math.min(low ? 30 : 46, 4.2 + real * 1.7), fast = smooth(9, 32, real), wide = Math.max(lerp(0.19, 0.34, run), (real / rate) * 0.66);
    now.chuff += dt * rate;
    while (now.chuff >= 1) {
      now.chuff -= 1;
      const ago = now.chuff / rate, back = moved * Math.min(1, ago / dt);
      smoke.puff([chimney[0] - front.c * back, chimney[1], chimney[2] - front.s * back], [vx * 0.42, lerp(lerp(1.7, 3.3, run), 2.1, fast), vz * 0.42], lerp(lerp(5.0, 3.0, run), 2.2, fast), wide, Math.max(lerp(1.5, 1.6, run), wide * 2), lerp(0.72, 0.86, run) * (0.34 / Math.max(0.34, wide)) ** 0.4, lerp(1, 0.45, fast), ago);
    }
    now.wisp += dt * (1.6 + 5 * run * (1 - run) * 4);
    if (now.wisp >= 1) { now.wisp -= 1; const s = Math.floor(now.clock * 7) % 2 ? 1 : -1; smoke.puff(of(front, [1.65, 0.5, s * 0.8]), [vx * 0.5 - front.s * s * 1.3 * dir, 0.35, vz * 0.5 + front.c * s * 1.3 * dir], 1.5, 0.12, lerp(0.42, 0.75, run), lerp(0.3, 0.6, run), 0); }
    now.pipe += dt * (low ? 3 : 6.5);
    if (now.pipe >= 1) { now.pipe -= 1; const k = Math.floor(now.clock * 6.5) % CARS, q = seats[k]; if (!(k === HIT && t > FALL && now.drop > 0.4)) smoke.puff(of(q, [0.72, 2.88, 0.3]), [q.c * pace * 0.5, 0.75, q.s * pace * 0.5], 2.4, lerp(0.045, 0.14, run), 0.3, lerp(0.4, 0.1, run), 0); }
    now.clock += dt;
    smoke.step(dt);
  };

  const stage: Stage & { trail: Trail } = {
    id: "loop",
    entrance: "flare",
    trail,
    tall: 11,
    object: group,
    floats,
    relief: { uniforms, glsl: RELIEF },
    rise(x, z) {
      // the same level ground as in the relief; the keeper never stands in the cutting
      const keep = 1 - smooth(16.2, 20.2, Math.hypot(x, z));
      return (SNOW - ground(x, z)) * keep;
    },
    async load(context: StageContext) {
      const { shared, quality } = context;
      low = quality.tier === "low";
      const words = await context.texture("words-loop.webp"), { near, far } = forest(low);
      uniforms.uWords.value = words;
      uniforms.uStill.value = context.bake(still([...near, FIR]), 1024);
      const fir = pointed(new Trees([FIR], shared), 0.05), close = pointed(new Trees(near, shared), 0.05), deep = pointed(new Trees(far, shared, "light"), 0.095);
      close.uniforms.uLoad.value = -0.55; deep.uniforms.uLoad.value = -0.5; fir.uniforms.uLoad.value = -0.4;
      close.uniforms.uSway.value = deep.uniforms.uSway.value = fir.uniforms.uSway.value = 0.5;
      group.add(close.mesh, deep.mesh, fir.mesh);

      loco = new Props(engine(), shared, { snowed: 0.8, lamps: 6 });
      box = new Props(tender(), shared, { snowed: 1, shadow: 4 });
      cars = new Props(carriage(), shared, { count: CARS, snowed: 1, shadow: 5 });
      repainted(cars);
      flaps = new Props(flap(), shared, { count: 2 * FLAPS, shadow: 0, snowed: 0 });
      lumps = new Props(lump(), shared, { count: 9, shadow: 0, lamps: 2 });
      signal = new Props(bridge(), shared, { shadow: 5 });
      signal.set(0, { at: [arch_.x, BED, arch_.z], turn: arch_.turn });
      line = new Props(rails(way), shared, { shadow: 0, lamps: 8 });
      // lamps 2 to 6 are carriages: their light falls through five windows, as it does in the ring
      const banks = line.mesh.material as THREE.RawShaderMaterial;
      banks.uniforms.uAlong = { value: new THREE.Vector2(gate.fx, gate.fz) };
      banks.fragmentShader = banks.fragmentShader.replace("uniform float uSnowed;", "uniform float uSnowed; uniform vec2 uAlong;").replace("d /= sqrt(d2);", `d /= sqrt(d2);
    if (i > 1 && i < 7) {
      vec2 w = vP.xz - at.xz; float u = dot(w, uAlong), b = abs(dot(w, vec2(-uAlong.y, uAlong.x))), past = max(b - .85, 0.);
      tint *= mix(smoothstep(-.8, .9, cos(u / .46 * 6.2832)), .5, .7 + .3 * smoothstep(.1, 1.2, past)) * smoothstep(1.5 + past * .6, 1. + past * .25, abs(u)) * smoothstep(.8, 1.1, b);
    }`);
      house = new Props(shed(), shared, { shadow: 5, lamps: 1 });
      house.set(0, { at: [gate.x, gate.y, gate.z], turn: Math.atan2(gate.fz, gate.fx) });
      const spots: number[] = [];
      for (let d = INTO; d < INTO + LAP - 0.3; d += 0.6) spots.push(d);
      for (let d = INTO - 5.4; d > 6; d -= 0.6) spots.push(d);
      for (let d = LEAVE + 5.4; d < GATE + 6; d += 0.6) spots.push(d);
      const ties = new Props(sleeper(), shared, { count: spots.length, shadow: 1, lamps: 2 });
      spots.forEach((d, i) => { const p = way.at(d); ties.set(i, { at: [p.x, p.y, p.z], turn: Math.atan2(p.fz, p.fx) + Math.sin(i * 7.1) * 0.035 }); });
      group.add(loco.mesh, box.mesh, cars.mesh, flaps.mesh, lumps.mesh, signal.mesh, line.mesh, house.mesh, ties.mesh);

      smoke = new Smoke(low ? 88 : 150);
      puffs = new Puffs(low ? 128 : 190, shared);
      // a puff is a round piece of a pattern: where the pattern is thick the circle would show, so it thins out before it gets there
      const steam = puffs.mesh.material as THREE.RawShaderMaterial;
      steam.fragmentShader = steam.fragmentShader.replace("float thick = d *", "float thick = d * smoothstep(1., .55, r2) *");
      glows = new Glows(14, shared);
      beams = new Beams(9, shared);
      passed = new Sign(words, "loop", "tests passed", shared, { tint: [0.16, 1, 0.42], halo: 0.8 });
      changed = new Sign(words, "loop", "a file changed", shared, { tint: [1, 0.12, 0.06], halo: 0.9 });
      floats.add(puffs.mesh, glows.mesh, beams.mesh, passed.mesh, changed.mesh);
    },

    flare(t, frame) { put(t, frame); return of(front, [2.1, 2.3, 0]); },
    walker(t, frame): Steps {
      const platform = nose(t, frame.pass) - PLATFORM, d = Math.max(0, platform - KEEPER), up = smooth(0, 1.6, d), aboard = platform > KEEPER;
      const p = trail.at(stepped(d)), floor = ground(p.x, p.z) + (stage.rise?.(p.x, p.z) ?? 0), deck = way.at(KEEPER + d).y + RAIL + 0.655;
      return {
        s: stepped(d), from: aboard ? 1e6 : 0, stand: true, size: 0.92, y: lerp(0, deck - floor, up),
        // beside the track they face the train; on the platform they look back at us
        turn: -2.1, raise: aboard ? 0.55 : 0.25 + 0.75 * smooth(0.835, 0.86, t),
        power: lerp(1.25, 0.95, up), reach: lerp(3.6, 2.0, up), glow: 0.075,
      };
    },

    update(t, frame): Change {
      const { still: frozen, dt, portrait } = frame, d = put(t, frame), moved = d - now.was, jumped = now.first || Math.abs(moved) > 9;
      now.was = now.nose = d;
      const pace = dt > 0 ? moved / dt : 0;
      now.speed = frozen || jumped ? 0 : lerp(now.speed, Math.max(-14, Math.min(14, pace)), 1 - Math.exp(-dt * 8));

      // the fall
      const least = clamp01((t - 0.505) / 0.06), told = clamp01((t - FALL) / 0.062);
      if (frozen || now.first) now.drop = told;
      else now.drop = Math.max(least, t >= FALL ? Math.min(1, now.drop + dt * 0.45) : Math.max(0, now.drop - dt * 2));
      // the arm is iron: it drops, and bounces once or twice
      const to = wanted(t);
      if (frozen || now.first) { now.arm = to; now.pace = 0; }
      else for (let i = 0; i < 3; i++) { now.pace += ((to - now.arm) * 190 - now.pace * 11) * (dt / 3); now.arm += now.pace * (dt / 3); if (now.arm > 1.0) { now.arm = 1.0; now.pace *= -0.32; } if (now.arm < 0) { now.arm = 0; now.pace *= -0.32; } }
      const back = now.first || portrait !== now.portrait;
      now.first = false; now.portrait = portrait;
      const green = smooth(0.55, 0.9, now.arm), red = 1 - smooth(0.1, 0.45, now.arm);

      // carriages, and with them the name
      let check = 0, one = 0, two = 0;
      for (let k = 0; k < CARS; k++) {
        const c = d - behind(k) - AT, a = smooth(-1.1, 0.9, c), b = smooth(-1.1, 0.9, c - LAP), near = Math.min(Math.abs(c), Math.abs(c - LAP), Math.abs(c - 2 * LAP) + 9 * (t < 0.9 ? 1 : 0));
        lit[k] = Math.max(a * (1 - gone(k)), b);
        flash[k] = Math.exp(-(((c - (c > LAP / 2 ? LAP : 0)) - 0.7) ** 2) / 1.6) * lit[k];
        check = Math.max(check, smooth(2.3, 0.9, near));
        one += a; two += b;
      }
      const fill = t < 0.6 ? one / CARS : two / CARS, out = Math.max(eye.under, t < 0.6 ? smooth(0.45, 0.85, now.drop) : 0);
      const u = uniforms.uTold.value as THREE.Vector4, held = uniforms.uLit.value as Float32Array, pile = smooth(0.24, 0.9, now.drop);
      const shape = back || Math.abs(moved) > 1e-4 || u.w !== pile || u.z !== (portrait ? 1 : 0);
      let glow = u.x !== fill || u.y !== out;
      u.set(fill, out, portrait ? 1 : 0, pile);
      [...seats, front].forEach((q, i) => (uniforms.uCar.value as THREE.Vector4[])[i].set(q.x, q.z, q.c, q.s));
      for (let k = 0; k < CARS; k++) { const v = lit[k] * (1 + 0.6 * flash[k]); if (Math.abs(held[k] - v) > 1e-3) glow = true; held[k] = v; }
      held[5] = 1;

      // the train
      const hideAt = (q: Seat) => ((q.x - gate.x) * gate.fx + (q.z - gate.z) * gate.fz > 12.5 ? 0 : 1), shake = Math.min(1, Math.abs(now.speed) / 6), time = frame.time;
      const rock = (k: number) => Math.sin(time * 5.1 + k * 1.7) * 0.006 * shake;
      loco.set(0, { at: [front.x, front.y, front.z], turn: front.turn, pitch: front.pitch, roll: rock(9), fade: hideAt(front) });
      box.set(0, { at: [coal.x, coal.y, coal.z], turn: coal.turn, pitch: coal.pitch, roll: rock(8), fade: hideAt(coal) });
      // while its boards turn, the carriage shakes a little in its springs
      const thud = now.drop > 0.08 && now.drop < 1 ? Math.sin(now.drop * 150) * smooth(0.08, 0.16, now.drop) * (1 - smooth(0.6, 0.85, now.drop)) : 0, line__ = line_(), third = seats[HIT];
      seats.forEach((q, k) => cars.set(k, { at: [q.x, q.y, q.z], turn: q.turn, pitch: q.pitch, roll: rock(k) + (k === HIT ? thud * 0.007 : 0), fade: hideAt(q), lit: [lit[k] * (1 + 1.1 * flash[k]) * (0.97 + 0.03 * Math.sin(time * 3.1 + k * 2)), 1, 1, k === HIT ? line__ : -9] }));
      for (let i = 0; i < FLAPS; i++) for (const s of [-1, 1]) {
        const x = (i - (FLAPS - 1) / 2) * FLAP, u = clamp01((line__ - x + FLAP / 2) / 1.05), a = Math.PI * u * u * (3 - 2 * u);
        flaps.set(i * 2 + (s > 0 ? 1 : 0), { at: of(third, [x, 0.96, s * (0.815 + 0.1 * Math.sin(a))]), turn: third.turn + (s > 0 ? 0 : Math.PI) + a, pitch: 0, fade: u > 0 && u < 1 ? hideAt(third) : 0 });
      }
      cars.light(1, [1.0, 0.43, 0.105], 1.85);
      const fire = 0.85 + 0.15 * noise1(time * 6), warm: V3 = [1.0, 0.40, 0.09];
      loco.light(1, [1.0, 0.72, 0.38], 7); loco.light(2, warm, 3.6 * fire);
      const roll = -d / DRIVE;
      loco.move(1, [0, 0, roll], [-0.62, DRIVE, 0]); loco.move(2, [0, 0, roll], [0.5, DRIVE, 0]); loco.move(3, [0, 0, -d / 0.27], [1.42, 0.27, 0]);
      for (const [rod, main, turn] of [[4, 6, roll], [5, 7, roll + Math.PI / 2]] as const) {
        const cx = Math.cos(turn) * CRANK, cy = Math.sin(turn) * CRANK;
        loco.move(rod, [0, 0, 0], [0, 0, 0], [cx, cy, 0]);
        loco.move(main, [0, 0, -Math.asin(cy / ROD)], [-0.62, DRIVE, 0], [cx, cy, 0]);
      }

      // the signal, and the light a carriage is looked at in
      signal.move(1, [now.arm * 0.92, 0, 0], ARM);
      signal.light(1, [1, 0.62, 0.26], 0.35 + 7 * check); signal.light(2, [1, 0.035, 0.012], 9 * red); signal.light(3, [0.05, 1, 0.32], 7 * green);
      signal.light(4, [lerp(0.55, 0.02, green), lerp(0.02, 0.5, green), lerp(0.01, 0.16, green)], 1);
      const under = of(arch_, [0, 3.2 - RAIL, 0]), redAt = of(arch_, [RED[0] - 0.2, RED[1] - RAIL, RED[2]]), goAt = of(arch_, [GO_LAMP[0] - 0.2, GO_LAMP[1] - RAIL, GO_LAMP[2]]);
      const shown = mix3([1.5 * red, 0.05 * red, 0.02 * red], [0.05, 1.3, 0.45], green), sees = red + green > 0.1 ? 1 : 0;
      for (const thing of [loco, box, cars, signal, line]) {
        thing.lamp(0, of(arch_, [-0.9, 5.9, 0.4]), 2.6, [shown[0] * sees * 1.7, shown[1] * sees * 1.3, shown[2] * sees * 1.3]);
        thing.lamp(1, under, 1.9, [3.4 * check, 1.6 * check, 0.55 * check]);
      }
      loco.lamp(2, of(front, [-1.15, 1.45, 0]), 1.0, [5 * fire, 1.7 * fire, 0.4 * fire]);
      // what the lamp throws on the snow comes back up and finds the face of the engine
      loco.lamp(3, of(front, [4.4, 0.5, 0.3]), 2.0, [1.9, 1.2, 0.55]);
      // embers under the grate, and the snow beside the track
      loco.lamp(4, of(front, [-0.95, 0.34, 0]), 0.9, [6 * fire, 2.1 * fire, 0.4 * fire]);
      loco.lamp(5, of(front, [0.6, 0.6, -2.6]), 2.0, [2.1, 1.7, 1.2]);
      box.lamp(2, of(front, [-1.6, 1.6, 0]), 1.5, [4 * fire, 1.4 * fire, 0.3 * fire]);
      // the banks along the line hold no light of their own, so every carriage lights them itself, and the lamp in front does the rest
      seats.forEach((q, k) => line.lamp(2 + k, of(q, [0, 1.5, 0]), 2.3, [6.4 * lit[k], 2.5 * lit[k], 0.62 * lit[k]]));
      line.lamp(7, of(front, [4.5, 1.2, 0]), 4, [2.4, 1.6, 0.8]);

      // the snow on its roof slides off to both sides as the change goes by underneath
      for (let i = 0; i < 9; i++) {
        const x = lerp(-1.55, 1.55, (i + 0.5) / 9), s = i % 3 === 1 ? -1 : 1, k = clamp01((now.drop - when(x) - 0.02) / 0.2), from = of(hit, [x, 2.42, s * 0.62]), edge = of(hit, [x + 0.05, 2.12, s * 1.06]), down = of(hit, [x + 0.12 * Math.sin(i * 5), 0, s * (1.62 + 0.14 * (i % 4))]);
        const slide = Math.min(1, k / 0.35), fall = Math.max(0, (k - 0.35) / 0.65), at = mix3(mix3(from, edge, slide * slide), [down[0], SNOW + 0.06, down[2]], fall);
        lumps.set(i, { at: [at[0], lerp(lerp(from[1], edge[1], slide * slide), SNOW + 0.06, fall * fall), at[2]], turn: i + k * 2.4, pitch: k * 3 + i, scale: (0.17 + (i % 4) * 0.07) * smooth(0, 0.1, k), fade: k > 0 ? 1 : 0 });
      }

      // beside the carriage they are in its shadow: what the snow around them throws back keeps them white
      lumps.lamp(0, of(hit, [0, 6, 4]), 5, [0.62, 0.82, 0.84]);

      // everything that floats
      if (frozen || jumped) {
        // nothing has been seen moving: work out what would be hanging in the air by now
        smoke.clear();
        const slope = (nose(t + 1e-3, frame.pass) - nose(t - 1e-3, frame.pass)) / 2e-3 / 42, keep = [front, coal, [...seats]] as const, dStep = 0.1;
        for (let i = 40; i > 0; i--) {
          const q = d - slope * i * dStep;
          front = seat(way, q - ENGINE, 1.5);
          for (let k = 0; k < CARS; k++) seats[k] = seat(way, q - behind(k), 1.9);
          breathe(dStep, slope, t);
        }
        front = keep[0]; coal = keep[1]; keep[2].forEach((q, k) => (seats[k] = q));
      } else breathe(Math.max(dt, 1e-3), now.speed, t, moved);
      list.length = 0;
      const add = (at: V3, size: number, thick: number, age: number, seed: number, heat: V3 | undefined, below = false, wide = 1) => { const i = list.length, p = (spare[i] ??= { at, size, thick }); p.at = at; p.size = size; p.thick = thick; p.age = age; p.seed = seed; p.heat = heat; p.below = below; p.wide = wide; list.push(p); };
      const glowing = lit[1] * 0.5 + 0.1;
      for (const w of smoke.all) if (w.on) {
        const a = w.age, young = Math.pow(1 - a, 7) * w.hot, amber = 0.05 * glowing * (1 - a);
        add([w.x, w.y, w.z], lerp(w.from, w.to, 1 - (1 - a) ** 1.7), w.thick * Math.min(1, a * 14) * (1 - a) ** 1.25, 0.15 + a * 0.8, w.seed, [2.0 * young + amber, 0.66 * young + amber * 0.5, 0.13 * young + amber * 0.16], true);
      }
      burst(now.drop, add);
      // mist lies between the trees
      for (let i = 0; i < 7; i++) { const a = (150 + i * 27) * RAD, r = 17.5 + (i % 3) * 2.2; add([Math.sin(a) * r + Math.sin(time * 0.05 + i) * 1.2, 1.0 + (i % 2) * 0.5, Math.cos(a) * r], 1.7, 0.2, 0.5, i * 0.21, undefined, false, 3.4); }
      puffs.draw(list, eye.at);

      const lens = of(front, [2.12, 2.3, 0]), away = of(front, [13, 0.9, 0]), seen = hideAt(front);
      glows.set(0, lens, 0.17, [1.5 * seen, 0.98 * seen, 0.46 * seen], 15);
      glows.set(1, redAt, 0.17, [1.5 * red, 0.05 * red, 0.018 * red], 15);
      glows.set(2, goAt, 0.17, [0.06 * green, 1.35 * green, 0.45 * green], 15);
      for (let i = 0; i < 3; i++) glows.set(3 + i, of(arch_, [0, 3.22 - RAIL, (i - 1) * 0.95]), 0.07, [1.1 * (0.12 + check), 0.55 * (0.12 + check), 0.17 * (0.12 + check)], 9);
      glows.set(6, of(front, [-1.0, 1.55, 0]), 0.06, [1.3 * fire * seen, 0.42 * fire * seen, 0.08 * fire * seen], 26);
      // close to the lens a beam that goes past it would only be a hard wedge
      const past = seen * (0.35 + 0.65 * smooth(0.02, 0.1, t));
      beams.set(0, lens, away, 0.15, 1.7, [1.05 * past, 0.70 * past, 0.34 * past], 1);
      // the moon finds its way between the trunks
      for (let i = 0; i < 4; i++) { const x = [-9.5, -4.5, 1.5, 7][i], z = [-1, -5, -3.5, -7][i], w = (0.055 + 0.012 * Math.sin(time * 0.13 + i * 2)); beams.set(5 + i, [x + MX * 21, 17, z + MZ * 21], [x, 0, z], 0.9 + (i % 2) * 0.5, 1.5 + (i % 3) * 0.5, [0.8 * w, 1.05 * w, 1.0 * w], 0.9); }
      for (let i = 0; i < 3; i++) beams.set(1 + i, of(arch_, [0, 3.2 - RAIL, (i - 1) * 0.95]), of(arch_, [0, -0.2, (i - 1) * 1.15]), 0.1, 0.62, [2.3 * check, 1.15 * check, 0.38 * check], 0.5);

      const say = smooth(GREEN + 0.004, GREEN + 0.03, t), said = (1 - (portrait ? smooth(0.446, 0.46, t) : smooth(0.456, 0.474, t))) * (eye.title ? 0 : 1), tell = smooth(0.3, 0.66, now.drop), kept = 1 - (portrait ? smooth(0.542, 0.558, t) : smooth(0.6, 0.64, t)), told2 = tell * kept;
      const right: V3 = [1, 0, 0];
      passed.place(portrait ? [3.4, 7.6, 1] : of(arch_, [-1, 8.3, -3.4]), right, [0, 1, 0], portrait ? 0.62 : 0.56, true).show(say, 0.95 * said);
      const above = of(hit, [portrait ? 0.1 : 1.1, portrait ? 3.7 : 4.4, 0]);
      changed.place(above, [0.89, 0, 0.45], [0, 1, 0], portrait ? 0.42 : 0.40, true).show(tell, 1.15 * kept);
      // the writing shines on what it is about
      const blush: V3 = [1.0 * told2, 0.12 * told2, 0.05 * told2], front_ = of(hit, [0.2, 3.3, 1.9]);
      cars.lamp(2, front_, 2.0, blush); flaps.lamp(2, front_, 2.0, blush); lumps.lamp(1, front_, 1.6, blush);
      // its new colour is the only pale thing on the train, and the snow in front of it throws back enough light to show that
      const back_ = of(third, [0, 0.9, 5.5]), pale = pile * hideAt(third); cars.lamp(3, back_, 5, [0.95 * pale, 1.2 * pale, 1.2 * pale]); flaps.lamp(3, back_, 5, [0.95 * pale, 1.2 * pale, 1.2 * pale]);
      return shape ? "shape" : glow ? "glow" : false;
    },

    pose(t, frame) { const p = film(t, frame); eye.at = p.pos; eye.title = false; eye.under = 0; return p; },
    view(k, t, frame) { const p = chapter(k, t, frame); eye.at = p.pos; eye.title = k < 0.6; eye.under = frame.portrait && k < 1 ? smooth(0.02, 0.3, k) : 0; return p; },

    air(t): Partial<Air> {
      const shock = smooth(0.474, 0.52, t) * (1 - smooth(0.6, 0.66, t));
      return {
        moonAz: MOON, moonEl: 21, discAz: 10, discEl: -7, moonSize: 1.7, moonPower: lerp(lerp(0.62, 0.95, shock), 0.3, smooth(0.925, 0.965, t)), moonTint: [0.78, 0.95, 0.92], clouds: 0.55, stars: 0.25, halo: 0, ring: 0, glow: 1,
        zenith: [0.003, 0.011, 0.014], horizon: [0.014, 0.040, 0.040], ambient: mix3([0.014, 0.036, 0.040], [0.009, 0.024, 0.025], smooth(0.925, 0.965, t)), ink: [0.95, 1.02, 0.99],
        fog: 0.013, snow: 0.45, wind: 0.7, grains: 0.12, dust: 0.25, hand: 0.25, exposure: 1.08, contrast: 0.42,
      };
    },
  };

  /** What is loose goes up as powder: a little all along the roof as the change passes, and more where the lumps land. */
  const burst = (k: number, add: (at: V3, size: number, thick: number, age: number, seed: number, heat: V3 | undefined, below?: boolean, wide?: number) => void) => {
    if (k <= 0.08 || k >= 1) return;
    const cold: V3 = [0.10, 0.135, 0.135];
    for (let i = 0; i < 26; i++) {
      const x = lerp(-1.75, 1.75, i / 25), s = i % 3 === 1 ? -1 : 1, u = clamp01((k - when(x)) / 0.34);
      if (u <= 0 || u >= 1) continue;
      add(of(hit, [x + 0.3 * u * Math.sin(i * 7), lerp(2.5, 0.9, u * u) + 0.25 * Math.sin(u * 3.1), s * (0.95 + 0.75 * u)]), lerp(0.22, 0.72, Math.sqrt(u)), 0.72 * smooth(0, 0.1, u) * (1 - u) ** 1.2, 0.2 + 0.3 * u, i * 0.31, cold);
    }
    for (let i = 0; i < 14; i++) {
      const x = lerp(-1.6, 1.6, i / 13), s = i % 4 === 1 ? -1 : 1, u = clamp01((k - when(x) - 0.18) / 0.4);
      if (u <= 0 || u >= 1) continue;
      add(of(hit, [x + 0.4 * u * Math.sin(i * 3), 0.3 + 0.55 * Math.sin(Math.min(1, u * 1.4) * 2.2), s * (1.5 + 0.9 * u)]), lerp(0.3, 0.95, Math.sqrt(u)), 0.6 * (1 - u) ** 1.3, 0.15 + 0.3 * u, i * 0.17, cold);
    }
  };

  // ---- shots

  type Stops = readonly (readonly [number, Pose])[];
  const WIDE: Stops = [
    [0.0, lookFrom([-3.4, 1.35, 13.2], [-9.3, 2.05, 6.9], 40, [0.40, -0.02])],
    [0.03, lookFrom([-3.2, 1.4, 13.5], [-8.8, 2.05, 7.4], 40, [0.40, -0.02])],
    [0.125, lookFrom([0.6, 10.6, 33], [1.2, 3.0, 0], 37, [0.17, 0])],
    [0.225, lookFrom([2.8, 8.0, 27.5], [2.8, 3.0, 1], 37, [0.08, 0])],
    [0.345, lookFrom([0.6, 10.8, 32], [0.2, 2.8, 0], 37, [0, 0])],
    [0.45, lookFrom([0.3, 10.6, 31.4], [0, 2.8, 0], 37, [0, 0])],
    [0.487, lookFrom([-11.9, 2.0, 16.4], [-7.5, 3.0, 8.9], 40, [0, 0])],
    [0.54, lookFrom([-11.4, 2.15, 16.9], [-7.2, 2.95, 8.9], 40, [0, 0])],
    [0.592, lookFrom([-4.4, 6.6, 28], [-0.8, 3.5, 3], 38, [0, 0])],
    [0.65, lookFrom([17.0, 2.2, 14.2], [9.0, 3.9, 6.9], 46, [0, 0])],
    [0.735, lookFrom([17.6, 2.4, 13.0], [9.6, 3.8, 6.2], 46, [0, 0])],
    [0.825, lookFrom([1.0, 11.4, 32.5], [0.4, 2.6, 0], 37, [0, 0])],
    [0.858, lookFrom([16.4, 2.1, 15.0], [9.8, 4.2, 6.2], 46, [0, 0])],
    [0.92, lookFrom([15.6, 2.1, 13.6], [10.6, 2.9, 5.0], 48, [0, 0])],
  ];
  const TALL: Stops = [
    [0.0, lookFrom([-3.4, 1.35, 13.2], [-9.0, 1.5, 7.1], 50, [0.1, -0.42])],
    [0.03, lookFrom([-3.2, 1.4, 13.5], [-8.6, 1.5, 7.6], 50, [0.1, -0.42])],
    [0.13, lookFrom([2.2, 21, 34], [2.2, 0.6, 2.2], 48, [0, -0.3])],
    [0.225, lookFrom([2.0, 21.5, 37], [1.5, 1.0, 2.0], 48, [0, -0.08])],
    [0.345, lookFrom([2.2, 22, 35], [1.7, 1.0, 1.6], 52, [0, 0.05])],
    [0.452, lookFrom([2.0, 21.6, 34.6], [1.7, 1.0, 1.6], 52, [0, 0.05])],
    [0.487, lookFrom([-12.6, 2.8, 19.2], [-7.8, 3.3, 8.8], 47, [0, 0.06])],
    [0.54, lookFrom([-12.1, 2.95, 19.7], [-7.6, 3.2, 8.8], 47, [0, 0.06])],
    [0.58, lookFrom([-2, 17, 36], [-0.3, 2.2, 3], 48, [0, 0.08])],
    [0.65, lookFrom([17.8, 2.5, 15.2], [9.3, 3.9, 7.0], 52, [0, 0.06])],
    [0.735, lookFrom([18.2, 2.7, 14.2], [9.7, 3.8, 6.4], 52, [0, 0.06])],
    [0.825, lookFrom([2.4, 22, 35], [1.7, 1.0, 1.6], 52, [0, 0.05])],
    [0.858, lookFrom([17.0, 2.3, 15.8], [10.0, 4.1, 6.4], 52, [0, 0.06])],
    [0.92, lookFrom([16.4, 2.3, 14.4], [10.6, 3.0, 5.2], 52, [0, 0.06])],
  ];
  /** Behind the last carriage and a little to the side, with the rails running away under us. In front of the gate the camera stays behind. */
  const chase = (t: number, frame: Frame): Pose => {
    const d = nose(t, frame.pass) - PLATFORM, late = Math.min(d, GATE - 4), back = way.beside(late - 5.6, -1.9, 2.75), on = way.beside(late + 5, 0.45, 1.75);
    // on a phone the last words take the lower half, so the carriage moves up to make room for them
    // the words that come at the end reach further into a picture that is low and wide
    return lookFrom(back, on, frame.portrait ? 58 : 44, frame.portrait ? [0.1, lerp(0.05, 0.56, smooth(0.93, 0.975, t))] : [0.3 * smooth(1.8, 2.1, frame.aspect) * smooth(0.92, 0.985, t), 0]);
  };
  /** The shapes of the screens these were set up on. */
  const MADE = (frame: Frame) => (frame.portrait ? 0.54 : 1.6);
  /** On its way in behind the train the camera has to get past the near leg of the signal bridge. It goes round the front of it, never through. */
  const past = (p: Pose): Pose => {
    const x = p.pos[0] - arch_.x, z = p.pos[2] - arch_.z, side = z * arch_.c - x * arch_.s, on = x * arch_.c + z * arch_.s, u = (side - 1.95) / 2.2, v = (on - 0.6) / 5, push = 2.3 * Math.exp(-u * u - v * v * v * v);
    return { ...p, pos: [p.pos[0] + arch_.c * push, p.pos[1], p.pos[2] + arch_.s * push] };
  };
  const film = (t: number, frame: Frame): Pose => {
    const k = smooth(0.908, 0.962, t), p = path(frame.portrait ? TALL : WIDE, t);
    return widen(k <= 0 ? p : past(swing(p, chase(t, frame), k, k)), frame.aspect, MADE(frame));
  };

  /** The case study tells the same night in eleven takes. The words are on the left, so what counts stands on the right; on a phone the words come from below. `near` is how much further off a phone has to be, and `lift` how high up it then stands. `round` is how far the way to it leads round the back of the bridge. */
  type Take = { at: (t: number, frame: Frame) => readonly [V3, V3]; fov: number; aside?: number; up?: number; near?: number; lift?: number; round?: number; tall?: Pose };
  const fixed = (pos: V3, look: V3) => () => [pos, look] as const;
  /** Riding along beside the engine. Asked for before the picture is drawn, so it works out for itself where the engine is. */
  const riding = (pos: V3, look: V3) => (t: number, frame: Frame) => { const q = seat(way, nose(t, frame.pass) - ENGINE, 1.5); return [of(q, pos), of(q, look)] as const; };
  const TAKES: readonly Take[] = [
    // everything is lit, and it has a name
    { at: fixed([0, 18, 42], [0, 1.6, 0.5]), fov: 36, aside: 0.41, tall: lookFrom([0, 25, 34], [0, 0.6, 1.2], 48, [0, 0.56]) },
    // one of them is changed
    { at: fixed([-11.6, 2.1, 17.2], [-7.1, 3.1, 8.9]), fov: 42, aside: 0.46, tall: lookFrom([-13.4, 3.3, 23.4], [-7.7, 2.5, 8.8], 47, [0, 0.42]) },
    // the signal has fallen
    { at: fixed([2.6, 3.2, 17.4], [9.4, 5.1, 7.2]), fov: 40, aside: 0.42, near: 1.25 },
    // fire in the engine
    { at: fixed(of(arch_, [10.2, 1.7, -4.6]), of(arch_, [2.6, 2.1, 0.1])), fov: 42, aside: 0.42, near: 1.2 },
    // carriage after carriage
    { at: fixed(of(arch_, [4.2, 2.3, -3.4]), of(arch_, [-3.2, 1.9, -0.2])), fov: 44, aside: 0.40, near: 1.2 },
    // wheels and rods at work
    { at: riding([2.3, 0.85, -3.5], [-0.1, 0.95, 0]), fov: 42, aside: 0.40, near: 1.25 },
    // under the bridge, where it is looked at
    { at: fixed(of(arch_, [-4.4, 1.9, 6.2]), of(arch_, [0.2, 2.35, 0.2])), fov: 46, aside: 0.42, near: 1.5, lift: 0.45, round: 5 },
    // somebody else looks, from high above
    { at: fixed([0, 36.5, 27.5], [0, 0, 0.5]), fov: 38, aside: 0.45, tall: lookFrom([0, 37, 27], [0, 0, 0.6], 48, [0, 0.36]) },
    // green
    { at: fixed([3.6, 2.4, 17.0], [9.2, 4.6, 6.8]), fov: 42, aside: 0.40, near: 1.25, lift: 0.22 },
    // it sets off, and the keeper goes with it
    { at: fixed([16.6, 2.2, 14.6], [10.4, 3.2, 5.6]), fov: 46, aside: 0.36, near: 1.15 },
    // out on the straight line
    { at: (t, frame) => { const p = chase(t, frame); return [p.pos, p.look] as const; }, fov: 48, aside: 0.30, near: 1 },
  ];
  const take = (i: number, t: number, frame: Frame): Pose => {
    const { at, fov, aside = 0.4, up = 0, near = 1, lift = 0.34, tall } = TAKES[i];
    if (frame.portrait && tall) return tall;
    const [pos, look] = at(t, frame);
    return frame.portrait ? lookFrom(mix3(look, pos, near), look, fov + 12, [0, lift]) : lookFrom(pos, look, fov, [aside, up]);
  };
  const chapter = (k: number, t: number, frame: Frame): Pose => {
    const last = TAKES.length - 1, i = Math.min(last, Math.max(0, Math.floor(k))), u = smooth(0, 1, k - i), a = take(i, t, frame);
    if (u <= 0 || i === last) return widen(a, frame.aspect, MADE(frame));
    // from one take to the next it goes over whatever stands in between
    const b = take(i + 1, t, frame), p = swing(a, b, u, u), over = 0.75 * u * (1 - u) * Math.min(16, Math.hypot(a.pos[0] - b.pos[0], a.pos[2] - b.pos[2]));
    const round = (TAKES[i + 1].round ?? 0) * 4 * u * (1 - u);
    return widen({ ...p, pos: [p.pos[0] - arch_.c * round, p.pos[1] + over, p.pos[2] - arch_.s * round] }, frame.aspect, MADE(frame));
  };

  return stage;
}

/** Something that wavers like a flame, 0 to 1. */
const noise1 = (x: number) => 0.5 + 0.25 * Math.sin(x) + 0.15 * Math.sin(x * 2.3 + 1) + 0.1 * Math.sin(x * 4.1 + 2);
