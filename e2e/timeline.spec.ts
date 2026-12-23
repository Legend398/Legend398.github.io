import { expect, test } from "@playwright/test";
import { Timeline, type Act, type Key, type Shot } from "../components/film/timeline";

/*
 * The clock of the film by itself, without a page and without a picture: what somebody gets to see who leaves the film alone, and what somebody
 * who goes on by hand. Nobody may miss a scene, however much of a hurry they are in.
 */

const FRAME = 1 / 60, SCREEN = 800;
const place = (id: Shot["id"]): Shot => ({ id, el: {} as HTMLElement }), snow = place("name"), sea = place("dvindex"), train = place("loop"), room = place("room");
const SCRIPT: [Shot, Key[], up?: number][] = [
  [snow, [[0, 0]]],
  [snow, [[0.05, 0], [0.5, 1.7], [0.8, 8]], 1.7],
  [sea, [[0, 0], [0.1, 9]], 0],
  [sea, [[0.1, 0], [0.5, 20], [1, 30]], 29],
  [train, [[0, 0], [0.1, 4]], 0],
  [train, [[0.1, 0], [1, 15]], 14],
  [room, [[0, 0], [1, 5]]],
];

/** A page that is one screen tall for every stop. `seen` has every second of the film that was on screen. */
function film(start: number) {
  const timeline = new Timeline();
  let second = 0;
  timeline.acts = SCRIPT.map(([shot, keys, up], i): Act => {
    const from = second + (i ? (SCRIPT[i - 1][0] === shot ? 0.25 : 1.7) : 0), to = from + keys[keys.length - 1][1];
    second = to;
    return { shot, el: shot.el, top: i * SCREEN, over: 0, from, to, up: up === undefined ? to : from + up, keys, stays: up !== undefined, passing: false };
  });
  timeline.screen = SCREEN;
  timeline.seek(timeline.acts[start].from);
  let y = start * SCREEN;
  const seen: number[] = [];
  return {
    timeline, seen, acts: timeline.acts,
    /** What a link does: the page is at a stop all at once. */
    jump: (at: number) => timeline.play((y = at * SCREEN), FRAME, true),
    /** With the page going to a stop, which takes it a third of a second, until the film is at this second or so many seconds have passed. Returns how many it took. */
    play(at: number, { until = Infinity, seconds = 90 } = {}) {
      let passed = 0;
      while (passed < seconds && timeline.now < until) {
        y += (at * SCREEN - y) * (1 - Math.exp(-FRAME * 12));
        if (Math.abs(at * SCREEN - y) < 0.4) y = at * SCREEN;
        timeline.play(y, FRAME, false);
        seen.push(timeline.now);
        passed += FRAME;
      }
      return passed;
    },
  };
}

/** The longest piece of film between two pictures, from one second of it to another. */
const gap = (seen: number[], from: number, to: number) => {
  const part = [from, ...seen.filter((second) => second > from && second < to), to];
  return Math.max(...part.slice(1).map((second, i) => second - part[i]));
};

test("left alone, a scene plays to its end at its own pace and stays there", () => {
  const { timeline, acts, play } = film(3);
  expect(play(3, { until: acts[3].to })).toBeCloseTo(30, 0);
  play(3, { seconds: 20 });
  expect(timeline.now).toBe(acts[3].to);
});

test("a swipe in the middle of a scene plays the rest of it, twice as fast", () => {
  const { timeline, acts, seen, play } = film(3);
  play(3, { seconds: 2 });
  const rest = acts[3].up - timeline.now, took = play(4, { until: acts[3].up });
  expect(took).toBeGreaterThan(rest / 2.1);
  expect(took).toBeLessThan(rest / 1.8);
  expect(gap(seen, acts[3].from, acts[3].up), "nothing is cut out").toBeLessThan(FRAME * 2.2);
  // what came up last can still be looked at
  expect(play(4, { until: acts[3].to + 0.01 })).toBeGreaterThan(1);
  play(4);
  expect(timeline.now).toBe(acts[4].to);
});

