import * as THREE from "three";
import { Dust } from "./dust";
import { Field, PATCH } from "./field";
import { Flakes } from "./flakes";
import { Grains } from "./grains";
import { ground } from "./land";
import { Lantern } from "./lantern";
import { Pass, target, type Uniforms } from "./passes";
import { Post, SIDES, type Side } from "./post";
import type { Quality } from "./quality";
import { Ridge } from "./ridge";
import { Sky } from "./sky";
import { Terrain } from "./terrain";
import { STEP, type Trail } from "./trail";
import { clamp01, lerp, mix3, mixAir, mixPose, NIGHT, smooth, type Air, type Entrance, type Frame, type Lamp, type Pose, type Stage, type StageContext, type StageId, type Steps, type V3 } from "./types";
import { Walker } from "./walker";

/** What the page is asking for: stage a at progress ta, on its way to stage b by `mix`. `va` picks the camera on a place's own page. */
export type Cue = { a: StageId; ta: number; va?: number; b?: StageId; tb?: number; mix?: number };

/** Words on one side of the picture, in CSS pixels. */
export type Ground = {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Dark words on a light ground. */
  day?: boolean;
  /** 0 to 1. Less where a real screen covers most of it anyway. */
  strength?: number;
  /** How far it takes to end, as a share of the width and of the height, how far out of focus the picture is there, and how dark apart from what the words need, 0 to 1. */
  soft?: readonly [number, number];
  blur?: number;
  shade?: number;
};

/** What the ground on one side is at this moment: centre and half size, how dark, how light, how soft. It is always a little behind what is wanted. */
type Bed = { want: Ground | null; at: THREE.Vector4; night: number; day: number };

type Slot = { stage: StageId | null; target: THREE.WebGLRenderTarget; dirty: boolean };
type Loaded = { stage: Stage; pass: Pass | null };
type Shot = { stage: Stage; pose: Pose; air: Air; steps: Steps | null; trail: Trail | null; lamp: Lamp | null };
/** One picture: which place, at which moment of it, and how far it is on its way in or out. */
type View = { id: StageId; t: number; pass: number; shot: Shot; /** The place that shares the relief textures with it. */ other: StageId | null };
/** What to show: a picture, and while the scene changes the last one of the old place on top of it, of which `gone` has already been blown away. */
type Now = { view: View; gone: number; wide: number; last: { key: string; view: () => View } | null };
type Posts = readonly (readonly [number, number, number, number])[];

const WIND = new THREE.Vector2(0.86, 0.51);
/** Direction from azimuth and elevation in radians. */
const aim = (v: THREE.Vector3, az: number, el: number) => v.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
/**
 * A change of scene, 0 to 1. Up to LEAVE of it the old place is live, from then on the new one,
 * and until ARRIVE the wind is still carrying off the last picture of the old one. So there is a place to see at every moment.
 */
const LEAVE = 0.34, ARRIVE = 0.68;
const NONE: Posts = [];

const DECODE = /* glsl */ `
precision highp float; precision highp sampler2D;
in vec2 vUv; out vec4 o; uniform sampler2D uSrc;
void main() { vec4 t = texelFetch(uSrc, ivec2(gl_FragCoord.xy), 0); o = vec4((floor(t.r * 255. + .5) * 256. + floor(t.g * 255. + .5)) / 65535., t.b, 0., 1.); }
`;

/** Helpers every relief shader can use. */
const RELIEF = /* glsl */ `
precision highp float; precision highp sampler2D;
in vec2 vUv;
uniform float uPatch;
#define PI 3.14159265359
#define sat(x) clamp(x, 0.0, 1.0)
float h11(float p) { p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 h22(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float noise(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * f * (f * (f * 6. - 15.) + 10.); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
float segment(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * sat(dot(pa, ba) / dot(ba, ba))); }
`;

export type WorldOptions = { canvas: HTMLCanvasElement; quality: Quality; assets: string; stages: Record<string, () => Promise<Stage>> };

