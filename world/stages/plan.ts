import { ground } from "../land";
import type { Pose, V3 } from "../types";

/** The log room, for whoever has to find their way in or out of it. Its window wall stands here and looks at the mountains; the room lies behind it. */
export const SILL = -1;
/** The floor clears the highest snow under it. */
export const FLOOR = (() => {
  let top = -9;
  for (let x = -3; x <= 4; x += 0.5) for (let z = SILL - 0.5; z <= SILL + 5; z += 0.5) top = Math.max(top, ground(x, z));
  return top + 0.12;
})();
/** The plan of the room is drawn in its own axes: x to the right as you come in through the window, y into the room, z up. */
export const at = (x: number, y: number, z: number): V3 => [-x, z + FLOOR, y + SILL];
/** Height of the middle of the window. */
export const EYE = 1.44;

/**
 * The storehouse and the bridge stand on one line: down the lane towards the mountains, out of the far gate, straight onto the planks.
 * The gate stands at z = 0 and the lane comes to it from +z. Its opening is this wide and this high, and its middle is at x = 0.
 */
export const GATE = { wide: 5, high: 5.6 } as const;
/** In the gate the camera looks up at the peaks and sees nothing of either place, so nobody notices when one becomes the other. */
export const THRESHOLD: Pose = (() => { const pos: V3 = [0, 3, -0.6], up = (24.5 * Math.PI) / 180; return { pos, look: [pos[0], pos[1] + Math.sin(up) * 30, pos[2] - Math.cos(up) * 30], fov: 44, shift: [0, 0] }; })();
