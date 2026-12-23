import * as THREE from "three";
import { COMMON, LAND, SKY } from "../glsl";
import { ground } from "../land";
import { Beams, Glows } from "../lights";
import { Props } from "../model";
import { Puffs, type Puff } from "../puffs";
import { FOG } from "../terrain";
import { Trail } from "../trail";
import { Trees, type Tree } from "../trees";
import type { Air, Frame, Pose, Stage, StageContext, V3 } from "../types";
import { BLUE, clamp01, DAWN, lerp, mixAir, path, smooth, swing } from "../types";
import { DOT, NAME, facing, type Box, type Shape } from "./name";
import { at, EYE } from "./plan";
import { boat, bridge, carriage, engine, fluke, hall, hut, tower, track } from "./small";

type Point = readonly [number, number];

/**
 * Morning. The snow with the name in it, seen from where the film began, and behind the name everything the night left there, as small as
 * a model: the sea with its lighthouses, the train on its ring, the storehouse, the bridge and the hut, joined by one line of footprints
 * that ends on the dot of the i. The sun reaches them in the order they were visited, and in each one the lamps go out.
 */
type Layout = {
  box: Box;
  size: number;
  /** Middle and half length and width. */
  sea: readonly [number, number, number, number];
  /** Height of the water. */
  level: number;
  towers: readonly Point[];
  ring: readonly [number, number, number];
  /** Middle, and which way it runs. */
  hall: readonly [number, number, number];
  /** Middle line, half width, and where it starts and ends. */
  gorge: readonly [number, number, number, number];
  bridge: number;
  hut: Point;
  firs: readonly Tree[];
  way: Trail;
};

/** The name in the morning, and where the film ends: in front of it, as at the beginning, only higher up, because now the whole night lies behind it. */
const low = (aspect: number) => clamp01((aspect - 0.462) / 0.13);
const boxFor = ({ portrait, aspect }: Shape): Box => (portrait ? [0, -2, 24, 31 + 9 * low(aspect)] : [0, -2.5, 43, 43]);
const ending = ({ portrait, aspect }: Shape) => (portrait ? facing(48.5 * (0.462 / aspect) ** 0.85, lerp(23.1, 17.3, low(aspect)), lerp(16.9, 15.4, low(aspect)), 57) : facing(40.9 * Math.max(1, (1.5 / aspect) ** 0.9), 25.3, 12.95, 46));

/** Radius of the ring and length of the bridge in the small models. */
const RING = 3.1, SPAN = 3.5;