export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(42, 1, 0.1, 900);
  readonly shared: Uniforms;
  private scene = new THREE.Scene();
  private air = new THREE.Scene();
  private field: Field;
  private terrain: Terrain;
  private ridge!: Ridge;
  private sky!: Sky;
  private dust: Dust;
  private flakes: Flakes;
  private grains: Grains | null = null;
  private lantern: Lantern;
  private walker: Walker;
  private post: Post;
  private slots: [Slot, Slot];
  private stages = new Map<StageId, Loaded>();
  private pending = new Map<StageId, Promise<void>>();
  private blank: THREE.DataTexture;

  private cue: Cue = { a: "name", ta: 0 };
  /** Someone jumped: the place they left is blown away on a clock of its own. */
  /** What was asked for when there was last a picture of it. */
  private shown: Cue | null = null;
  private trip: { from: Cue; t: number; seconds: number; n: number } | null = null;
  private trips = 0;
  /** Which last picture is being kept, and whether the shadows have to be right at once because it has just been made. */
  private kept = "";
  private whole = false;

  /** `x`, `y`: where the hand is in the picture. `mx`, `my`: how far it swings the moon, and `sx`, `sy` where the moon has got to. */
  private hand = { x: 0, y: 0, mx: 0, my: 0, sx: 0, sy: 0, down: false, drawing: 0, live: 0 };
  private touched = false;
  private fresh = true;
  private stale = false;
  private ray = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private point = new THREE.Vector3();
  private beds = Object.fromEntries(SIDES.map((side) => [side, { want: null, at: new THREE.Vector4(0.5, 0.5, 0, 0), night: 0, day: 0 }])) as Record<Side, Bed>;
  private flare = 0;
  private faded = 0;
  private odd = false;
  /** 1 draws everything. 2 redraws the shadows every other frame and halves what floats in the air. */
  private thrift = 1;

  private size = { w: 1, h: 1, dpr: 1, view: 1 };
  /** The narrowest and the widest screen that the opening looks the same on as it does on this one. */
  private shape: { least: number; most: number; only?: string } = { least: Infinity, most: 0 };
  /** Whether everything that is drawn into has that size by now. */
  private cut = false;
  private time = 0;
  private settle = 0;
  private seen = new THREE.Vector4();
  private light = new THREE.Vector4();
  private seenLamp = new THREE.Vector4();
  private seenWalker = new THREE.Vector4();
  private lastPosts: Posts = NONE;
  private felt = { wind: 1.5, step: 0, place: "name" as StageId };
  /** How far the visitor can swing the moon here. Close to nothing where there is no moon to see. */
  swing = 1;

  constructor(private options: WorldOptions) {
    const { canvas, quality } = options;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, depth: false, powerPreference: "high-performance" });
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.autoClear = false;
    renderer.info.autoReset = false;
    this.renderer = renderer;

    this.shared = {
      uMoonDir: { value: new THREE.Vector3(0, 0.2, -1).normalize() },
      uMoonAt: { value: new THREE.Vector3(0, 0.2, -1).normalize() },
      uMoonCol: { value: new THREE.Vector3() },
      uZenith: { value: new THREE.Vector3() },
      uHorizon: { value: new THREE.Vector3() },
      uAmbient: { value: new THREE.Vector3() },
      uGlow: { value: 1 },
      uDawn: { value: new THREE.Vector4(0, 0, 0, 0) },
      uLantern: { value: new THREE.Vector4(0, 0, 0, 0) },
      uLanternCol: { value: new THREE.Vector3() },
      uTime: { value: 0 },
      uFog: { value: new THREE.Vector2(0.0052, 0.045) },
      uBank: { value: 1 },
      uRes: { value: new THREE.Vector2(1, 1) },
      uWorld: { value: null },
    };
    this.blank = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    this.blank.needsUpdate = true;
    this.lens = quality.lens;

    this.field = new Field({ size: quality.field, lightSize: quality.light, trailSize: quality.trail, steps: quality.steps, lanternSteps: quality.lampSteps }, WIND, {
      dir: this.shared.uMoonDir,
      lantern: this.shared.uLantern,
    });
    this.terrain = new Terrain(this.field, quality.segments, this.shared);
    this.dust = new Dust(quality.dust, this.shared);
    this.flakes = new Flakes(quality.flakes, this.shared);
    this.lantern = new Lantern(this.shared);
    this.walker = new Walker(this.shared);
    this.post = new Post(quality.samples, quality.bloom);
    const slot = (): Slot => ({ stage: null, target: target(quality.field, quality.field), dirty: true });
    this.slots = [slot(), slot()];
    this.scene.add(this.terrain.mesh, this.walker.mesh);
    this.air.add(this.lantern.mesh, this.dust.points, this.flakes.mesh);
    if (quality.grains && renderer.extensions.has("EXT_color_buffer_float")) {
      this.grains = new Grains(quality.grains, this.field.field.textures[0], this.field.light.texture, this.shared, WIND, this.field.hit);
      this.air.add(this.grains.points);
    }
  }

  // ---- loading -------------------------------------------------------------------------------------------------

  private image(url: string, exact: boolean) {
    return new Promise<THREE.Texture>((resolve, reject) => {
      new THREE.TextureLoader().load(
        this.options.assets + url,
        (t) => {
          t.colorSpace = THREE.NoColorSpace;
          t.flipY = false;
          t.premultiplyAlpha = false;
          t.generateMipmaps = !exact;
          t.minFilter = exact ? THREE.NearestFilter : THREE.LinearMipmapLinearFilter;
          t.magFilter = exact ? THREE.NearestFilter : THREE.LinearFilter;
          resolve(t);
        },
        undefined,
        () => reject(new Error(`Could not load ${url}`)),
      );
    });
  }

  private context(): StageContext {
    return {
      renderer: this.renderer,
      quality: this.options.quality,
      shared: this.shared,
      packed: async (url) => {
        const src = await this.image(url, true);
        const img = src.image as { width: number; height: number };
        const rt = target(img.width, img.height);
        const pass = new Pass(DECODE, { uSrc: { value: src } });
        pass.render(this.renderer, rt);
        pass.dispose();
        src.dispose();
        return rt.texture;
      },
      texture: (url) => this.image(url, false),
      bake: (glsl, size, uniforms = {}) => {
        const rt = target(size, size);
        const pass = new Pass(`${RELIEF}\nout vec4 oBake;\n${glsl}\nvoid main() { oBake = bake((vUv - .5) * uPatch); }`, { uPatch: { value: PATCH }, ...uniforms });
        pass.render(this.renderer, rt);
        pass.dispose();
        return rt.texture;
      },
      field: () => ({ height: this.field.field.textures[0], light: this.field.light.texture }),
    };
  }

  async load() {
    const [ridge, moon] = await Promise.all([this.image("ridge.webp", true), this.image("moon.webp", false)]);
    this.ridge = new Ridge(ridge, this.shared, this.options.quality.ridge);
    this.sky = new Sky(moon, this.shared);
    this.scene.add(this.ridge.mesh, this.sky.mesh);
  }

  /** Fetch and compile a stage ahead of time. Safe to call repeatedly. */
  prepare(id: StageId): Promise<void> {
    let job = this.pending.get(id);
    if (!job) {
      job = (async () => {
        const make = this.options.stages[id];
        if (!make) throw new Error(`Unknown stage ${id}`);
        const stage = await make();
        await stage.load?.(this.context());
        if (stage.trail && !stage.bare) this.renderer.initTexture(stage.trail.texture());
        const pass = stage.relief
          ? new Pass(`${RELIEF}\nout vec4 oRelief;\n${stage.relief.glsl}\nvoid main() { oRelief = relief((vUv - .5) * uPatch); }`, { uPatch: { value: PATCH }, ...stage.relief.uniforms })
          : null;
        if (stage.object) {
          stage.object.visible = false;
          this.scene.add(stage.object);
          await this.renderer.compileAsync(stage.object, this.camera, this.scene);
        }
        if (stage.floats) {
          stage.floats.visible = false;
          this.air.add(stage.floats);
          await this.renderer.compileAsync(stage.floats, this.camera, this.air);
        }
        await pass?.compile(this.renderer);
        this.stages.set(id, { stage, pass });
      })();
      job.catch(() => this.pending.delete(id));
      this.pending.set(id, job);
    }
    return job;
  }

  ready(id: StageId) {
    return this.stages.has(id);
  }

  /** Link every shader before the first frame, so the page stays responsive while it happens. */
  async compile() {
    const { renderer, camera } = this;
    await Promise.all([renderer.compileAsync(this.scene, camera), renderer.compileAsync(this.air, camera), ...Pass.compileAll(renderer)]);
  }

  // ---- input ---------------------------------------------------------------------------------------------------

  /** `view` is the part of the height that is always in sight. Every picture is composed for that part, and runs on below it. For `shape` see lib/first.ts. */
  resize(w: number, h: number, dpr: number, view = h, shape = this.shape) {
    this.size = { w, h, dpr, view: Math.min(h, Math.max(1, view)) };
    this.shape = shape;
    this.camera.aspect = w / this.size.view;
    (this.post.final.uniforms.uScreen.value as THREE.Vector2).set(w, h);
    this.cut = false;
  }

  /** A canvas with a new size is empty. So it only gets one at the moment there is something to draw on it, and nobody ever sees it black. */
  private allot() {
    const { w, h, dpr } = this.size, pw = Math.max(2, Math.round(w * dpr)), ph = Math.max(2, Math.round(h * dpr));
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(pw, ph, false);
    this.post.resize(pw, ph);
    this.shared.uWorld.value = this.post.scene.texture;
    (this.shared.uRes.value as THREE.Vector2).set(pw, ph);
    this.settle = 0;
    this.kept = "";
    this.cut = true;
  }

  /** Pointer in -1..1 across the canvas. `down` presses into the snow. */
  pointer(x: number, y: number, down: boolean) {
    if (down && !this.hand.down) this.fresh = true;
    this.hand.x = x;
    this.hand.y = y;
    this.hand.down = down;
    this.touched = true;
  }

  /** Put the moon somewhere without a pointer: a slider, arrow keys. -1..1. */
  aim(x: number, y = 0) {
    this.hand.mx = x;
    this.hand.my = y;
  }

  /** Where words stand on one side of the picture, or nothing. The picture gives way to them: it darkens, or brightens for dark ones, and falls out of focus there. */
  ground(side: Side, words: Ground | null) {
    this.beds[side].want = words;
  }

  /** The ground follows the words, a little behind them. The last picture of a place has none of it, except for the menu. */
  private lay(step: number, still: boolean, keep: boolean) {
    const { w, h } = this.size, { uGround, uCover, uEase } = this.post.final.uniforms, k = still ? 1 : 1 - Math.exp(-step * 7.5);
    SIDES.forEach((side, i) => {
      const bed = this.beds[side], { want, at } = bed, power = want?.strength ?? 1;
      if (want) {
        // it runs on past the side it is on, so it only ever has edges where there is picture left
        const pad = 12, left = side === "right" ? want.x - pad : -w, right = side === "left" ? want.x + want.w + pad : 2 * w;
        const top = side === "below" ? want.y - pad : side === "left" || side === "right" ? want.y - pad : -h, bottom = side === "above" || side === "menu" ? want.y + want.h + pad * 0.5 : side === "below" || side === "whole" ? 2 * h : want.y + want.h + pad;
        const x = (left + right) / 2 / w, y = 1 - (top + bottom) / 2 / h, a = (right - left) / 2 / w, b = (bottom - top) / 2 / h, move = bed.night + bed.day < 0.02 ? 1 : k;
        at.set(lerp(at.x, x, move), lerp(at.y, y, move), lerp(at.z, a, move), lerp(at.w, b, move));
        const [across, down] = want.soft ?? (side === "left" || side === "right" ? [0.26, 0.5] : side === "menu" ? [1, 0.08] : [1, 0.2]);
        (uCover.value as THREE.Vector4[])[i].set(0, 0, Math.max(across, 230 / w), down);
        (uEase.value as THREE.Vector2[])[i].set(want.blur ?? (side === "menu" ? 0.4 : 1), want.shade ?? (side === "menu" ? 0.45 : 0.8));
      }
      const settle = (now: number, goal: number) => (Math.abs(goal - now) < 0.004 ? goal : lerp(now, goal, k));
      bed.night = settle(bed.night, want && !want.day ? power : 0);
      bed.day = settle(bed.day, want?.day ? power : 0);
      (uGround.value as THREE.Vector4[])[i].copy(at);
      const cover = (uCover.value as THREE.Vector4[])[i];
      cover.x = keep && side !== "menu" ? 0 : bed.night;
      cover.y = keep && side !== "menu" ? 0 : bed.day;
    });
  }

  /** Draw less, without rebuilding anything: no edge smoothing on shapes, no lens blur, fewer shadows, less in the air. */
  spare(level: 0 | 1 | 2) {
    const { quality } = this.options;
    this.thrift = level === 2 ? 2 : 1;
    this.lens = quality.lens && level < 2;
    const samples = level === 0 ? quality.samples : 0;
    if (samples !== this.post.samples) {
      this.post.samples = samples;
      this.resize(this.size.w, this.size.h, this.size.dpr, this.size.view);
    }
    this.dust.points.geometry.setDrawRange(0, Math.round(quality.dust / this.thrift));
  }
  private lens: boolean;

  set(cue: Cue) {
    this.cue = cue;
  }

  /** Go from wherever we are straight to a new cue. */
  travel(cue: Cue, seconds: number) {
    const now = this.shown ?? this.cue, from: Cue = now.b && (now.mix ?? 0) > 0.5 ? { a: now.b, ta: now.tb ?? 0 } : { a: now.a, ta: now.ta, va: now.va };
    if (this.stages.has(from.a)) this.trip = { from, t: 0, seconds, n: ++this.trips };
    this.cue = cue;
  }

  // ---- directing -----------------------------------------------------------------------------------------------

  /** What a stage wants the camera to see at progress t. `extra` keeps the walker walking through a handover. */
  private shoot(id: StageId, t: number, extra: number, frame: Frame, view?: number): Shot {
    const { stage } = this.stages.get(id)!;
    // the camera first: how big a lantern has to be depends on where it is seen from
    const pose = view !== undefined && stage.view ? stage.view(view, t, frame) : stage.pose(t, frame);
    const steps = stage.trail ? (stage.walker?.(t, frame) ?? null) : null;
    return {
      stage,
      pose,
      air: { ...NIGHT, ...stage.air?.(t, frame) },
      steps: steps && { ...steps, s: steps.s + (steps.stand ? 0 : extra) },
      trail: stage.trail ?? null,
      lamp: stage.lamp?.(t, frame) ?? null,
    };
  }

  /** Close behind the walker, slightly to one side. Identical in every place, which is what hides the change of place. */
  private follow(portrait: boolean): Pose {
    const { root } = this.walker, f = this.walker.uniforms.uAhead.value as THREE.Vector3, r = this.walker.uniforms.uAside.value as THREE.Vector3;
    const back = portrait ? 4.6 : 3.5, aside = portrait ? -0.35 : -1.15;
    return {
      pos: [root.x - f.x * back + r.x * aside, root.y + 1.62, root.z - f.z * back + r.z * aside],
      look: [root.x + f.x * 2.2 + r.x * 0.1, root.y + 1.06, root.z + f.z * 2.2 + r.z * 0.1],
      fov: 40,
      focus: [back, 1.1, 0.8],
    };
  }

  /** On the way to the close-up the lens stays on the walker, however far off they still are. */
  private close(pose: Pose, from: Pose["focus"], k: number): Pose {
    const { root } = this.walker, far = Math.hypot(pose.pos[0] - root.x, pose.pos[1] - root.y - 1, pose.pos[2] - root.z), to = from && from[2] > 0 ? smooth(0, 0.4, k) : 1;
    return { ...pose, focus: [lerp(from?.[0] ?? far, far, to), lerp(from?.[1] ?? far, Math.max(1.1, far * 0.3), to), lerp(from?.[2] ?? 0, 0.8, k)] };
  }

  private assign(a: StageId, b: StageId | null) {
    const [s0, s1] = this.slots;
    if (s0.stage !== a && s1.stage === a) this.slots = [s1, s0];
    if (this.slots[0].stage !== a) Object.assign(this.slots[0], { stage: a, dirty: true });
    if (b && this.slots[1].stage !== b) Object.assign(this.slots[1], { stage: b, dirty: true });
  }

  private walk(shot: Shot) {
    const { stage } = shot, rise = stage.bare ? (x: number, z: number) => (stage.rise?.(x, z) ?? 0) - ground(x, z) : stage.rise && ((x: number, z: number) => stage.rise!(x, z));
    if (shot.steps && shot.trail) this.walker.set(shot.trail, shot.steps, this.time, WIND, shot.air.wind / 12, rise);
    else this.walker.mesh.visible = false;
  }

  /** One place by itself. */
  private alone(id: StageId, t: number, va: number | undefined, frame: Frame): View {
    const shot = this.shoot(id, t, 0, frame, va);
    this.walk(shot);
    return { id, t, pass: 0, shot, other: null };
  }

  /** What to show. Everything here is a function of the cue, so it runs backwards as well as forwards. */
  private direct(frame: Frame, lapse: number): Now | null {
    let { a, ta, va, b, mix = 0 } = this.cue;
    const { tb = 0 } = this.cue;
    const { trip } = this;
    if (trip) {
      // it leaves once there is somewhere to arrive
      if (this.stages.has(a)) trip.t += Math.min(lapse, trip.seconds * 0.3) / trip.seconds;
      if (trip.t >= 1) this.trip = null;
    }
    if (!this.stages.has(a)) {
      if (trip) return { view: this.alone(trip.from.a, trip.from.ta, trip.from.va, frame), gone: 0, wide: 1, last: null };
      if (!b || !this.stages.has(b)) return null;
      a = b; ta = tb; va = undefined; b = undefined;
    }
    if (!b || !this.stages.has(b) || b === a) { b = undefined; mix = 0; }
    if (b && mix >= 1) { a = b; ta = tb; va = undefined; b = undefined; mix = 0; }
    const wide = frame.portrait ? 0.5 : 0.62;
    if (this.trip) {
      const { from, t, n } = this.trip, second = b !== undefined && mix >= 0.5;
      return { view: second ? this.alone(b!, tb, undefined, frame) : this.alone(a, ta, va, frame), gone: smooth(0, 1, t), wide, last: { key: `trip ${n}`, view: () => this.alone(from.a, from.ta, from.va, frame) } };
    }
    if (!b || mix <= 0) return { view: { ...this.alone(a, ta, va, frame), other: b ?? null }, gone: 0, wide, last: null };

    const next = this.stages.get(b)!.stage, { door, entrance = "gust" } = next;
    if (door?.from === a) {
      // one unbroken move through an opening
      const second = mix >= 0.5, going: Frame = { ...frame, pass: mix }, coming: Frame = { ...frame, pass: mix - 1 };
      const A = this.shoot(a, ta, 0, going, va), B = this.shoot(b, tb, 0, coming), shot = second ? B : A;
      this.walk(shot);
      // nothing floats in an opening: what is in the air on one side stays there
      const drift = (p: number, q: number) => (second ? q * smooth(0.65, 1, mix) : p * (1 - smooth(0, 0.35, mix)));
      const pose = second ? door.into(2 * mix - 1, B.pose, coming) : door.out(2 * mix, A.pose, going);
      const air = { ...mixAir(A.air, B.air, smooth(0.1, 0.9, mix)), snow: drift(A.air.snow, B.air.snow), dust: drift(A.air.dust, B.air.dust), grains: drift(A.air.grains, B.air.grains) };
      return { view: { id: second ? b : a, t: second ? tb : ta, pass: second ? mix - 1 : mix, shot: { ...shot, pose, air }, other: second ? a : b }, gone: 0, wide, last: null };
    }

    const leaving = () => this.passing(a, ta, va, b!, 0.5, entrance, frame);
    if (mix < LEAVE) return { view: this.passing(a, ta, va, b, (0.5 * mix) / LEAVE, entrance, frame), gone: 0, wide, last: null };
    const gone = clamp01((mix - LEAVE) / (ARRIVE - LEAVE));
    return {
      view: this.passing(b, tb, undefined, a, -0.5 * (1 - (mix - LEAVE) / (1 - LEAVE)), entrance, frame), gone,
      wide: entrance === "lantern" ? wide * 1.7 : wide, last: { key: `${a} ${b}`, view: leaving },
    };
  }

  /** A place on its way out (`pass` 0 to 0.5) or in (-0.5 to 0). */
  private passing(id: StageId, t: number, va: number | undefined, other: StageId, pass: number, entrance: Entrance, frame: Frame): View {
    const shot = this.shoot(id, t, pass * 7, { ...frame, pass }, va), air = { ...shot.air };
    // how close it is to the change. Coming in, it stays there until the old picture has gone
    const k = pass > 0 ? smooth(0, 0.5, pass) : 1 - smooth(-0.5 * (1 - (ARRIVE - LEAVE) / (1 - LEAVE)) - 0.04, 0, pass);
    this.walk(shot);
    let { pose } = shot;
    if (entrance === "lantern" && shot.steps) {
      pose = this.close(mixPose(pose, this.follow(frame.portrait), k), pose.focus, k);
      const dim = (v: V3, x: number) => mix3(v, [v[0] * x, v[1] * x, v[2] * x], k), less = (v: number, x: number) => v * lerp(1, x, k);
      Object.assign(air, { moonPower: less(air.moonPower, 0.4), zenith: dim(air.zenith, 0.6), horizon: dim(air.horizon, 0.5), ambient: dim(air.ambient, 0.6), glow: less(air.glow, 0.4), halo: less(air.halo, 0), ring: less(air.ring, 0), snow: lerp(air.snow, Math.max(air.snow, 0.42), k), hand: less(air.hand, 0) });
      if (shot.steps.glow !== undefined) shot.steps = { ...shot.steps, glow: lerp(shot.steps.glow, 0.07, k) };
    } else if (!shot.stage.bare) Object.assign(air, { snow: lerp(air.snow, 1, k * 0.8), wind: lerp(air.wind, 12, k), fog: lerp(air.fog, Math.max(air.fog, 0.018), k) });
    if (entrance === "flare" && pass < 0) air.flare = Math.max(air.flare, 0.5 * k);
    return { id, t, pass, shot: { ...shot, pose, air }, other };
  }

  // ---- frame ---------------------------------------------------------------------------------------------------

  /** `lapse` is the time that really went by. Jumps follow it, so a slow machine sees fewer pictures of one and not a longer one. */
  frame(dt: number, still = false, lapse = dt) {
    const step = Math.min(dt, 1 / 20);
    this.time += step;
    const { aspect } = this.camera, least = Math.min(aspect, this.shape.least);
    this.hand.live = this.hand.down || this.touched ? 1 : Math.max(0, this.hand.live - step * 0.9);
    const frame: Frame = { time: this.time, dt: step, aspect, least, portrait: aspect < 0.8, still, hand: { ray: this.ray.ray, live: this.hand.live }, pass: 0 };
    this.shared.uTime.value = this.time;
    let now = this.direct(frame, lapse);
    if (!now) return false;
    if (this.stages.has(this.cue.a)) this.shown = this.cue;
    const empty = !this.cut;
    if (empty) this.allot();
    const { uTurn } = this.post.final.uniforms, changing = now.last && now.gone < 1;
    if (changing && this.kept !== now.last!.key) {
      // the last picture of the old place is taken once. The screen keeps what is on it for this one frame, if there is anything on it
      (uTurn.value as THREE.Vector2).set(0, 1);
      this.draw(now.last!.view(), frame, 0, still, true);
      this.kept = now.last!.key;
      if (!still && !empty) return true;
      now = this.direct(frame, 0)!;
    }
    (uTurn.value as THREE.Vector2).set(changing ? Math.max(0.0001, now.gone) : 1, now.wide);
    this.draw(now.view, frame, step, still, false);
    return true;
  }

  /** Set the place up and draw it: on the screen, or, with `keep`, into the picture that stays while the next one takes over. */
  private draw({ id, t, pass, shot, other }: View, frame: Frame, step: number, still: boolean, keep: boolean) {
    const { pose, air, steps, stage } = shot, { shared } = this, bare = stage.bare ?? false, during: Frame = { ...frame, pass };

    if (!keep) this.swing = air.hand;
    // the visitor's hand, eased so shadows swing rather than snap
    const ease = still ? 1 : 1 - Math.exp(-step * 3.2);
    this.hand.sx = lerp(this.hand.sx, this.hand.mx, ease);
    this.hand.sy = lerp(this.hand.sy, this.hand.my, ease);
    const az = THREE.MathUtils.degToRad(air.moonAz + this.hand.sx * 26 * air.hand);
    const el = THREE.MathUtils.degToRad(air.moonEl + this.hand.sy * 3 * air.hand);
    const dir = shared.uMoonDir.value as THREE.Vector3;
    aim(dir, az, el);
    aim(shared.uMoonAt.value as THREE.Vector3, az + THREE.MathUtils.degToRad(air.discAz), el + THREE.MathUtils.degToRad(air.discEl));
    (shared.uMoonCol.value as THREE.Vector3).fromArray(air.moonTint).multiplyScalar(air.moonPower);
    (shared.uZenith.value as THREE.Vector3).fromArray(air.zenith);
    (shared.uHorizon.value as THREE.Vector3).fromArray(air.horizon);
    (shared.uAmbient.value as THREE.Vector3).fromArray(air.ambient);
    const [r, g, b] = stage.shade ?? air.ambient, light = Math.max(1e-6, r * 0.2126 + g * 0.7152 + b * 0.0722);
    (this.post.final.uniforms.uShade.value as THREE.Vector3).set(r / light, g / light, b / light);
    shared.uGlow.value = air.glow;
    const edge = stage.edge?.(t, during), flat = Math.hypot(dir.x, dir.z) || 1;
    if (edge === undefined) (shared.uDawn.value as THREE.Vector4).w = 0;
    else (shared.uDawn.value as THREE.Vector4).set((-dir.x / flat) * 0.12, (-dir.z / flat) * 0.12, edge, 0.32);
    (shared.uFog.value as THREE.Vector2).x = air.fog;
    shared.uBank.value = bare || stage.open ? 0 : 1;

    // the lantern: in the walker's hand unless the stage puts it somewhere else
    const held = steps && (steps.on ?? 1) > 0.01;
    const lamp = shot.lamp ?? (held ? { pos: this.walker.lantern.toArray(), reach: steps.reach ?? 3.4, power: (steps.power ?? 1) * (steps.on ?? 1), size: steps.glow ?? 0.07 } : null);
    const lantern = shared.uLantern.value as THREE.Vector4;
    if (lamp) lantern.set(lamp.pos[0], lamp.pos[1], lamp.pos[2], lamp.power > 0.001 ? lamp.reach : 0);
    else lantern.w = 0;
    // a flame is never perfectly steady
    const flicker = still ? 1 : 1 + 0.05 * Math.sin(this.time * 9.1) * Math.sin(this.time * 5.3 + 1) + 0.03 * Math.sin(this.time * 17.7);
    (shared.uLanternCol.value as THREE.Vector3).set(3.2, 1.35, 0.42).multiplyScalar((lamp?.power ?? 0) * flicker);
    this.lantern.mesh.visible = Boolean(lamp && lamp.power > 0.001 && (lamp.size ?? 0) > 0.001);
    this.lantern.uniforms.uSize.value = lamp?.size ?? 0;
    this.lantern.uniforms.uCore.value = Math.min(1, lamp?.power ?? 0) * flicker;
    this.field.walker.set(this.walker.root.x, this.walker.root.z, steps?.size ?? 1, held ? (steps.on ?? 1) : 0);
    if (steps && shot.trail && !bare) this.terrain.tread(shot.trail.texture(), steps.from ?? -1e4, steps.s, steps.on ?? 1);
    else this.terrain.tread(null, 0, 0, 0);

    // camera, never quite still
    const { camera } = this;
    camera.fov = pose.fov;
    camera.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
    if (!still) {
      const reach = Math.min(1, Math.hypot(pose.pos[0] - pose.look[0], pose.pos[1] - pose.look[1], pose.pos[2] - pose.look[2]) / 30);
      // sideways as the visitor sees it, wherever the camera is facing
      const fx = pose.look[0] - pose.pos[0], fz = pose.look[2] - pose.pos[2], level = Math.hypot(fx, fz), side = (this.hand.sx * 0.4 + Math.sin(this.time * 0.21) * 0.1) * (0.15 + 0.85 * reach);
      camera.position.x += level > 1e-3 ? (side * -fz) / level : side;
      camera.position.z += level > 1e-3 ? (side * fx) / level : 0;
      camera.position.y += (this.hand.sy * 0.2 + Math.sin(this.time * 0.17 + 2) * 0.07) * (0.15 + 0.85 * reach);
    }
    camera.lookAt(pose.look[0], pose.look[1], pose.look[2]);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    // on a phone lying on its side the menu and the words take a large share: there everything is a little smaller, stands on the same lower edge and goes further aside. The opening is the same on every screen of a shape
    const lens = camera.projectionMatrix.elements, part = this.size.view / this.size.h, low = id === "name" ? (this.shape.only === "low" ? 1 : 0) : camera.aspect > 1 ? 1 - smooth(420, 600, this.size.view) : 0, fit = 1 - 0.13 * low;
    lens[0] *= fit;
    lens[5] *= part * fit;
    lens[8] = -(pose.shift?.[0] ?? 0) * (1 + 0.2 * low);
    lens[9] = (1 - fit * (1 + (pose.shift?.[1] ?? 0))) * part - (1 - part);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    this.ray.setFromCamera(this.ndc.set(this.hand.x, this.hand.y), camera);
    this.ridge.carry.set(camera.position.x * 0.86, (camera.position.z - 36) * 0.86);

    // the shape of the snow here, and of the place that comes before or after it, so that it is ready
    this.assign(id, other);
    const loaded = this.stages.get(id)!;
    this.field.tall.value = stage.tall ?? 3.4;
    for (const [name, { stage: { object, floats } }] of this.stages) {
      if (object) object.visible = name === id;
      if (floats) floats.visible = name === id;
    }
    let moved = false, glowed = false;
    const change = stage.update?.(t, during) ?? false, slot = this.slots[0];
    if (change || slot.dirty) {
      loaded.pass?.render(this.renderer, slot.target);
      if (slot.dirty || change === "shape") moved = true;
      else glowed = true;
      slot.dirty = false;
    }
    const posts = stage.posts?.(t, during) ?? NONE, f = this.field.uniforms, relief = loaded.pass ? slot.target.texture : this.blank;
    if (f.uRelief.value !== relief) moved = true;
    f.uRelief.value = relief;

    // nothing of the snow is in the picture: whatever has changed there can wait until somebody sees it
    if (bare) { this.stale ||= moved || glowed; moved = glowed = false; this.hand.drawing = 0; }
    else if (this.stale) { moved = true; this.stale = false; }
    // the visitor's marks: find the point on the real surface, then press it
    if (!bare && (this.touched || this.hand.down)) {
      this.field.reach(this.renderer, this.ray.ray, this.fresh);
      this.fresh = false;
    }
    if (this.hand.down && !bare) this.hand.drawing = 14;
    if (this.hand.drawing > 0) {
      this.hand.drawing -= step;
      this.faded += step;
      // the wind fills marks in slowly; in smaller helpings the fade would round to nothing and never finish
      if (this.hand.down || this.faded > 0.1) {
        this.field.mark(this.renderer, this.hand.down, this.faded);
        this.faded = 0;
        moved = true;
      }
    }

    if (posts !== this.lastPosts && !bare) {
      this.field.setPosts(posts);
      this.lastPosts = posts;
      moved = true;
    }
    this.light.set(dir.x, dir.y, dir.z, 0);
    if (moved || gap(this.light, this.seen) > 2e-4 || gap(lantern, this.seenLamp) > 1e-3 || gap(this.field.walker, this.seenWalker) > 1e-3) this.settle = 0;
    this.seen.copy(this.light);
    this.seenLamp.copy(lantern);
    this.seenWalker.copy(this.field.walker);
    if (moved || glowed) this.field.compose(this.renderer);
    if (!bare && ((this.settle < 14 && (this.thrift === 1 || this.settle === 0 || (this.odd = !this.odd))) || still)) {
      if (still || keep || this.whole) for (let i = 0; i < 6; i++) this.field.shadow(this.renderer, i / (i + 1));
      else this.field.shadow(this.renderer, this.settle === 0 ? 0.55 : 0.86);
      this.terrain.setLight(this.field.light.texture);
      this.grains?.setLight(this.field.light.texture);
      this.settle++;
    }

    // after a last picture everything has to be back in its place at once
    this.whole = keep;

    const { wind } = air;
    if (!keep) this.felt = { wind, step: held && !steps?.stand ? Math.floor((steps?.s ?? 0) / STEP) : 0, place: id };
    if (this.grains) this.grains.points.visible = !bare;
    if (this.grains && !bare) {
      const u = this.grains.sim.uniforms, extra = stage.grains?.(t, during);
      u.uWind.value = extra?.wind ?? wind;
      (u.uSource.value as THREE.Vector4).set(...(extra?.source ?? ([0, 0, 1, 0] as const)));
      (u.uFlow.value as THREE.Vector4).set(...(extra?.flow ?? ([0, 0, 2.6, 0] as const)));
      (u.uHand.value as THREE.Vector2).y = this.touched ? 1 : 0;
      this.grains.uniforms.uGrains.value = air.grains;
      if (step > 0) this.grains.step(this.renderer, step);
    }
    if (!keep) this.touched = false;
    this.flakes.step(still ? 0 : step, air.snow / this.thrift, WIND, wind * 0.8);
    this.flare = still ? air.flare : this.flare + Math.min(3.2 * step, Math.max(-3.2 * step, air.flare - this.flare));

    // draw
    this.terrain.mesh.visible = !bare;
    // in weather this thick the mountains are the colour of the air. Left in, they would cut a shape out of the moon
    this.ridge.mesh.visible = air.fog < 0.034 && !stage.open;
    // the opening looks at it from so far away that a broad screen would see past its ends
    this.ridge.wide.value = id === "name" ? Math.max(1, Math.max(this.shape.most, camera.aspect) / 1.7) : 1;
    if (this.ridge.mesh.visible) this.ridge.render(this.renderer, dir);
    this.sky.update(camera, this.size.view * this.size.dpr);
    (this.sky.uniforms.uMoon.value as THREE.Vector4).x = THREE.MathUtils.degToRad(air.moonSize);
    this.sky.uniforms.uHalo.value = air.halo;
    this.sky.uniforms.uStars.value = air.stars;
    this.sky.uniforms.uClouds.value = air.clouds;
    this.dust.uniforms.uDust.value = air.dust;
    this.dust.uniforms.uHaloGain.value = air.ring;
    const scale = (this.size.h * this.size.dpr * lens[5]) / 2;
    this.dust.uniforms.uScale.value = scale;
    if (this.grains) this.grains.uniforms.uScale.value = scale;
    this.renderer.setRenderTarget(this.post.scene);
    this.renderer.clear();
    this.renderer.render(this.scene, camera);
    this.renderer.setRenderTarget(this.post.air);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear(true, false, false);
    this.renderer.render(this.air, camera);
    const p = this.post.final.uniforms;
    p.uExposure.value = air.exposure;
    p.uContrast.value = air.contrast;
    p.uTime.value = this.time;
    (p.uInk.value as THREE.Vector3).fromArray(air.ink);
    const flare = p.uFlare.value as THREE.Vector3;
    flare.z = this.flare;
    if (this.flare > 0) {
      const at = stage.flare?.(t, during) ?? lamp?.pos;
      if (at) this.point.set(at[0], at[1], at[2]).project(camera);
      if (at && this.point.z < 1) { flare.x = this.point.x * 0.5 + 0.5; flare.y = this.point.y * 0.5 + 0.5; }
      else { flare.x = 0.5; flare.y = 0.5; }
    }
    if (pose.focus && this.lens) this.post.focus.set(...pose.focus);
    else this.post.focus.z = 0;
    this.lay(step, still, keep);
    this.post.render(this.renderer, keep);
    this.renderer.info.reset();
  }

  /** Screen position (0..1 from the top left) of every label the current stages own. */
  labels(out: (id: string, x: number, y: number, on: number) => void) {
    const { a, ta, b, tb = 0, mix = 0 } = this.cue, { aspect } = this.camera, least = Math.min(aspect, this.shape.least);
    const frame: Frame = { time: this.time, dt: 0, aspect, least, portrait: aspect < 0.8, still: false, pass: 0 };
    const each = (id: StageId, t: number, presence: number) => {
      const labels = this.stages.get(id)?.stage.labels?.(t, frame);
      if (!labels) return;
      for (const name in labels) {
        const { at, on } = labels[name];
        this.point.set(at[0], at[1], at[2]).project(this.camera);
        out(`${id}:${name}`, this.point.x * 0.5 + 0.5, 0.5 - this.point.y * 0.5, this.point.z < 1 ? on * presence : 0);
      }
    };
    const travelling = this.trip ? 0 : 1;
    each(a, ta, (1 - smooth(0.02, 0.14, mix)) * travelling);
    if (b) each(b, tb, smooth(0.9, 1, mix) * travelling);
  }

  /** Wait until the last frame is really finished. The time it returns says what a frame costs; do not call it every frame. */
  finish() {
    const gl = this.renderer.getContext();
    this.renderer.setRenderTarget(null);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    return performance.now();
  }

  /** What it would sound like out there: wind speed, and a count that goes up with every footstep. */
  mood() {
    return this.felt;
  }

  /** Tonight's real moon: phase angle in radians and which side is lit. */
  setPhase(angle: number, side: number) {
    const m = this.sky.uniforms.uMoon.value as THREE.Vector4;
    m.y = angle;
    m.z = side;
  }

  /** Run the grains forward without drawing, so a still is not empty. */
  warm(steps: number) {
    for (let i = 0; i < steps; i++) this.grains?.step(this.renderer, 1 / 30);
    this.flakes.step(steps / 30, (this.flakes.uniforms.uSnow.value as number) || 0, WIND, 1.2);
  }

  dispose() {
    this.field.dispose();
    this.terrain.dispose();
    this.lantern.dispose();
    this.walker.dispose();
    this.flakes.dispose();
    this.grains?.dispose();
    for (const s of this.slots) s.target.dispose();
    for (const { pass, stage } of this.stages.values()) {
      pass?.dispose();
      for (const thing of [stage.object, stage.floats]) thing?.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
        for (const m of [mesh.material].flat()) m?.dispose();
      });
    }
    this.renderer.resetState();
    this.renderer.dispose();
  }
}

const gap = (a: THREE.Vector4, b: THREE.Vector4) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.z - b.z) + Math.abs(a.w - b.w);
