import { Trail } from "../trail";
import type { Frame, Pose, Stage, StageContext } from "../types";
import { clamp01, lerp, path, smooth } from "../types";

/** The dot of the i is not carved. Someone is standing there with a lantern. */
const I = { u: 0.2052, v: 0.3601 };
/** Texture box on the ground: centre x, z, width, depth. Stretched away from the viewer the way road lettering is. */
export type Box = readonly [number, number, number, number];
const WIDE: Box = [0, -2.5, 43, 56];

export type Shape = Pick<Frame, "portrait" | "aspect">;
/** The opening is the same for all screens of a shape, so all of this goes by the narrowest one. */
type Set = Pick<Frame, "portrait" | "least">;
/** 0 on an upright screen as long as the phone itself, 1 on what a browser's toolbars leave of it, more on a short one. */
const squat = (least: number) => clamp01((least - 0.462) / 0.182) * 1.4 * (1 - smooth(0.66, 0.72, least));
/** 1 on a tablet held upright. There the words stand in the sky, and the picture has the width of a small one. */
const slab = (least: number) => smooth(0.66, 0.72, least);
/** Where the name lies. It is seen from low down, so that there is room for the mountains and the moon, and is drawn out long to make up for that. */
const boxFor = ({ portrait, least }: Set): Box => (portrait ? [0, -2 - 2.6 * squat(least), 24, 46 + 12 * squat(least)] : WIDE);

/** Where the dot of the i belongs. */
export const DOT = (box: Box) => [box[0] + (I.u - 0.5) * box[2], box[1] + (I.v - 0.5) * box[3]] as const;

/** Where the picture is clear again below the list of work on a phone, in pixels from the top. */
const LISTED = 592;

/** The name from the front: how far away, how high above the snow and how far down the camera looks, in degrees. */
export const facing = (away: number, above: number, down: number, fov: number): Pose => {
  const a = (above * Math.PI) / 180, b = (down * Math.PI) / 180, y = away * Math.sin(a), z = away * Math.cos(a);
  return { pos: [0, y, z], look: [0, y - 48 * Math.sin(b), z - 48 * Math.cos(b)], fov };
};

/** The first picture: the moon over the mountains, and the name in front of them. The camera stands as far back as the name needs to fit the screen, and as low as it takes to keep it clear of the words. */
const first = ({ portrait, least }: Set) => (portrait ? facing(48.5 * (0.462 / least) ** 0.85 * lerp(1, 1.17, slab(least)), 15.6 - 3.7 * squat(least), lerp(9.4, 5, slab(least)), 57) : facing(40.9 * Math.max(1, (1.5 / least) ** 0.9), 17.5, 6.4, 46));
/** Which way the moon is, in degrees to the right: above the mountains, and clear of the words wherever they stand. */
const moonAt = ({ portrait, least }: Set) => (portrait ? lerp(6, 13, slab(least)) : Math.min(19, (Math.atan(0.215 * least) * 180) / Math.PI));

/** The name, raised out of the snow. */
export const NAME = /* glsl */ `
uniform sampler2D uName; uniform vec4 uRect; uniform float uRaise;
float name(vec2 p) {
  vec2 q = (p - uRect.xy) / uRect.zw + .5;
  if (q.x < 0. || q.y < 0. || q.x > 1. || q.y > 1.) return 0.;
  float d = (texture(uName, q).r * 2. - 1.) * .028 * uRect.z + (noise(p * 1.1) - .5) * .10;
  return (smoothstep(-.30, .62, d) + .10 * smoothstep(.45, 1.1, d)) * uRaise;
}`;

/** Off towards the mountains, bending with the moon. */
const walkFrom = ([x, z]: readonly [number, number]) => new Trail([[x, z], [x + 0.25, z - 2.2], [x + 1.3, z - 5.2], [x + 3.4, z - 8.6], [x + 6.2, z - 12]]);

export function createNameStage(): Stage {
  const uniforms = { uName: { value: null as unknown }, uRect: { value: WIDE }, uRaise: { value: 0.95 } };
  let box = WIDE, trail = walkFrom(DOT(WIDE)), drawn: Box | null = null;
  /** The walker sets out from wherever the dot is on this screen. */
  const fit = (frame: Set) => {
    const now = boxFor(frame);
    if (now[3] !== box[3]) {
      box = now;
      trail = stage.trail = walkFrom(DOT(now));
    }
    return trail;
  };
  /** Steps taken by progress t: they wait, then go. */
  const walked = (t: number) => smooth(0.5, 1, t) * 5.2;

  const stage: Stage & { trail: Trail } = {
    id: "name",
    trail,
    relief: {
      uniforms,
      glsl: `${NAME}\nvec4 relief(vec2 p) { return vec4(name(p), 0., 0., 0.); }`,
    },
    async load(context: StageContext) {
      uniforms.uName.value = await context.packed("name.webp");
    },
    update(_t, frame) {
      fit(frame);
      if (drawn === box) return false;
      uniforms.uRect.value = drawn = box;
      return "shape";
    },
    walker(t, frame) {
      fit(frame);
      const { portrait } = frame, near = smooth(0.08, 0.42, t);
      return { s: walked(t), from: 0, raise: 0.55 * smooth(0.28, 0.44, t) * (1 - smooth(0.5, 0.64, t)), glow: lerp(portrait ? 0.42 : 0.72, 0.07, near), power: lerp(1.25, 1, near), reach: lerp(5, 3.4, near) };
    },
    pose(t, frame) {
      const { portrait, view } = frame, at = fit(frame).at(walked(t)), [dx, dz] = DOT(box), high = first(frame);
      // down over the letters, until the light turns out to be a person. On an upright screen they are low in the picture by the time there are words above them
      const over: Pose = { pos: [dx + (portrait ? 0.6 : 3.4), 6.4, dz + 14.5], look: [dx + (portrait ? 0 : 1.6), 1.9, dz - 3], fov: 42, shift: portrait ? [0.14, -0.42] : [0, 0] };
      // on an upright screen the list of work takes most of the height. All of the walker stands below it, on the right, where there is nothing in front of them. On the lowest ones at least their lamp is still in the picture
      const away = portrait ? 12.6 : 6.4, low = Math.max(48 / view - 0.811, Math.min(-0.4, 1.054 - (2 * LISTED) / view));
      const behind: Pose = {
        pos: [at.x - at.fx * away + (portrait ? 0.2 : 0.9), portrait ? 3.4 : 2.35, at.z - at.fz * away + 0.3], look: [at.x + at.fx * 4 + (portrait ? 0 : 0.4), 1.5, at.z + at.fz * 4], fov: 40,
        shift: portrait ? [0.3, low] : [0.40, -0.10], focus: [away + 0.2, portrait ? 7 : 4.5, 0.3],
      };
      return path([[0.03, high], [0.36, over], [0.66, behind], [1, behind]], t);
    },
    air: (t, { portrait, least }) => {
      // the first thing anybody sees: a large full moon, clear of the menu, close over the ridge
      const down = smooth(0.25, 0.65, t), aside = portrait ? -1 : 2;
      return { discAz: lerp(aside, 0, down), discEl: lerp(portrait ? 2 - 0.8 * Math.min(1, squat(least)) : -0.2, 0, down), moonSize: lerp(3.1, 2.1, down), hand: lerp(1, 0.5, down), moonAz: lerp(moonAt({ portrait, least }) - aside, 9, down), moonEl: lerp(7, 11, down), halo: 0.012, ring: 0.8, moonPower: 0.9, snow: lerp(0.05, 0.22, down), exposure: lerp(1, 0.84, down) };
    },
  };
  return stage;
}
