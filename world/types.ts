import type * as THREE from "three";
import type { Uniforms } from "./passes";
import type { Quality } from "./quality";
import type { Trail } from "./trail";

export type V3 = readonly [number, number, number];

/** Where the camera is. Portrait screens usually need their own framing, so stages get the aspect ratio. */
export type Pose = {
  pos: V3;
  look: V3;
  fov: number;
  /** Slides the picture without moving the camera, like a shift lens. [0.3, 0] puts what we look at 30% of a half-screen right of centre. */
  shift?: readonly [number, number];
  /** Depth of field: distance in focus, half the range kept sharp, strength 0 to 1. Leave out for a deep, sharp shot. */
  focus?: readonly [number, number, number];
};

/** What the walker is doing. `s` is the distance walked along the stage's trail. */
export type Steps = {
  s: number;
  /** Prints are drawn from here to s. Default: they came from far away. */
  from?: number;
  /** Lantern arm, 0 at rest to 1 held high. */
  raise?: number;
  /** Leaning into the wind, 0 to 1. */
  lean?: number;
  size?: number;
  /** Extra height, when they stand on something. */
  y?: number;
  /** Both boots side by side, on a deck that does the moving. */
  stand?: boolean;
  /** Turned away from where the trail leads, in radians, towards their right. */
  turn?: number;
  /** 0 gone, 1 there. */
  on?: number;
  /** Lantern strength and the radius of its visible glow. */
  power?: number;
  glow?: number;
  reach?: number;
};

/**
 * How the film gets from the last place to this one. In every case the wind carries the last picture of the old place away.
 * gust: that is all. lantern: the camera has closed in on the walker by then, so they stay where they are while everything around them changes.
 * flare: a light comes straight at the lens out of the new place.
 */
export type Entrance = "gust" | "lantern" | "flare";

/** Everything about light and weather. Stages only state what differs from NIGHT. */
export type Air = {
  /** Degrees. 0 is straight ahead over the ridge, positive is to the right. */
  moonAz: number;
  moonEl: number;
  moonPower: number;
  moonTint: V3;
  /** Angular radius of the disc in the sky, degrees. */
  moonSize: number;
  /** Where the disc is drawn, in degrees from where its light comes from. A few degrees fool nobody and keep it clear of the words. */
  discAz: number;
  discEl: number;
  zenith: V3;
  horizon: V3;
  ambient: V3;
  glow: number;
  fog: number;
  exposure: number;
  contrast: number;
  stars: number;
  /** Faint continuous ring in the sky, and the strength of the ring made of crystals. */
  halo: number;
  ring: number;
  dust: number;
  wind: number;
  grains: number;
  /** How far the visitor's hand swings the moon, 0 to 1. */
  hand: number;
  /** Falling snow, 0 to 1. */
  snow: number;
  /** How much of the sky is under drifting cloud, 0 to 1. */
  clouds: number;
  /** A light in the lens, 0 to 1. */
  flare: number;
  /** The colour the deepest shadows are printed in. Blue on the snow, and every other world has its own. */
  ink: V3;
};

/** The one warm light: where it is, how far it reaches, how strong it is, and the size of its visible core (0 hides it). */
export type Lamp = { pos: V3; reach: number; power: number; size?: number };

/** A word that belongs to a place in the world. The text itself is HTML; this only says where it goes. */
export type Label = { at: V3; on: number };

export type Frame = {
  time: number;
  dt: number;
  aspect: number;
  /** The narrowest screen on which the opening looks the way it does on this one, width by height. */
  least: number;
  /** How many pixels of the page can be seen from top to bottom, with all of a phone's toolbars in the way. */
  view: number;
  portrait: boolean;
  still: boolean;
  /** Where the visitor points, as a ray into the world, and how lively they are, 0 to 1. */
  hand?: { readonly ray: THREE.Ray; readonly live: number };
  /** Coming or going: -1 to 0 while this place arrives (from -0.5 on it is in the picture), 0 while it is on, 0 to 1 while the next one takes over (in the picture up to 0.5). */
  pass: number;
};

export type StageId = "name" | "dvindex" | "loop" | "stocklane" | "credit" | "storm" | "window" | "room" | "dawn" | "lost";