function layout({ portrait, box }: { portrait: boolean; box: Layout["box"] }): Layout {
  // phones see a narrow strip of the plain: everything is smaller there, and stands in two rows
  const size = portrait ? 0.6 : 1;
  const sea = portrait ? ([-5.7, -18.3, 3.7, 2.5] as const) : ([-13.2, -16.3, 5.5, 4.0] as const);
  const towers: Point[] = portrait ? [[-7.4, -19.6], [-3.7, -19.5], [-8.1, -17.2]] : [[-15.9, -18.6], [-10.3, -18.6], [-17.2, -14.8]];
  const ring = portrait ? ([-3.6, -13.1, RING * size] as const) : ([-3.7, -14.2, RING] as const);
  const hallAt = portrait ? ([1.5, -18.2, -0.1] as const) : ([4.2, -17.2, -0.1] as const);
  const gorge = portrait ? ([5.0, 1.0, -20.6, -12.0] as const) : ([10.5, 1.7, -20.8, -11.0] as const), over = portrait ? -15.4 : -15.2;
  const hutAt: Point = portrait ? [8.2, -13.6] : [16.0, -14.2];
  const around = (cx: number, cz: number, list: readonly (readonly [number, number, number])[]): Tree[] => list.map(([dx, dz, height], i) => ({ x: cx + dx * size, z: cz + dz * size, height: height * size, width: 1.05, turn: i * 2.1 }));
  const firs = [
    ...around(ring[0], ring[1], [[-3.9, -1.6, 1.7], [-3.4, -2.7, 2.1], [-2.2, -3.6, 1.5], [-0.6, -4.2, 2.2], [1.1, -4.1, 1.6], [2.6, -3.5, 2.0], ...(portrait ? [] : ([[-0.9, -0.7, 1.6], [0.2, -1.3, 2.1], [0.9, -0.2, 1.3]] as const)), [-4.4, 0.2, 1.3], [3.9, 1.5, 1.4], [3.3, 2.5, 1.8]]),
    ...around(hutAt[0], hutAt[1], [[-1.9, -1.0, 2.1], [-1.4, -2.0, 2.6], [0.2, -1.9, 2.0], [1.6, -1.5, 2.7], [2.2, -0.3, 1.9], [-2.4, 0.4, 1.5], [2.7, 1.0, 1.4]]),
  ].filter((t) => Math.max(Math.abs(t.x), Math.abs(t.z)) < 21.6);
  const [dx, dz] = DOT(box), base = portrait ? -9.6 : -10.4, h = hallAt, end = 3.2 * size, gate = (s: number): Point => [h[0] + Math.cos(h[2]) * end * s, h[1] + Math.sin(h[2]) * end * s];
  const way = new Trail([
    [dx, dz], [dx - 0.7 * size, base - 0.6], [sea[0] - 0.6 * size, sea[1] + sea[3] + 0.3], sea.slice(0, 2) as unknown as Point, [sea[0] + sea[2] + 0.3, sea[1] + 0.4],
    [ring[0] - ring[2] * 1.22, ring[1] - ring[2] * 0.55], [ring[0] - ring[2] * 0.2, ring[1] - ring[2] * 1.26], [ring[0] + ring[2] * 1.15, ring[1] - ring[2] * 0.75],
    gate(-1.15), gate(1.2), [gorge[0] - gorge[1] - 0.4 * size, over], [gorge[0] + gorge[1] + 0.4 * size, over], [hutAt[0] - 1.6 * size, hutAt[1] + 0.4 * size], [hutAt[0] + 0.2 * size, hutAt[1] + 1.35 * size],
    [hutAt[0] + (portrait ? 0.4 : 0.9), base - 1.0], [hutAt[0] - 3.6 * size, base - 0.1], [portrait ? 3.4 : 6, base], [portrait ? -1.8 : -3, base - 0.1], [dx + 2.6 * size, base], [dx + 0.5 * size, base + 0.5], [dx, dz],
  ]);
  // the water stands a little below the lowest point of its shore
  let level = 9;
  for (let i = 0; i < 40; i++) level = Math.min(level, ground(sea[0] + Math.cos(i * 0.157) * sea[2] * 1.1, sea[1] + Math.sin(i * 0.157) * sea[3] * 1.1));
  return { box, size, sea, level: level - 0.12, towers, ring, hall: hallAt, gorge, bridge: over, hut: hutAt, firs, way };
}

/** Where the water ends: below zero in it, about metres above it. */
const SHORE = /* glsl */ `
uniform vec4 uSea;
float shore(vec2 p) {
  vec2 q = (p - uSea.xy) / uSea.zw; float r = length(q);
  return (r - 1. + (noise(p * .55 + 4.) - .5) * .42 + (noise(p * 1.7) - .5) * .16 + (noise(p * 5.) - .5) * .04) * min(uSea.z, uSea.w);
}`;

