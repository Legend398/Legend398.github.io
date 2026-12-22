import type { Cue } from "@/world/world";
import type { StageId } from "@/world/types";

/** One place in the film. */
export type Shot = { id: StageId; el: HTMLElement };

/** A moment of a place, and the second it is reached, counted from the beginning of the act. */
export type Key = readonly [moment: number, second: number];

/**
 * One act: a stop of the page, and what the film plays there by itself. It begins when the page gets there, runs to its end at its own pace, and rests.
 * So one swipe is enough for a whole scene, and a line of text stays up as long as it takes to read, however fast somebody scrolls.
 */
export type Act = {
  shot: Shot;
  el: HTMLElement;
  /** Where the page stops for it, and how much taller its words are than the screen: that much can be scrolled before the way to the next stop begins. In pixels. */
  top: number;
  over: number;
  /** Its first and its last second in the film. */
  from: number;
  to: number;
  keys: readonly Key[];
  /** Which camera it is seen with, on a place's own page. */
  view?: number;
  /** The page does not stop here. The film goes through it on its way to the next one. */
  passing: boolean;
};

/** What there is to see at one second of the film: during an act, or `way` (0 to 1) from its end to the beginning of the next one. */
export type Moment = Cue & { act: number; way: number; shot: Shot; next?: Shot };

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const ease = (x: number) => x * x * (3 - 2 * x);

/** How many seconds it takes from one act to the next: to another place, to another camera in the same place, or simply on. */
const CHANGE = 1.7, TURN = 1.35, ON = 0.25;
/** How far the page has to be on its way to the next stop until the film follows: into another place, or on in the same one. */
const LEAVE = 0.5, STIR = 0.12;
/** Paused, the page moves the film: this much of the way from one stop to the next goes through the act, then its end stays up for a while, and the rest is the change. */
const PLAYED = 0.62, RESTED = 0.84;
/** A page that is scrolled a little and left there leaves nothing hanging between two places: after this many seconds the film goes back. */
const PATIENCE = 1.2;
/** Going back over more film than this many seconds is not played backwards. */
const BACK = 3;

/** The moment at a second of an act. The story speeds up and slows down between its keys without a jolt, starts gently and comes to rest gently. */
const moment = (keys: readonly Key[], second: number) => {
  const last = keys.length - 1;
  if (!last || second >= keys[last][1]) return keys[last][0];
  let i = 1;
  while (second > keys[i][1]) i++;
  const pace = (j: number) => (j < 1 || j > last ? 0 : (keys[j][0] - keys[j - 1][0]) / Math.max(1e-6, keys[j][1] - keys[j - 1][1]));
  // how fast it is going at a key: between the paces on either side, nearer to the slower one, so it never overshoots
  const at = (j: number) => { const a = pace(j), b = pace(j + 1); return a > 0 && b > 0 ? (2 * a * b) / (a + b) : 0; };
  const [t0, s0] = keys[i - 1], [t1, s1] = keys[i], long = Math.max(1e-6, s1 - s0), x = clamp01((second - s0) / long);
  return t0 + (t1 - t0) * ease(x) + long * x * (1 - x) * (at(i - 1) * (1 - x) - at(i) * x);
};

/** The page as a film: which act every stop belongs to, which second is on screen, and how it gets from there to where the page is. */
export class Timeline {
  acts: Act[] = [];
  /** Height of a screen with the phone's toolbars showing, which is also the height of everything pinned. */
  screen = 1;
  /** The second that is on screen. */
  now = 0;
  /** The next act in the same place, once the page is there and the film still has to get there. Its words do not wait for the picture. */
  ahead = -1;
  /** An act that was left before its end: which one, at what moment, and the second to go on from if somebody comes back. */
  private cut: { act: number; t: number; second: number } | null = null;
  /** How far the page pulls at the picture without having left yet, 0 to 1. */
  private pull = 0;
  /** How long the page has been where it is, and how long it has been far ahead of the film. */
  private idle = 0;
  private late = 0;
  private lastY = 0;
  /** Seconds of film that a turn of the wheel still wants to skip. */
  private push = 0;
  /** Where the page was when somebody paused the film, and at which second. */
  private held: { y: number; second: number } | null = null;

