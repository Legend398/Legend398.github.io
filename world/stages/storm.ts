import { Likeness } from "../likeness";
import { Trail } from "../trail";
import { lerp, path, smooth, type Air, type Frame, type Pose, type Stage, type StageContext, type V3 } from "../types";

/** Middle of the portrait and its width. The head alone is twice as tall as the one looking up at it. */
const WIDE = { at: [2.75, 4.2, -3.2] as V3, width: 8.9 };
const TALL = { at: [0.35, 3.1, -3.4] as V3, width: 8.4 };

/** Into the wind, up to where the snow starts to look back. */
const trail = new Trail([[-7.5, 10.5], [-5.4, 7.6], [-3.2, 5.0], [-1.5, 2.9], [-0.6, 1.9], [0.0, 0.7]]);
/** Where they are when it starts, and where they stop, in metres. On a phone a little further on, so that their boots stay above the button at the foot of the screen. */
const FROM = 4, STOP = { wide: 10.7, tall: 12.1 };

/**
 * The storm closes in, and then it has a face. All of that happens before there is a word to read: while the words are on the page
 * the photograph is whole, and it only blows away again once they have gone.
 */
export function createStormStage(): Stage {
  const likeness = new Likeness();
  let renderer: StageContext["renderer"];
  /** How far it has come since this place took over, below zero while it is still arriving; and how much of the face the wind has taken away again. */
  const since = (t: number, { pass }: Frame) => (pass < 0 ? pass : t * 2), away = ({ pass }: Frame) => smooth(0.16, 0.46, pass);
  const gather = (t: number, frame: Frame) => smooth(-0.16, 0.26, since(t, frame)) * (1 - away(frame)), shown = (t: number, frame: Frame) => smooth(0.14, 0.42, since(t, frame)) * (1 - smooth(0.14, 0.36, frame.pass)), calm = (t: number, frame: Frame) => smooth(-0.1, 0.42, since(t, frame)) * (1 - away(frame));

  const pose = (t: number, frame: Frame): Pose => {
    if (frame.portrait) {
      const low: Pose = { pos: [-0.6, 1.5, 13.5], look: [-0.3, 3.2, -3], fov: 48, shift: [0, 0] }, near: Pose = { pos: [0.1, 2.0, 11.2], look: [0.2, 4.4, -3], fov: 48, shift: [0, -0.09] };
      return path([[-0.3, low], [0.4, near], [2, near]], since(t, frame));
    }
    const low: Pose = { pos: [-3.4, 1.35, 12.5], look: [-0.4, 2.4, -3], fov: 40, shift: [0.18, 0] }, near: Pose = { pos: [-0.4, 1.6, 10], look: [1.35, 4.1, -3], fov: 40, shift: [0.26, -0.1] };
    return path([[-0.3, low], [0.4, near], [2, near]], since(t, frame));
  };
  /** The moon comes up right behind the head, and is as large as that makes it look. Its light still falls from the right. */
  const behind = (t: number, frame: Frame) => {
    const { pos } = pose(t, frame), { at, width } = frame.portrait ? TALL : WIDE, x = at[0] + 0.012 * width - pos[0], y = at[1] + 0.225 * width - pos[1], z = pos[2] - at[2], deg = 180 / Math.PI;
    return { discAz: Math.atan2(x, z) * deg - 38, discEl: Math.atan2(y, Math.hypot(x, z)) * deg - 24, moonSize: Math.atan2(width * 0.30, z) * deg };
  };
  const air = (t: number, frame: Frame): Partial<Air> => ({
    moonAz: 38, moonEl: 24, ...behind(t, frame), moonPower: lerp(0.32, 0.5, calm(t, frame)), zenith: [0.010, 0.0165, 0.032], horizon: [0.030, 0.046, 0.078], ambient: [0.026, 0.040, 0.074],
    glow: 0.12, halo: 0, ring: 0, stars: 0, fog: lerp(0.17, 0.05, calm(t, frame)), wind: lerp(11, 3.2, calm(t, frame)), snow: lerp(1, 0.32, calm(t, frame)), dust: 0.2, grains: 0.8, hand: 0, exposure: 1.12,
  });

  return {
    id: "storm",
    trail,
    object: likeness.object,
    async load(context) {
      renderer = context.renderer;
      await likeness.load(context);
    },
    walker(t, frame) {
      const s = since(t, frame);
      return { s: lerp(FROM, frame.portrait ? STOP.tall : STOP.wide, smooth(-0.5, 0.36, s)), lean: 0.85 * (1 - smooth(0.1, 0.42, s)) + 0.5 * away(frame), raise: smooth(0.18, 0.46, s), power: 1.15, reach: 4.2, glow: 0.07 };
    },
    pose,
    air,
    update(t, frame) {
      const place = frame.portrait ? TALL : WIDE, c = calm(t, frame);
      likeness.set(renderer, frame, place.at, place.width, gather(t, frame), shown(t, frame), pose(t, frame), air(t, frame), [lerp(10, 5, c), -0.7, lerp(4, 2, c)], lerp(7, 4, c));
      return false;
    },
  };
}