const WATER_VERT = /* glsl */ `
in vec3 position; uniform mat4 viewMatrix, projectionMatrix; uniform vec4 uSea; uniform float uLevel; out vec3 vP;
void main() { vP = vec3(uSea.x + position.x * uSea.z * 1.7, uLevel, uSea.y - position.y * uSea.w * 1.7); gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }
`;
/** Black water with a skin of new ice along its shore, and long broken streaks under the lamps. */
const WATER_FRAG = /* glsl */ `
${COMMON}
${SKY}
${FOG}
${SHORE}
in vec3 vP; layout(location = 0) out vec4 o;
uniform vec3 cameraPosition, uAmbient; uniform vec4 uRings, uTower[2]; uniform float uBurn;
void main() {
  float s = shore(vP.xz); if (s > .5) discard;
  vec3 V = cameraPosition - vP; float dist = length(V); V /= dist; vec2 p = vP.xz;
  vec3 a = noised(p * 1.3 + vec2(uTime * .16, -uTime * .11)), b = noised(R2 * p * 5.2 - uTime * .3), c = noised(p * 15. + uTime * .6);
  vec2 g = a.yz * .046 + b.yz * .020 + c.yz * .0075, away = (p - uRings.xy) / uRings.w; float q = length(away) + .001, beat = fract(uTime * .4);
  // rings round whatever comes up or goes down
  g += away / q * sin(q * 9. - uTime * 5.) * .2 * uRings.z * smoothstep(.1, .3, q) * exp(-q * 1.1);
  float foam = uRings.z * (smoothstep(.10, .02, abs(q - .24 - .3 * (a.x - .5) * .2)) * .8 + smoothstep(.07, .0, abs(q - .3 - beat * 1.3)) * (1. - beat) * .5);
  float ice = smoothstep(-.62, -.05, s + (noise(p * 2.3) - .5) * .5), crack = smoothstep(.05, .0, abs(noise(p * 1.9 + 7.) - .5)) * ice;
  vec3 N = normalize(vec3(-g.x, 1., -g.y) * vec3(1. - ice * .9, 1., 1. - ice * .9)), R = reflect(-V, N); R.y = abs(R.y);
  float f = .02 + .98 * pow(1. - sat(dot(N, V)), 5.), sun = sunlit(vP);
  vec3 deep = uAmbient * vec3(.045, .16, .19) + uMoonCol * vec3(.004, .016, .019) * sun, pale = (uMoonCol * sat(uMoonDir.y) * 1.2 * sun + uAmbient) * vec3(.30, .42, .50);
  vec3 col = mix(deep, pale, max(ice * .62, foam)) * (1. - crack * .35) + skyBase(R) * f * 1.25 + uMoonCol * pow(sat(dot(R, uMoonDir)), 90.) * 3. * sun;
  for (int i = 0; i < 2; i++) {
    vec2 d = p - uTower[i].xz, to = normalize(cameraPosition.xz - uTower[i].xz); float w = uTower[i].w, down = dot(d, to) / w, off = (dot(d, vec2(-to.y, to.x)) + a.y * .10 + b.y * .035) / w;
    col += vec3(2.4, 1.2, .42) * uBurn * exp(-off * off / .035 - max(down, 0.) * .52) * smoothstep(.1, .5, down) * (.22 + smoothstep(.35, .8, c.x));
  }
  o = vec4(airlight(col, vP, cameraPosition), dist);
}
`;

const AMBER: V3 = [1, 0.5, 0.17];
/** How far the train gets in a second, in metres of its own track. */
const PACE = 0.62;