  measure(probe: HTMLElement) {
    this.screen = Math.max(1, probe.offsetHeight);
    const y = window.scrollY, shots = new Map<HTMLElement, Shot>(), before = this.acts[this.index(this.now)];
    let second = 0, last: Act | undefined, view = -1;
    const acts = [...document.querySelectorAll<HTMLElement>("[data-play]")].map((el): Act => {
      const place = el.closest<HTMLElement>("[data-stage]")!, shot = shots.get(place) ?? { id: place.dataset.stage as StageId, el: place };
      const keys = el.dataset.play!.split(" ").map((key): Key => { const [t, at = 0] = key.split("@").map(Number); return [t, at]; });
      view = shots.has(place) ? view : -1;
      shots.set(place, shot);
      const seen = el.dataset.view === "" ? (view += 1) : el.dataset.view ? (view = Number(el.dataset.view)) : undefined;
      const wait = last ? (el.dataset.after ? Number(el.dataset.after) : last.shot !== shot ? CHANGE : seen !== undefined ? TURN : ON) : 0, from = second + wait, to = from + keys[keys.length - 1][1];
      second = to;
      return (last = { shot, el, top: el.getBoundingClientRect().top + y, over: parseFloat(el.style.getPropertyValue("--over")) || 0, from, to, keys, view: seen, passing: el.dataset.passing !== undefined });
    });
    // the same page again, only laid out differently: the film stays where it is
    if (before && acts[this.acts.indexOf(before)]?.el !== before.el) { this.now = 0; this.cut = null; }
    this.acts = acts;
  }

  private index(second: number) {
    let i = 0;
    while (i + 1 < this.acts.length && this.acts[i + 1].from <= second) i++;
    return i;
  }

  /** The stop at or before an act, and the one after it. */
  private stop(i: number) {
    while (i > 0 && this.acts[i].passing) i--;
    return i;
  }
  following(i: number) {
    for (let j = i + 1; j < this.acts.length; j++) if (!this.acts[j].passing) return j;
    return -1;
  }

  /** The stop before this one, or the first. */
  last(i: number) {
    return this.stop(Math.max(0, i - 1));
  }

  /** Which stop the page is at or past, and how far it is on the way to the next one, 0 to 1. */
  reach(y: number) {
    const { acts } = this;
    let i = 0;
    for (let j = 1; j < acts.length; j++) if (!acts[j].passing && acts[j].top <= y + 1) i = j;
    const act = acts[i], next = this.following(i), rest = act.top + act.over;
    return { at: i, next, way: next < 0 ? 0 : clamp01((y - rest) / Math.max(1, acts[next].top - rest)) };
  }

  /** What the film shows at a second. */
  at(second: number): Moment | null {
    const { acts, cut } = this;
    if (!acts.length) return null;
    const i = this.index(second), act = acts[i], next = acts[i + 1], { shot, keys, view } = act;
    if (second <= act.to || !next) return { act: i, way: 0, shot, a: shot.id, ta: moment(keys, second - act.from), va: view };
    const way = clamp01((second - act.to) / Math.max(1e-6, next.from - act.to)), end = cut?.act === i ? cut.t : keys[keys.length - 1][0];
    if (next.shot === shot) return { act: i, way, shot, a: shot.id, ta: lerp(end, next.keys[0][0], ease(way)), va: view === undefined || next.view === undefined ? view : lerp(view, next.view, ease(way)) };
    return { act: i, way, shot, next: next.shot, a: shot.id, ta: end, va: view, b: next.shot.id, tb: next.keys[0][0], mix: way };
  }

  /** Go straight to a second. */
  seek(second: number) {
    this.now = second;
    this.ahead = -1;
    this.cut = null;
    this.pull = this.push = this.late = 0;
  }

  /** Where the film should be for somebody who arrives at this part of the page from elsewhere: at the end of it, if they have been here before. */
  arrive(y: number, been: boolean) {
    const { at, next, way } = this.reach(y), act = this.acts[next >= 0 && way > LEAVE ? next : at];
    if (act) this.seek(been ? act.to : act.from);
  }

  /** The film stops as it is. The page goes to where it would be at that second, so that scrolling goes on from there. */
  hold(y: number) {
    const act = this.stop(this.index(this.now)), spot = !this.acts.length || this.acts[act].over ? y : this.place(act, this.now);
    this.held = { y: spot, second: this.now };
    return spot;
  }

  /** The film plays again from where it is. The page goes back to the stop that belongs to it. */
  resume(y: number) {
    const { at, next, way } = this.reach(y), act = this.acts[next >= 0 && way > 0 && this.now > this.acts[at].to && way > LEAVE ? next : at];
    this.held = null;
    return !act || (y >= act.top && y <= act.top + act.over) ? y : act.top;
  }

  /** Without a clock the page alone moves the film. */
  still(y: number) {
    const { at, next, way } = this.reach(y), { acts, held } = this;
    if (!acts.length || (held && Math.abs(y - held.y) < 2)) return;
    this.held = null;
    const { from, to } = acts[at], played = lerp(from, to, Math.min(1, way / PLAYED));
    this.seek(next < 0 ? to : way < RESTED ? played : lerp(to, acts[next].from, (way - RESTED) / (1 - RESTED)));
  }