/** What changed: nothing, only light held in the snow (cheap), or the shape itself (shadows are redrawn). */
export type Change = false | "glow" | "shape";

export type StageContext = {
  renderer: THREE.WebGLRenderer;
  quality: Quality;
  shared: Uniforms;
  /** Draw something once into a float texture, e.g. distances to a path, so the relief only has to look it up. */
  bake: (glsl: string, size: number, uniforms?: Uniforms) => THREE.Texture;
  /** Load a PNG whose red and green channels hold one 16-bit value; blue is passed through. */
  packed: (url: string) => Promise<THREE.Texture>;
  texture: (url: string) => Promise<THREE.Texture>;
  field: () => { height: THREE.Texture; light: THREE.Texture };
};

export interface Stage {
  readonly id: StageId;
  /** GLSL defining `vec4 relief(vec2 p)`: height, ice, light held inside, height of anything standing here (for shadows only). `p` is world xz. */
  readonly relief?: { glsl: string; uniforms: Uniforms };
  /** Height of the tallest thing in the relief, if it is over 3.4. */
  readonly tall?: number;
  /** What the relief adds to the ground at x, z, wherever the walker goes. Their boots stand on it. */
  rise?(x: number, z: number): number;
  readonly object?: THREE.Object3D;
  /** Steam, mist, beams of light: drawn after the world and given way to whatever is nearer. Colour already multiplied by coverage, coverage in alpha. */
  readonly floats?: THREE.Object3D;
  /** Not on the snow: no ground, no blown grains, no prints. The place brings its own floor, and heights are counted from 0 instead of from the snow. */
  readonly bare?: boolean;
  /** No mountains on the horizon. */
  readonly open?: boolean;
  /** Colour of the shade behind words, where the sky has no say in it: lamplight on wood stays brown. */
  readonly shade?: V3;
  /** Where the light in the lens comes from, while the picture is drowning in it. Default: the lamp. */
  flare?(t: number, frame: Frame): V3;
  /** Where the walker goes in this place. */
  readonly trail?: Trail;
  walker?(t: number, frame: Frame): Steps | null;
  readonly entrance?: Entrance;
  /**
   * An opening the camera flies through when it comes from the place next door, in one unbroken move. `out` leaves that place, starting from the pose it had there;
   * `into` arrives here and ends at the pose this place begins with. `x` runs from 0 to 1 in each half. In the opening itself both see the same picture, so nobody sees the change.
   */
  readonly door?: { from: StageId; out(x: number, last: Pose, frame: Frame): Pose; into(x: number, first: Pose, frame: Frame): Pose };
  /** Fetch textures and build objects. Called once, shortly before the stage is first needed. */
  load?(context: StageContext): Promise<void>;
  pose(t: number, frame: Frame): Pose;
  /** Camera for this place's own page. `k` counts what is being read: 0 the title, 1 the problem, 2 the solution, then every step, what was built, results. 1.5 is on the way from one to the next. */
  view?(k: number, t: number, frame: Frame): Pose;
  air?(t: number, frame: Frame): Partial<Air>;
  /** Sunrise: how high the edge of the sunlight still is. Ground above it is in the sun, ground below it is not. Leave out for light that is already everywhere. */
  edge?(t: number, frame: Frame): number;
  /** Only for stages without a walker, or where the light leaves their hand. Otherwise the lantern is the lamp. */
  lamp?(t: number, frame: Frame): Lamp | null;
  /** Set uniforms for progress t and say what changed. */
  update?(t: number, frame: Frame): Change;
  /** Thin things that stand in the snow and cast a shadow: x, z, radius, height above ground. Up to 10. */
  posts?(t: number, frame: Frame): readonly (readonly [number, number, number, number])[];
  /** Where the HTML labels of this stage stand, by name. */
  labels?(t: number, frame: Frame): Record<string, Label>;
  /** Extra behaviour for the drifting grains while this stage is on. */
  grains?(t: number, frame: Frame): Partial<{ source: readonly [number, number, number, number]; flow: readonly [number, number, number, number]; wind: number }>;
}