export function createDawnStage(): Stage {
  const four = () => ({ value: [0, 0, 1, 1] as readonly number[] });
  const uniforms = {
    uName: { value: null as THREE.Texture | null }, uRect: { value: [0, 0, 1, 1] as Layout["box"] }, uRaise: { value: 0.95 }, uWay: { value: null as THREE.Texture | null }, uLong: { value: 1 },
    uSea: four(), uRing: four(), uHall: four(), uGorge: four(), uHut: four(), uLevel: { value: 0 }, uSize: { value: 1 }, uBurning: { value: new THREE.Vector2(1, 1) },
    uFirs: { value: Array.from({ length: 20 }, () => new THREE.Vector3(0, 0, 0)) },
  };
  let place = layout({ portrait: false, box: boxFor({ portrait: false, aspect: 1.6 }) });
  const pick = (frame: Pick<Frame, "portrait" | "aspect">) => {
    const box = boxFor(frame);
    return box[3] === place.box[3] ? place : (place = layout({ portrait: frame.portrait, box }));
  };
  let shown: Layout | null = null, shared: StageContext["shared"], burnt = "";
  const group = new THREE.Group(), floats = new THREE.Group(), rings = { value: new THREE.Vector4(0, 0, 0, 1) }, tower3 = { value: [new THREE.Vector4(), new THREE.Vector4()] }, burn = { value: 1 };
  let towers: Props, landed: Props, tail: Props, rails: Props, loco: Props, cars: Props, store: Props, span: Props, house: Props, firs: Trees | null = null, puffs: Puffs, glows: Glows, beams: Beams;

  /** Distance walked: the last stretch of the round, home to the dot. */
  const walked = (way: Trail, t: number) => way.length - lerp(17, 0, smooth(0.12, 0.88, t));
  /** The sun reaches the peaks first, comes down the range, crosses the plain from left to right and arrives at the name. */
  const edge = (t: number) => (t < 0.08 ? lerp(15, 4.4, t / 0.08) : lerp(4.4, -4.6, clamp01((t - 0.08) / 0.5)));
  /** 1 while the lamps of a place are lit, 0 once the sun has come. The slope of its edge is the one in world.ts. */
  const lit = (t: number, x: number, z: number, y = 1) => 1 - smooth(-0.5, 0.7, y + ground(x, z) - x * 0.106 - z * 0.0563 - edge(t));
  const list: Puff[] = [];

  const stage: Stage & { trail: Trail } = {
    id: "dawn",
    trail: place.way,
    object: group,
    floats,
    relief: {
      uniforms,
      glsl: /* glsl */ `
const mat2 R2 = mat2(.8, -.6, .6, .8);
vec3 noised(vec2 x) {
  vec2 i = floor(x), f = fract(x), u = f * f * f * (f * (f * 6. - 15.) + 10.), du = 30. * f * f * (f * (f - 2.) + 1.);
  float a = h21(i), b = h21(i + vec2(1, 0)), c = h21(i + vec2(0, 1)), d = h21(i + vec2(1, 1)), k1 = b - a, k2 = c - a, k3 = a - b - c + d;
  return vec3(a + k1 * u.x + k2 * u.y + k3 * u.x * u.y, du * (vec2(k1, k2) + k3 * u.yx));
}
${LAND}
${NAME}
${SHORE}
uniform highp sampler2D uWay; uniform float uLong, uLevel, uSize; uniform vec3 uFirs[20]; uniform vec4 uRing, uHall, uGorge, uHut; uniform vec2 uBurning;
/** Distance to the middle of the path they walked all night. */
float way(vec2 p) {
  ivec2 c = ivec2(clamp((p / uPatch + .5) * 256., 0., 255.)); vec4 k = texelFetch(uWay, c, 0);
  return k.y > 90. || k.x < 0. || k.x > uLong ? 9. : k.y + dot(p - ((vec2(c) + .5) / 256. - .5) * uPatch, vec2(-k.w, k.z));
}
/** A long house with a ridge: how high it is over this spot. */
float house(vec2 u, vec2 size_, float wall, float ridge) { vec2 a = abs(u) - size_; return max(a.x, a.y) > 0. ? 0. : mix(ridge, wall, abs(u.y) / size_.y); }
vec4 relief(vec2 p) {
  float h = name(p), tall = 0., glow = 0., ice = 0.;
  if (p.y < -7.5) {
    float s = uSize, bare = drifts(p).x;
    // the round begins and ends on the dot, and the snow there is trodden flat
    float d = way(p), home = length(p - uRect.xy - (vec2(.2052, .3601) - .5) * uRect.zw);
    h -= (.070 * exp(-d * d / .040) - .020 * exp(-pow((abs(d) - .40) / .14, 2.))) * smoothstep(.5, 1.2, home) + .055 * exp(-home * home / .5);
    // the railway lies level in a cutting of its own
    float r = length(p - uRing.xy), off = abs(r - uRing.z);
    h = mix(h, uRing.w - bare - .05 * s, smoothstep(.62 * s, .30 * s, off)) + .16 * s * exp(-pow((off - .66 * s) / (.20 * s), 2.));
    // the storehouse, and what lies in front of its gates
    vec2 c = vec2(cos(uHall.z), sin(uHall.z)), q = p - uHall.xy, u = vec2(dot(q, c), dot(q, vec2(-c.y, c.x))) / s, e = abs(u) - vec2(3.2, 1.45);
    h = mix(h, uHall.w - bare, smoothstep(.9, .1, max(e.x, e.y)));
    h += .30 * s * exp(-pow((max(e.x - .1, e.y) - .22) / .22, 2.)) * smoothstep(.55, 1.0, abs(u.y)) * noise(p * 2.1);
    tall = max(tall, s * house(u, vec2(3.2, 1.45), 1.3, 2.4));
    glow += .85 * exp(-pow(max(e.x, 0.) / .75, 2.) - pow(u.y / (.45 + .35 * max(e.x, 0.)), 2.)) * step(0., e.x) * uBurning.x;
    // the canyon
    float along = smoothstep(uGorge.z, uGorge.z + 2.6 * s, p.y) * smoothstep(uGorge.w, uGorge.w - 2.4 * s, p.y);
    float side = abs(p.x - uGorge.x - (noise(vec2(p.y * .42 / s, 3.)) - .5) * 1.1 * s * smoothstep(.6, 2.4, abs(p.y - uHall.y - 2.) / s)) - uGorge.y * along - (noise(p * 1.4 / s) - .5) * .30 * s;
    h -= s * (2.5 * smoothstep(.05 * s, -.45 * s, side) + 1.3 * smoothstep(-.5 * s, -1.5 * s, side)) * along; h += .07 * s * exp(-pow((side - .22 * s) / (.18 * s), 2.)) * along;
    ice = .9 * smoothstep(.02 * s, -.35 * s, side) * along;
    // the hut
    vec2 k = (p - uHut.xy) / s, m = abs(k) - vec2(1.15, .85);
    h = mix(h, uHut.w - bare, smoothstep(.7, .0, max(m.x, m.y))); tall = max(tall, s * house(k, vec2(1.2, .9), .95, 1.7));
    h += .22 * s * exp(-pow((max(m.x, m.y) - .1) / .22, 2.)) * step(k.y, .7);
    vec2 pool = k - vec2(.34, 1.45); glow += .95 * exp(-dot(pool, pool) / .30) * step(.72, k.y) * uBurning.y;
    // the bed of the sea
    float w = shore(p); h = mix(h, uLevel - .55 - bare, smoothstep(.10, -.42, w)); h += .05 * exp(-pow((w - .16) / .14, 2.));
    for (int i = 0; i < 20; i++) tall = max(tall, uFirs[i].z * (1. - length(p - uFirs[i].xy) / (uFirs[i].z * .2 + .001)));
  }
  return vec4(h, ice, glow, max(tall, 0.));
}`,
    },
    async load(context: StageContext) {
      ({ shared } = context);
      uniforms.uName.value = await context.packed("name.webp");
      const one = { snowed: 0.9, shadow: 5, lamps: 1 };
      towers = new Props(tower(), shared, { ...one, count: 3 });
      landed = new Props(boat(), shared, { ...one, snowed: 0.4 });
      tail = new Props(fluke(), shared, { ...one, snowed: 0 });
      rails = new Props(track(RING), shared, { ...one, snowed: 0.2, shadow: 1 });
      loco = new Props(engine(), shared, one);
      cars = new Props(carriage(), shared, { ...one, count: 5 });
      store = new Props(hall(), shared, one);
      span = new Props(bridge(SPAN), shared, one);
      house = new Props(hut(), shared, one);
      puffs = new Puffs(64, shared);
      glows = new Glows(8, shared);
      beams = new Beams(2, shared);
      const water = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: WATER_VERT, fragmentShader: WATER_FRAG, uniforms: { ...shared, uSea: uniforms.uSea, uLevel: uniforms.uLevel, uTower: tower3, uBurn: burn, uRings: rings }, side: THREE.DoubleSide }));
      water.frustumCulled = false;
      group.add(water, ...[towers, landed, tail, rails, loco, cars, store, span, house].map((p) => p.mesh));
      floats.add(puffs.mesh, beams.mesh, glows.mesh);
    },
    update(t, frame) {
      const now = pick(frame), { size: s } = now, { time } = frame;
      stage.trail = now.way;
      const on = { sea: lit(t, now.sea[0], now.sea[1]), ring: lit(t, now.ring[0], now.ring[1]), hall: lit(t, now.hall[0], now.hall[1]), bridge: lit(t, now.gorge[0], now.bridge), hut: lit(t, now.hut[0], now.hut[1]) };
      const y = { ring: ground(now.ring[0], now.ring[1]), hall: ground(now.hall[0], now.hall[1]), hut: ground(now.hut[0], now.hut[1]) + 0.02, west: ground(now.gorge[0] - now.gorge[1] - 0.3 * s, now.bridge) };
      if (shown !== now) {
        uniforms.uRect.value = now.box;
        uniforms.uWay.value = now.way.texture();
        uniforms.uLong.value = now.way.length;
        uniforms.uSize.value = s;
        uniforms.uSea.value = now.sea;
        uniforms.uLevel.value = now.level;
        uniforms.uRing.value = [...now.ring, y.ring];
        uniforms.uHall.value = [...now.hall, y.hall];
        uniforms.uGorge.value = now.gorge;
        uniforms.uHut.value = [...now.hut, s, y.hut];
        uniforms.uFirs.value.forEach((v, i) => v.set(now.firs[i]?.x ?? 0, now.firs[i]?.z ?? 0, now.firs[i]?.height ?? 0));
        now.towers.forEach(([x, z], i) => { towers.set(i, { at: [x, now.level, z], turn: i * 1.9, scale: s * [1, 0.94, 0.72][i] }); if (i < 2) tower3.value[i].set(x, now.level + 2.5 * s, z, s); });
        landed.set(0, { at: [now.sea[0] + now.sea[2] * 0.86, now.level + 0.05, now.sea[1] + 0.55 * s], turn: -0.5, roll: 0.16, pitch: 0.05, scale: s });
        rails.set(0, { at: [now.ring[0], y.ring - 0.04 * s, now.ring[1]], scale: s });
        store.set(0, { at: [now.hall[0], y.hall, now.hall[1]], turn: now.hall[2], scale: s });
        const reach = 2 * (now.gorge[1] + 0.35 * s);
        span.set(0, { at: [now.gorge[0] - reach / 2, y.west + 0.03, now.bridge], scale: reach / SPAN });
        house.set(0, { at: [now.hut[0], y.hut, now.hut[1]], scale: s });
        if (firs) { group.remove(firs.mesh); firs.dispose(); }
        firs = new Trees(now.firs, shared, "light");
        group.add(firs.mesh);
      }
      // the train keeps going round
      const run = (time * PACE) / RING, gap = 1.27 / RING, ride = (props: Props, i: number, a: number, on_: number) => props.set(i, { at: [now.ring[0] + Math.cos(a) * now.ring[2], y.ring, now.ring[1] + Math.sin(a) * now.ring[2]], turn: a + Math.PI / 2, scale: s, lit: [on_, on_, 1, 1] });
      ride(loco, 0, run, on.ring);
      for (let i = 0; i < 5; i++) ride(cars, i, run - gap * (i + 1) - 0.16 / RING, on.ring);
      loco.light(1, [1, 0.72, 0.4], 7); loco.light(2, [1, 0.36, 0.08], 3);
      cars.light(1, AMBER, 2.6);
      towers.light(1, [1, 0.62, 0.26], 5);
      for (let i = 0; i < 3; i++) towers.set(i, { at: [now.towers[i][0], now.level, now.towers[i][1]], turn: i * 1.9, scale: s * [1, 0.94, 0.72][i], lit: [i < 2 ? on.sea : 0, 1, 1, 1] });
      // whatever swam through the night is still there: now and then its tail comes up, stands in the air and goes down again
      const u = frame.still ? 0.34 : (time / 11) % 1, out = smooth(0.02, 0.2, u) * (1 - smooth(0.44, 0.66, u)), big = 1.7 * s, spot: V3 = [now.sea[0] + 1.0 * s, now.level + lerp(-1.1, 0.05, out) * big, now.sea[1] + 0.5 * s];
      tail.set(0, { at: spot, turn: 1.25, roll: lerp(0.75, -0.2, smooth(0, 0.6, u)), scale: big });
      rings.value.set(spot[0], spot[2], smooth(0, 0.12, u) * (1 - smooth(0.6, 0.95, u)), big);
      store.light(1, AMBER, 2.4 * on.hall + 0.02);
      span.light(1, [1, 0.55, 0.2], 6 * on.bridge + 0.02);
      house.light(1, AMBER, 3.4 * on.hut + 0.05);
      burn.value = on.sea;
      // what hangs in the air: steam, smoke, mist in the canyon
      const { pos } = stage.pose(t, frame), eye = pos, nose = run + 0.52 / RING;
      list.length = 0;
      for (let i = 0; i < 18; i++) {
        const age = ((i / 18) + time * 0.14) % 1, back = nose - (age * PACE * 3.4) / RING;
        list.push({ at: [now.ring[0] + Math.cos(back) * now.ring[2] - age * 0.5 * s, y.ring + s * (0.85 + age * 1.5), now.ring[1] + Math.sin(back) * now.ring[2]], size: s * (0.09 + age * 0.62), thick: 0.85 * (1 - age) * Math.min(1, age * 14), age, seed: i * 0.37, heat: [0.8 * on.ring * (1 - age) ** 6, 0.34 * on.ring * (1 - age) ** 6, 0.1 * on.ring * (1 - age) ** 6], below: true });
      }
      for (let i = 0; i < 12; i++) { const age = (i / 12 + time * 0.05) % 1; list.push({ at: [now.hut[0] - 0.5 * s - age * 0.7 * s, y.hut + s * (1.95 + age * 2.4), now.hut[1] - 0.1 * s + 0.12 * Math.sin(age * 9) * s], size: s * (0.09 + age * 0.42), thick: 0.6 * (1 - age) * Math.min(1, age * 10), age, seed: i * 0.53 }); }
      for (let i = 0; i < 9; i++) list.push({ at: [now.gorge[0] + Math.sin(i * 5) * 0.3 * s, y.west - s * (2.3 + 0.3 * Math.sin(i * 3)), lerp(now.gorge[2] + 1.5 * s, now.gorge[3] - 1.5 * s, i / 8) + 0.2 * Math.sin(time * 0.11 + i)], size: 0.7 * s, wide: 2, thick: 0.2, age: 0.6, seed: i * 0.7 });
      for (let i = 0; i < 7; i++) list.push({ at: [now.sea[0] + Math.sin(i * 2.4 + time * 0.03) * now.sea[2] * 0.7, now.level + 0.22 * s, now.sea[1] + Math.cos(i * 3.7) * now.sea[3] * 0.62], size: 0.5 * s, wide: 3.2, thick: 0.13 * (0.4 + 0.6 * on.sea), age: 0.6, seed: i });
      puffs.draw(list, eye);
      // the two lamps that answered are still turning
      for (let i = 0; i < 2; i++) {
        const [x, z] = now.towers[i], from: V3 = [x, now.level + 2.53 * s * [1, 0.94][i], z], a = i ? 2.5 - time * 0.16 : 0.7 + time * 0.13, long = 7.5 * s;
        beams.set(i, from, [x + Math.cos(a) * long, from[1] - 0.7 * s, z + Math.sin(a) * long], 0.10 * s, 0.75 * s, [1.5 * on.sea, 0.85 * on.sea, 0.34 * on.sea]);
        glows.set(i, from, 0.15 * s, [1.5 * on.sea, 0.76 * on.sea, 0.26 * on.sea], 11);
      }
      const front = run + 0.68 / RING;
      glows.set(2, [now.ring[0] + Math.cos(front) * now.ring[2], y.ring + 0.56 * s, now.ring[1] + Math.sin(front) * now.ring[2]], 0.06 * s, [1.5 * on.ring, 0.9 * on.ring, 0.4 * on.ring], 12);
      for (let i = 0; i < 2; i++) { const side = i ? 1 : -1; glows.set(3 + i, [now.hall[0] + Math.cos(now.hall[2]) * 3.2 * s * side, y.hall + 0.85 * s, now.hall[1] + Math.sin(now.hall[2]) * 3.2 * s * side], 0.09 * s, [1.2 * on.hall, 0.6 * on.hall, 0.2 * on.hall], 9); }
      if (shown !== now) {
        shown = now;
        burnt = "";
      }
      const key = `${on.hall.toFixed(2)} ${on.hut.toFixed(2)} ${s}`;
      if (key === burnt) return false;
      const fresh = burnt === "";
      burnt = key;
      uniforms.uBurning.value.set(on.hall, on.hut);
      return fresh ? "shape" : "glow";
    },
    posts: (_t, frame) => shadows(pick(frame)),
    labels(t, frame) {
      // the names are written on the snow once the sun is there to read them by
      const now = pick(frame), s = now.size, off = 1 - (frame.portrait ? smooth(0.42, 0.47, t) : smooth(0.48, 0.54, t)), mark = (x: number, z: number, y: number): { at: V3; on: number } => ({ at: [x, ground(x, z) + y * s, z], on: (1 - lit(t, x, z)) * off });
      return {
        dvindex: mark(now.towers[0][0] * 0.5 + now.towers[1][0] * 0.5, now.towers[0][1], 1.2),
        // seen from this close, what is behind the railway is dark water, so there the name lies in front of it
        loop: frame.portrait ? mark(now.ring[0], now.ring[1] + now.ring[2] + 2.5, 0) : mark(now.ring[0], now.ring[1] - now.ring[2], 1.6),
        stocklane: mark(now.hall[0], now.hall[1], frame.portrait ? 3.3 : lerp(2.5, 3.9, smooth(1.9, 2.15, frame.aspect))),
        credit: mark(now.gorge[0], now.gorge[2] + 1.6 * s, 0.3),
        room: mark(now.hut[0] - (frame.portrait ? 0 : 0.7), now.hut[1], frame.portrait ? 2.1 : 2.9),
      };
    },
    walker(t, frame) {
      const { time, still } = frame, { way } = pick(frame), home = smooth(0.86, 0.93, t);
      stage.trail = way;
      return {
        s: walked(way, t), from: 0,
        // home again, and waving
        raise: home * (0.86 + (still ? 0 : 0.14 * Math.sin(time * 5))),
        power: 1 - smooth(0.44, 0.8, t), glow: lerp(0.3, 0.06, smooth(0.3, 0.75, t)), reach: 3.2,
      };
    },
    edge,
    pose(t, frame) {
      const { portrait, aspect } = frame, last = ending(frame);
      // the whole night on one plain, close enough to see that everything still moves; then further back, until there is a name in front of it.
      // The camera stands as far off as it takes to get both ends of it into the picture
      const from = (x: number, tilt: number, far: number, z: number): Pose => ({ pos: [x, far * Math.sin(tilt), z + far * Math.cos(tilt)], look: [x * 0.4, 0.2, z], fov: 45, focus: [far, far * 0.22, 0.55] });
      // and on an upright screen it glides along instead, from the sea to the hut
      const near = 28 * (0.462 / aspect) ** 0.8, glide = (x: number, far: number, z: number): Pose => ({ ...from(x, 0.68, far, z), look: [x * 0.93, 0.2, z] });
      const [map, on] = portrait ? [glide(-5.3, near, -15.4), glide(5.6, near * 0.97, -15.2)] : [from(-1.4, 0.72, 30 * Math.max(0.9, 1.6 / aspect), -15.1), from(1.8, 0.66, 28.8 * Math.max(0.9, 1.6 / aspect), -15.1)];
      const over: Pose = portrait ? { pos: [0, 44, 38], look: [0, 0, -9], fov: 47 } : { pos: [0.4, 29, 27], look: [0, 0, -11], fov: 45 };
      // on a phone the last words need more room than the first ones did
      const end: Pose = portrait ? { ...last, shift: [0, -0.13] } : last;
      return path([[portrait ? 0.19 : 0, map], [0.44, on], [0.61, over], [0.81, end], [1, end]], t);
    },
    door: {
      // out through the window with the first light on the peaks, then up, until the whole night lies below
      from: "room",
      out: (x, last) => swing(last, OUTSIDE, x * x, smooth(0, 1, x)),
      into: (x, start) => swing(OUTSIDE, start, smooth(0, 1, x), smooth(0.04, 1, x)),
    },
    air: (t) => mixAir(mixAir(BLUE, FIRST, smooth(0.04, 0.42, t)), AFTER, smooth(0.42, 0.84, t)),
  };
  return stage;
}