  /** Where the page has to be for that. */
  place(act: number, second: number) {
    const { from, to, over, top } = this.acts[act], next = this.following(act);
    if (next < 0) return top;
    const way = second < to ? (PLAYED * (second - from)) / (to - from) : second > to ? lerp(RESTED, 1, (second - to) / (this.acts[next].from - to)) : (PLAYED + RESTED) / 2;
    return top + over + (this.acts[next].top - top - over) * clamp01(way);
  }

  /** When a moment of an act is reached. */
  when(act: number, t: number) {
    const { from, to, keys } = this.acts[act];
    let a = from, b = to;
    for (let i = 0; i < 24; i++) {
      const half = (a + b) / 2;
      if (moment(keys, half - from) < t) a = half;
      else b = half;
    }
    return b;
  }

  /** The wheel turns forward while an act is playing: let it run faster for a moment. */
  hurry(seconds: number) {
    this.push = Math.min(5, this.push + seconds);
  }

  /** Play on for `dt` seconds towards where the page is. Returns true if the picture has to change at once, because the page is somewhere else altogether. */
  play(y: number, dt: number, jumped: boolean): boolean {
    const { acts } = this;
    this.ahead = -1;
    if (!acts.length) return false;
    const { at, next, way } = this.reach(y), change = next >= 0 && acts[next].shot !== acts[at].shot, goal = next >= 0 && way > (change ? LEAVE : STIR) ? next : at;
    const here = this.stop(this.index(this.now)), ahead = this.following(here), act = acts[here];
    this.idle = Math.abs(y - this.lastY) > 0.5 ? 0 : this.idle + dt;
    this.lastY = y;

    if (goal !== here && goal !== ahead) {
      // one stop back is played backwards, if it is not far
      const back = goal < here && goal === this.stop(here - 1) && !this.cut ? this.now - acts[goal].to : Infinity;
      if (back <= BACK && !jumped) {
        this.now = Math.max(acts[goal].to, this.now - Math.max(dt, back * (1 - Math.exp(-dt * 6))));
        return false;
      }
      // somebody who runs through the page wants to see where they end up, not every place on the way
      this.late += dt;
      if (jumped || goal < here || this.late > 0.16) {
        this.seek(goal > here ? acts[goal].from : acts[goal].to);
        return true;
      }
    } else this.late = 0;

    if (goal > here) {
      if (this.now < act.to) {
        if (acts[ahead].shot !== act.shot) this.leave(here);
        else this.now += Math.max(dt, (act.to - this.now) * (1 - Math.exp(-dt * 3.2)));
      } else this.now += dt;
      if (this.now >= acts[ahead].from) this.cut = null;
      else if (acts[ahead].shot === act.shot) this.ahead = ahead;
      this.pull = this.push = 0;
      return false;
    }

    // the page pulls at the picture, or has let go of it again
    const wanted = change && this.idle < PATIENCE ? way : 0;
    this.pull += (wanted - this.pull) * (1 - Math.exp(-dt * (wanted > this.pull ? 14 : 7)));
    if (this.now < act.to || (this.now === act.to && this.pull < 0.02)) {
      if (this.pull > 0.04) this.leave(here);
      else {
        const more = Math.min(this.push, dt * 5);
        this.push -= more;
        this.now = Math.min(act.to, this.now + dt + more);
        return false;
      }
    }
    const first = acts[here + 1], held = act.to + (first ? (first.from - act.to) * this.pull : 0);
    this.now += (held - this.now) * (1 - Math.exp(-dt * (held > this.now ? 14 : 6)));
    if (this.now - act.to < 0.02 && this.pull < 0.02) {
      this.now = this.cut ? this.cut.second : act.to;
      this.cut = null;
    }
    return false;
  }

  /** Out of an act before it has ended. */
  private leave(i: number) {
    const { to } = this.acts[i];
    this.cut = { act: i, t: this.at(this.now)!.ta, second: this.now };
    this.now = to + 1e-4;
  }

  /** The place after the one on screen, so it can be fetched early, and the one before. */
  after() {
    const { acts } = this, i = this.index(this.now);
    return acts.slice(i).find((act) => act.shot !== acts[i].shot)?.shot.id;
  }
  before() {
    const { acts } = this, i = this.index(this.now);
    return acts.slice(0, i).reverse().find((act) => act.shot !== acts[i].shot)?.shot.id;
  }
}