export const NIGHT: Air = {
  moonAz: -11, moonEl: 10.4, moonPower: 1.0, moonTint: [0.8, 0.885, 1], moonSize: 2.1, discAz: 0, discEl: 0,
  zenith: [0.0066, 0.0158, 0.0436], horizon: [0.032, 0.0585, 0.109], ambient: [0.029, 0.0495, 0.099],
  glow: 1, fog: 0.0052, exposure: 1, contrast: 0.42, stars: 1, halo: 0.035, ring: 1.2, dust: 1, wind: 1.5, grains: 0.55, hand: 0.6, snow: 0.12, clouds: 0, flare: 0, ink: [0.955, 0.99, 1.055],
};

export const DAWN: Air = {
  ...NIGHT,
  moonAz: 118, moonEl: 13, moonPower: 2.1, moonTint: [1, 0.66, 0.44],
  zenith: [0.16, 0.26, 0.46], horizon: [0.86, 0.6, 0.52], ambient: [0.3, 0.37, 0.56],
  glow: 0.25, exposure: 0.8, contrast: 0.28, stars: 0, halo: 0, ring: 0, dust: 0.25, wind: 0.8, grains: 0.35, hand: 0.15, snow: 0,
};

/** The blue hour. The night ends with it indoors and the morning begins with it outside. */
export const BLUE: Air = {
  ...DAWN, zenith: [0.04, 0.085, 0.24], horizon: [0.2, 0.21, 0.36], ambient: [0.062, 0.105, 0.24], moonEl: 11, moonTint: [1, 0.56, 0.3], moonPower: 1.7, exposure: 0.82, contrast: 0.42, stars: 1, clouds: 0.4,
};

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const mix3 = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const mixPose = (a: Pose, b: Pose, t: number): Pose => ({
  pos: mix3(a.pos, b.pos, t), look: mix3(a.look, b.look, t), fov: lerp(a.fov, b.fov, t),
  shift: [lerp(a.shift?.[0] ?? 0, b.shift?.[0] ?? 0, t), lerp(a.shift?.[1] ?? 0, b.shift?.[1] ?? 0, t)],
  focus: a.focus || b.focus ? [lerp((a.focus ?? b.focus)![0], (b.focus ?? a.focus)![0], t), lerp((a.focus ?? b.focus)![1], (b.focus ?? a.focus)![1], t), lerp(a.focus?.[2] ?? 0, b.focus?.[2] ?? 0, t)] : undefined,
});

/** On a screen narrower than the one a pose was made for, the lens opens until everything from side to side is in the picture again. */
export const widen = (p: Pose, aspect: number, made: number): Pose => (aspect >= made ? p : { ...p, fov: (Math.atan((Math.tan((p.fov * Math.PI) / 360) * made) / aspect) * 360) / Math.PI });

export function mixAir(a: Air, b: Air, t: number): Air {
  const out = {} as Record<keyof Air, number | V3>;
  for (const key of Object.keys(a) as (keyof Air)[]) {
    const x = a[key], y = b[key];
    out[key] = typeof x === "number" ? lerp(x, y as number, t) : mix3(x, y as V3, t);
  }
  return out as Air;
}

/** From one pose to another by moving and turning the camera, each at its own pace. For long turns, where a straight line between two points to look at would whip past. */
export function swing(a: Pose, b: Pose, move: number, turn: number): Pose {
  const facing = ({ pos, look }: Pose) => { const x = look[0] - pos[0], y = look[1] - pos[1], z = pos[2] - look[2], flat = Math.hypot(x, z); return [Math.atan2(x, z), Math.atan2(y, flat), Math.hypot(flat, y)] as const; };
  const [az0, el0, far0] = facing(a), [az1, el1, far1] = facing(b), az = lerp(az0, az1, turn), el = lerp(el0, el1, turn), far = lerp(far0, far1, turn), pos = mix3(a.pos, b.pos, move);
  return { ...mixPose(a, b, turn), pos, look: [pos[0] + Math.sin(az) * Math.cos(el) * far, pos[1] + Math.sin(el) * far, pos[2] - Math.cos(az) * Math.cos(el) * far] };
}

/** Follow a list of poses with eased segments. Stops are [progress, pose]. */
export function path(stops: readonly (readonly [number, Pose])[], t: number): Pose {
  if (t <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) return mixPose(stops[i - 1][1], stops[i][1], smooth(stops[i - 1][0], stops[i][0], t));
  }
  return stops[stops.length - 1][1];
}
