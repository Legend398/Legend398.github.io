import type { Keys } from "@/components/film/Pinned";
import type { Caption, Project } from "./portfolio";
import type { Stretch } from "./walks";

/**
 * What the film plays by itself at every stop of the home page. One swipe starts a scene, and then it runs at its own pace,
 * so nobody has to scroll their way through it and every line stays up for as long as it takes to read.
 */

/** Reading calmly, from noticing a line to its last word, in seconds. */
const reading = (text: string) => 0.8 + text.length / 17;

/** When the words of a project make way for its story, how long the picture drifts before that, and how many seconds the whole story would take without anything to read. */
export const PACE: Partial<Record<Project["stage"], { away: number; drift: number; pace: number }>> = {
  dvindex: { away: 0.113, drift: 9, pace: 26 },
  loop: { away: 0.105, drift: 4, pace: 15 },
  stocklane: { away: 0.17, drift: 7, pace: 15 },
  credit: { away: 0.17, drift: 7, pace: 15 },
};
/** The real thing comes up at this moment of every project, and stays. */
const REAL = 0.965;

/**
 * Where a story takes its time: between these two moments it needs this many seconds, whatever its pace is elsewhere.
 * In the sea that is a whale's leap, and all the water that comes down again after it (`LEAP` in the place itself).
 */
const SLOW: Partial<Record<Project["stage"], readonly [from: number, to: number, seconds: number]>> = { dvindex: [0.5233, 0.642, 7.4] };

/** From one moment of a story to another at a pace of so many seconds for all of it, with every moment on the way at which the pace changes. */
export function going(stage: Project["stage"], pace: number, [from, to]: Stretch): Keys {
  const [slow, over, seconds] = SLOW[stage] ?? [2, 2, 0], keys: [number, number][] = [[from, 0]];
  for (const t of [slow, over, to]) {
    const [at, second] = keys[keys.length - 1];
    if (t > at && t <= to) keys.push([t, second + (t - at) * (at >= slow && t <= over ? seconds / (over - slow) : pace)]);
  }
  return keys;
}

export const beside = ({ stage }: Project): Keys => {
  const { away, drift } = PACE[stage]!;
  return [[0, 0], [away - 0.004, drift]];
};

export function story({ stage, captions = [] }: Project): Keys {
  const { away, pace } = PACE[stage]!, keys: [number, number][] = [[away + 0.002, 0]];
  const on = (t: number, least = 0) => {
    const [at, second] = keys[keys.length - 1], way = going(stage, pace, [at, t]), longer = Math.max(1, least / way[way.length - 1][1]);
    keys.push(...way.slice(1).map(([moment, after]): [number, number] => [moment, second + after * longer]));
  };
  for (const line of captions as readonly Caption[]) {
    on(line.from);
    on(line.to, reading(line.text));
  }
  on(REAL);
  on(1);
  return keys;
}

export const ACTS = {
  title: [[0, 0]],
  work: [[0.05, 0], [0.5, 1.7], [0.8, 8]],
  // the storm, then the face in it. It is clearest at 0.5
  face: [[0, 0], [0.2, 3.3], [0.5, 6]],
  // a light, and the way to it
  window: [[0, 0], [0.7, 4.6]],
  // the places of the night from above, then the sun is up
  above: [[0, 0], [0.42, 6.5]],
  contact: [[0.425, 0], [0.79, 3.4], [1, 7]],
} satisfies Record<string, Keys>;