/** What is thin and tall throws a long shadow in the first light. */
const shadows = ((cache: WeakMap<Layout, (readonly [number, number, number, number])[]>) => (on: Layout) => {
  let list = cache.get(on);
  if (!list) {
    const s = on.size, x = on.gorge[1] + 0.35 * s;
    list = [...on.towers.map(([a, b], i) => [a, b, 0.3 * s, [2.9, 2.7, 2.1][i] * s] as const), ...[-1, 1].flatMap((side) => [-1, 1].map((z) => [on.gorge[0] + x * side, on.bridge + 0.27 * z * s, 0.05, 0.8 * s] as const)), [on.hut[0] - 0.5 * s, on.hut[1] - 0.1 * s, 0.13 * s, 1.85 * s] as const];
    cache.set(on, list);
  }
  return list;
})(new WeakMap());

/** Just outside the window of the room, looking up at the mountains with nothing of the ground in sight. */
const OUTSIDE: Pose = (() => { const pos = at(0, -0.25, EYE + 0.06), up = (24.5 * Math.PI) / 180; return { pos, look: [pos[0], pos[1] + Math.sin(up) * 30, pos[2] - Math.cos(up) * 30], fov: 44, shift: [0, 0] }; })();
/** First light, and morning. */
const FIRST: Air = { ...DAWN, zenith: [0.07, 0.17, 0.44], horizon: [0.5, 0.44, 0.58], ambient: [0.115, 0.2, 0.43], moonEl: 12, moonTint: [1, 0.6, 0.34], moonPower: 1.75, exposure: 0.8, contrast: 0.42 };
const AFTER: Air = { ...DAWN, zenith: [0.1, 0.27, 0.66], horizon: [0.69, 0.68, 0.84], ambient: [0.17, 0.29, 0.56], moonEl: 15, moonTint: [1, 0.76, 0.52], moonPower: 1.7, exposure: 0.78, contrast: 0.4 };