test("another swipe makes it faster still, but never so fast that nobody could read it", () => {
  const time = (swipes: number) => {
    const { timeline, acts, seen, play } = film(3);
    play(4, { seconds: 1 });
    expect(timeline.busy(4), "the page is held until the scene has played").toBe(true);
    for (let i = 0; i < swipes; i++) timeline.spur();
    const took = play(4, { until: acts[3].up });
    expect(gap(seen, acts[3].from, acts[3].up)).toBeLessThan(FRAME * 3.2);
    return took;
  };
  const calm = time(0), once = time(1);
  expect(once).toBeLessThan(calm * 0.75);
  expect(time(9), "whoever keeps swiping still gets to see it").toBeCloseTo(once, 1);
});

test("a swipe on the way to a place does not take the page past it", () => {
  const { timeline, acts, jump, play } = film(3);
  play(4, { until: acts[3].to + 0.5 });
  expect(timeline.busy(4), "the film is still on its way").toBe(true);
  play(4, { until: acts[4].from });
  play(4, { seconds: 0.3 });
  expect(timeline.busy(4), "it has only just got there").toBe(true);
  play(4, { seconds: 0.5 });
  expect(timeline.busy(4), "it has been seen").toBe(false);
  // whoever a link has brought there is where they wanted to be
  jump(6);
  play(6, { seconds: 0.1 });
  expect(timeline.busy(6)).toBe(false);
});

test("words that make way for the story go once, and do not come back for a moment", () => {
  const { timeline, acts, play } = film(2), gone: boolean[] = [];
  play(2, { seconds: 2 });
  while (timeline.now < acts[3].from) {
    play(3, { seconds: FRAME / 2 });
    gone.push(timeline.gliding);
  }
  gone.pop();
  expect(gone).toContain(true);
  expect(gone.lastIndexOf(false)).toBeLessThan(gone.indexOf(true));
});

test("whoever goes to the very end in one go sees every scene go by", () => {
  const { timeline, acts, seen, play } = film(0), took = play(6, { until: acts[6].from });
  for (const act of acts.slice(0, 6)) expect(gap(seen, act.from, act.up), `${act.shot.id}, from second ${act.from}`).toBeLessThan(0.25);
  expect(took).toBeGreaterThan(5);
  expect(took).toBeLessThan(15);
  play(6);
  expect(timeline.now).toBe(acts[6].to);
});

test("pulling at a scene and letting go of it cuts nothing out", () => {
  const { acts, seen, play } = film(3);
  play(3, { seconds: 2 });
  play(3.35, { seconds: 0.6 });
  play(3, { seconds: 4 });
  play(3.35, { seconds: 0.6 });
  play(3, { until: acts[3].to });
  expect(gap(seen, acts[3].from, acts[3].to)).toBeLessThan(FRAME * 2.2);
});

test("the film waits for a place that is still on its way, and begins it at its beginning", () => {
  const { timeline, acts, seen, play } = film(3);
  timeline.there = (id) => id !== "loop";
  play(5, { seconds: 20 });
  expect(timeline.now, "it has not left").toBeLessThanOrEqual(acts[3].to);
  timeline.there = () => true;
  play(5, { until: acts[5].up });
  expect(gap(seen, acts[4].from, acts[4].up + 0.01)).toBeLessThan(0.25);
  expect(gap(seen, acts[5].from, acts[5].up)).toBeLessThan(0.25);
});

test("a link leads straight to its place, and one stop back does not play the scene again", () => {
  const { timeline, acts, jump, play } = film(0);
  expect(jump(4), "the picture changes at once").toBe(true);
  expect(timeline.now).toBe(acts[4].from);
  play(4, { seconds: 2 });
  play(3, { seconds: 2 });
  expect(timeline.now, "the end of the scene before").toBe(acts[3].to);
});
