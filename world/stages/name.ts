import { Trail } from "../trail";
import type { Frame, Pose, Stage, StageContext } from "../types";
import { clamp01, lerp, path, smooth } from "../types";

/** The dot of the i is not carved. Someone is standing there with a lantern. */
const I = { u: 0.2052, v: 0.3601 };
/** Texture box on the ground: centre x, z, width, depth. Stretched away from the viewer the way road lettering is. */
type Box = readonly [number, number, number, number];
const WIDE: Box = [0, -2.5, 43, 43];

type Shape = Pick<Frame, "portrait" | "aspect">;
/** 0 on an upright screen as long as the phone itself, 1 on what a browser's toolbars leave of it. */
const squat = (aspect: number) => clamp01((aspect - 0.462) / 0.13);
/** Where the name lies. On a squat screen it is seen from lower down, further up the picture, and is drawn out longer to make up for that. */
export const boxFor = ({ portrait, aspect }: Shape): Box => (portrait ? [0, -2, 24, 31 + 9 * squat(aspect)] : WIDE);

/** Where the dot of the i belongs. */
export const DOT = (box: Box) => [box[0] + (I.u - 0.5) * box[2], box[1] + (I.v - 0.5) * box[3]] as const;

/** The first picture of the film, and the last. The camera stands as far back as the name needs to fit the screen. */
export const first = ({ portrait, aspect }: Shape): Pose => {
  const [back, above, down, fov] = portrait ? [48.5 * (0.462 / aspect) ** 0.85, lerp(23.1, 17.3, squat(aspect)), lerp(16.9, 15.4, squat(aspect)), 57] : [40.9 * Math.max(1, (1.5 / aspect) ** 0.9), 25.3, 12.95, 46];
  const a = (above * Math.PI) / 180, b = (down * Math.PI) / 180, y = back * Math.sin(a), z = back * Math.cos(a);
  return { pos: [0, y, z], look: [0, y - 48 * Math.sin(b), z - 48 * Math.cos(b)], fov };
};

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
  const fit = (frame: Shape) => {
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
      const { portrait } = frame, at = fit(frame).at(walked(t)), [dx, dz] = DOT(box), high = first(frame);
      // down over the letters, until the light turns out to be a person
      const over: Pose = { pos: [dx + (portrait ? 0.6 : 3.4), 6.4, dz + 14.5], look: [dx + (portrait ? 0 : 1.6), 1.9, dz - 3], fov: 42 };
      const behind: Pose = {
        pos: [at.x - at.fx * 6.4 + (portrait ? 0.2 : 0.9), 2.35, at.z - at.fz * 6.4 + 0.3], look: [at.x + at.fx * 4 + (portrait ? 0 : 0.4), 1.5, at.z + at.fz * 4], fov: 40,
        shift: portrait ? [0, -0.2] : [0.40, -0.10], focus: [6.6, 4.5, 0.3],
      };
      return path([[0.03, high], [0.36, over], [0.66, behind], [1, behind]], t);
    },
    air: (t, { portrait, aspect }) => {
      // the disc sits right on the ridge, wherever the camera is
      const down = smooth(0.25, 0.65, t), high = 7 * (aspect - 0.462) - 2.1;
      return { discAz: lerp(portrait ? 1.5 : -7.5, 0, down), discEl: lerp(portrait ? high : -2.9, 0, down), hand: lerp(1, 0.5, down), moonAz: lerp(portrait ? 7 : 17, 9, down), moonEl: lerp(7, 11, down), halo: 0.012, ring: 0.8, moonPower: 0.9, snow: lerp(0.05, 0.22, down), exposure: lerp(1, 0.84, down) };
    },
  };
  return stage;
}
