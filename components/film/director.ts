import { shapeHere, type Shape } from "@/lib/first";
import type { Side } from "@/world/post";
import type { Quality } from "@/world/quality";
import type { StageId } from "@/world/types";
import type { Ground, World } from "@/world/world";
import { Timeline, type Moment } from "./timeline";

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/**
 * How much to draw, from most to least. `pixels` multiplies the budget of the device's tier, `spare` is what the world leaves out.
 * It starts in the middle, times a few frames, and settles on the best one the machine keeps up with.
 */
const EFFORT = [
  { pixels: 1.75, spare: 0 },
  { pixels: 1.35, spare: 1 },
  { pixels: 1, spare: 1 },
  { pixels: 0.7, spare: 1 },
  { pixels: 0.7, spare: 2 },
  { pixels: 0.45, spare: 2 },
] as const;
const START = 2;

/** A stop on the way through a page: anything marked `data-chapter`. */
export type Chapter = { id: string; name: string };

export type DirectorParts = {
  canvas: HTMLCanvasElement;
  /** As large as the picture. */
  layer: HTMLElement;
  /** An empty element one small screen tall. */
  probe: HTMLElement;
  /** The control that moves the moon, kept in step with the pointer. */
  moon: () => HTMLInputElement | null;
  /** The line that shows how far along the way we are, once there is one. */
  route: () => HTMLElement | null;
  /** The stops of this page, whenever the page changes, and the one that has been reached, whenever that changes. */
  chapters: (list: readonly Chapter[]) => void;
  here: (index: number) => void;
  /** Called once if this machine cannot play the film. `where` is the place that was on screen. */
  giveUp: (why: string, where: HTMLElement | null) => void;
};

/** Something to read. It is up between two moments of its scene, or during one act of a walk, and always in the same spot. */
type Words = {
  el: HTMLElement;
  kind: "words" | "list" | "title" | "caption" | "proof" | "wall" | "face" | "last" | "credits" | "opening" | "screen";
  stage: HTMLElement | null;
  from: number;
  to: number;
  /** The act it belongs to, where a place is a walk with things to read on the way. */
  act: number;
  /** Where it stands on the screen, in pixels: the letters, not the box around them. */
  ink: { x: number; y: number; w: number; h: number };
  /** They run from edge to edge, however short a line of theirs is. */
  wide: boolean;
  /** How much taller it is than the room there is for it. Scrolling moves it up by that much. */
  over: number;
  /** Between these two heights of the page it stands where it should. Further on it is carried off. */
  since: number;
  until: number;
  on: boolean;
};

/** On the way to another act the old words are the first thing to go, and the new ones come late: when most of the old picture has gone, or the camera has nearly turned. */
const GONE = 0.05, COME = 0.7, TURNED = 0.5;
/** Words that stand close to what the picture is about: how soon their ground ends, across and down, how far out of focus it is, and how dark. */
const CLOSE: Partial<Record<Words["kind"], readonly [number, number, number, number]>> = {
  list: [1, 0.09, 1, 0.8],
  title: [0.3, 0.13, 0.28, 0.4],
  caption: [1, 0.15, 0.35, 0.6],
  proof: [0.2, 0.12, 0.5, 0.8],
  wall: [0.1, 0.1, 0.5, 0.8],
  opening: [0.15, 0.12, 0.6, 0.8],
  face: [0.24, 0.07, 0.4, 0.25],
  last: [0.24, 0.06, 0.5, 0.8],
  credits: [0.24, 0.05, 0.35, 0.8],
};
/** One notch of a mouse wheel lets the film run this many seconds ahead. */
const NOTCH = 0.9;
/** Captions only stay away when the film runs faster than this, for somebody who is several stops ahead of it. */
const LEGIBLE = 5.5;
/** How long the photograph on the page takes to make way for the film. The style sheet does it. */
const VEIL = 900;
/** After the page has been laid out anew the browser puts it back to its stop. The film waits this long for it. */
const SETTLE = 250;
/** After a finger has left the screen, the page may roll on by itself for this long. */
const ROLL = 1500;

/**
 * Turns the page into film. The page scrolls natively; this reads where it is, plays the film to there, asks the world for the picture,
 * says which words are up, and has the picture keep calm behind them.
 */
export class Director {
  readonly timeline = new Timeline();
  private world: World | null = null;
  private quality!: Quality;
  private effort = START;
  private raf = 0;
  private last = 0;
  private lastY = 0;
  private y = 0;
  private words: Words[] = [];
  /** Chapters, and the act each of them begins with. */
  private stops: (Chapter & { el: HTMLElement; act: number })[] = [];
  private reached = -1;
  /** How far down the menu reaches. */
  private menu = 0;
  private labels = new Map<string, HTMLElement>();
  /** How much of each label may show: 0 where it would run into text. */
  private room = new Map<string, number>();
  private paused = false;
  private dirty = true;
  private dead = false;
  private stale = true;
  private losses = 0;
  private width = 1;
  private height = 1;
  /** Height of the part that a phone's toolbars never cover. */
  private screen = 1;
  private shape: Shape | undefined;
  private drawn = 0;
  private timings: number[] = [];
  private average = 16;
  private slow = 0;
  /** What a frame took before the last cut. If cutting changed nothing, the screen is slow, not the machine: phones do this to save battery. */
  private before = 0;
  private capped = false;
  /** Somebody asked for the film whatever it takes, with `?film=on`. */
  private forced = false;
  private loading = new Set<StageId>();
  private asked = new Set<StageId>();
  /** When this page was opened. The browser puts a page that was visited before back to where it was, a moment later. */
  private opened = 0;
  /** The page has been somewhere the picture could not follow, because that place was not there yet. */
  private unseen = false;
  /** Somebody tabbed to a name that glides past. The film waits as long as the page stays at this height. */
  private halt = -1;
  private busy = false;
  private drag: { id: number; x: number; from: number; finger: boolean } | null = null;
  private hand = 0;
  /** Where the pointer was last, -1 to 1 from the middle of the picture. */
  private at = { x: 0, y: 0 };
  private off = new AbortController();
  private observer: ResizeObserver;
  /** For sound: how hard it blows, and the walker's stride. */
  readonly mood = { wind: 1, step: 0 };
  onMood: ((mood: Director["mood"]) => void) | null = null;

  constructor(private parts: DirectorParts) {
    const { canvas } = parts, { signal } = this.off, passive = { signal, passive: true } as const;
    const measure = () => {
      this.stale = true;
      this.wake();
    };
    // it waits a while for a place that is still on its way. After that the words go on alone
    this.timeline.there = (id) => {
      const { world } = this, now = performance.now();
      if (!world || world.ready(id)) return true;
      this.need(world, id);
      if (this.late.id !== id) this.late = { id, since: now };
      return now - this.late.since > 6000;
    };
    this.observer = new ResizeObserver(measure);
    window.addEventListener("resize", measure, passive);
    // a list that opens makes its panel taller, and nothing else on the page
    document.addEventListener("toggle", measure, { signal, capture: true });
    window.addEventListener("scroll", () => {
      this.rein();
      this.touch();
    }, passive);
    window.addEventListener("wheel", (e) => {
      this.rolls = Math.max(this.rolls, performance.now() + 600);
      this.swipe = null;
      if (e.deltaY > 0) this.timeline.hurry((NOTCH * Math.min(150, e.deltaMode ? e.deltaY * 33 : e.deltaY)) / 100);
    }, passive);
    window.addEventListener("pointermove", this.move, passive);
    window.addEventListener("pointerdown", this.press, passive);
    for (const end of ["pointerup", "pointercancel", "blur"]) window.addEventListener(end, this.release, passive);
    window.addEventListener("touchstart", (e) => {
      const { timeline } = this, { acts } = timeline;
      if (!acts.length) return;
      const { at, next, way } = timeline.reach(window.scrollY), rolling = way > 0.02, busy = timeline.busy(rolling ? next : at);
      // a second swipe while the page is still rolling may lead one stop further, but not past what the film has yet to show
      const goal = busy ? (rolling ? next : at) : rolling ? timeline.following(next) : next;
      this.swipe = { low: acts[timeline.last(at)].top, high: acts[goal]?.top ?? Infinity, busy, from: e.touches[0].clientY, pans: false, until: Infinity };
    }, passive);
    // the browser has made up its mind that this finger moves the page
    window.addEventListener("pointercancel", () => {
      if (!this.swipe) return;
      this.swipe.pans = true;
      this.rolls = Infinity;
    }, passive);
    // a phone that goes back when somebody swipes in from the edge takes the finger away from the page
    for (const end of ["touchend", "touchcancel"] as const) window.addEventListener(end, (e) => {
      const { swipe } = this;
      if (!swipe) return;
      swipe.until = performance.now() + ROLL;
      if (swipe.pans) this.rolls = swipe.until;
      if (end === "touchend" && swipe.busy && swipe.from - e.changedTouches[0].clientY > 24) this.timeline.spur();
    }, passive);
    // a link leads straight to its place, and so does the way back from there
    document.addEventListener("click", (e) => {
      const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href*='#']") : null;
      if (link && link.pathname === location.pathname) this.lead(900);
    }, passive);
    window.addEventListener("popstate", () => this.lead(900), passive);
    document.addEventListener("focusin", this.reveal, passive);
    document.addEventListener("keydown", this.turn, { signal });
    document.addEventListener("visibilitychange", () => this.wake(), { signal });
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this.world?.dispose();
      this.world = null;
      delete document.documentElement.dataset.picture;
      if (++this.losses > 1) this.stop("the graphics driver gave up twice");
    }, { signal });
    canvas.addEventListener("webglcontextrestored", () => {
      if (!this.dead) this.start().catch(() => this.stop("could not start again"));
    }, { signal });
  }

  async open() {
    this.scan();
    try {
      const { quality, firstTier, isSoftware } = await import("@/world/quality");
      this.forced = new URLSearchParams(location.search).get("film") === "on";
      const gl = this.parts.canvas.getContext("webgl2", { antialias: false, alpha: false, stencil: false, depth: false, powerPreference: "high-performance" });
      if (!gl) return this.stop("no WebGL 2");
      if (isSoftware(gl) && !this.forced) return this.stop("no graphics hardware");
      this.quality = quality(firstTier());
      await this.start();
    } catch (error) {
      this.stop(error instanceof Error ? error.message : "could not start");
    }
  }

  private stop(why: string) {
    if (this.dead) return;
    const where = this.timeline.at(this.timeline.now)?.shot.el ?? null;
    this.close();
    this.parts.giveUp(why, where);
  }

  private async start() {
    const [{ World }, { STAGES }] = await Promise.all([import("@/world/world"), import("@/world/stages")]);
    if (this.dead) return;
    const world = new World({ canvas: this.parts.canvas, quality: this.quality, assets: "/world/", stages: STAGES });
    this.measure();
    this.timeline.arrive(window.scrollY, true);
    const cue = this.timeline.at(this.timeline.now) ?? { a: "name" as const, ta: 0 };
    await Promise.all([world.load(), world.prepare(cue.a)]);
    if (this.dead) return world.dispose();
    this.y = this.lastY = window.scrollY;
    this.world = world;
    this.fit();
    world.set(cue);
    // the photograph was taken with the moon where nobody has moved it yet
    this.veil = Infinity;
    world.aim(0);
    await world.compile();
    if (this.dead || this.world !== world) return;
    this.drawn = 0;
    this.loading.clear();
    this.asked.clear();
    this.busy = false;
    this.touch();
  }

  /** The page changed: find the sections again. */
  scan() {
    this.words = [...document.querySelectorAll<HTMLElement>("[data-words]")].map((el) => ({
      el,
      kind: (el.dataset.words || "words") as Words["kind"],
      stage: el.closest<HTMLElement>("[data-stage]"),
      from: Number(el.dataset.from ?? 0),
      to: Number(el.dataset.to ?? 1),
      act: -1,
      ink: { x: 0, y: 0, w: 0, h: 0 },
      wide: false,
      over: 0,
      since: 0,
      until: Infinity,
      on: false,
    }));
    this.labels = new Map([...document.querySelectorAll<HTMLElement>("[data-label]")].map((el) => [el.dataset.label!, el]));
    this.stops = [...document.querySelectorAll<HTMLElement>("[data-chapter]")].map((el) => ({ el, id: el.id, name: el.dataset.chapter!, act: 0 }));
    this.reached = -1;
    this.parts.chapters(this.stops.map(({ id, name }) => ({ id, name })));
    this.observer.disconnect();
    this.observer.observe(document.body);
    this.opened = performance.now();
    this.stale = true;
    this.touch();
  }

  private measure() {
    const range = document.createRange(), { timeline } = this;
    for (const w of this.words) {
      const { el } = w, pin = el.closest<HTMLElement>(".pin"), beat = el.closest<HTMLElement>(".beat");
      if (beat && pin) {
        w.over = Math.max(0, Math.ceil(el.offsetTop + el.offsetHeight + parseFloat(getComputedStyle(pin).paddingBottom) - pin.clientHeight));
        beat.style.setProperty("--over", `${w.over}px`);
        pin.toggleAttribute("data-over", w.over > 0);
      }
      const from = pin?.getBoundingClientRect() ?? { left: 0, top: 0 }, box = el.getBoundingClientRect(), walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), moved = parseFloat(el.style.translate.split(" ")[1] ?? "0") || 0;
      let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        // some headings are only there to be read out, and the first one of a case study has gone into the picture
        if (!node.nodeValue?.trim() || node.parentElement?.closest(".srOnly, .glows, .opening h1")) continue;
        range.selectNodeContents(node);
        const part = range.getBoundingClientRect();
        left = Math.min(left, part.left);
        right = Math.max(right, part.right);
        top = Math.min(top, part.top);
        bottom = Math.max(bottom, part.bottom);
      }
      if (left >= right) ({ left, right, top, bottom } = box);
      w.ink = { x: left - from.left, y: top - from.top - moved, w: right - left, h: bottom - top };
      w.wide = Math.max(el.offsetWidth, right - left) > this.width * 0.62;
    }
    // the acts have the right length now
    timeline.measure(this.parts.probe);
    for (const w of this.words) {
      const track = w.el.closest(".pin")?.parentElement?.getBoundingClientRect();
      w.act = timeline.acts.findIndex((act) => act.el.contains(w.el));
      w.since = track ? track.top + window.scrollY - 2 : 0;
      w.until = track ? track.bottom + window.scrollY - timeline.screen + 2 : Infinity;
    }
    this.menu = document.querySelector<HTMLElement>("[data-menu]")?.getBoundingClientRect().bottom ?? 0;
    for (const stop of this.stops) stop.act = Math.max(0, timeline.acts.findIndex((act) => stop.el.contains(act.el)));
  }

  pause(on: boolean) {
    const { timeline } = this;
    this.paused = on;
    document.documentElement.toggleAttribute("data-paused", on);
    if (this.world) {
      window.scrollTo({ top: on ? timeline.hold(window.scrollY) : timeline.resume(window.scrollY), behavior: "instant" });
      this.y = this.lastY = window.scrollY;
    }
    this.touch();
  }

  /** Move the moon by hand, -1 to 1. */
  aim(x: number) {
    this.hand = x;
    this.swing();
    this.touch();
  }

  private swing(y = 0) {
    if (performance.now() > this.veil) this.world?.aim(this.hand, y);
  }
  /** Until when the photograph still lies over the film. */
  private veil = Infinity;

  // ---- input ---------------------------------------------------------------------------------------------------

  private move = (e: PointerEvent) => {
    if (e.pointerType === "mouse") {
      const { x, y } = this.point(e);
      this.hand = x;
      this.swing(y);
      this.world?.pointer(x, y, (e.buttons & 1) === 1 && this.drag !== null);
    } else if (this.drag?.id === e.pointerId) {
      this.point(e);
      this.hand = Math.min(1, Math.max(-1, this.drag.from + ((e.clientX - this.drag.x) / this.width) * 2.2));
      this.swing();
    } else return;
    const moon = this.parts.moon();
    if (moon && document.activeElement !== moon) moon.value = String(Math.round(this.hand * 100));
    this.touch();
  };

  private press = (e: PointerEvent) => {
    if (!(e.target instanceof Element) || e.target.closest("a, button, input, summary, figure, [data-solid]")) return;
    this.point(e);
    this.drag = { id: e.pointerId, x: e.clientX, from: this.hand, finger: e.pointerType !== "mouse" };
    this.touch();
  };

  private release = () => {
    if (this.drag && !this.drag.finger) this.world?.pointer(this.at.x, this.at.y, false);
    this.drag = null;
  };

  private point(e: PointerEvent) {
    return Object.assign(this.at, { x: (e.clientX / this.width) * 2 - 1, y: 1 - (e.clientY / this.height) * 2 });
  }

  /** One swipe, one stop, however hard it is. Left alone, a long and fast one runs past a stop, and what is said there is never seen. Nor does the page run ahead of a scene that is still playing. */
  private rein() {
    const { swipe, paused } = this, y = window.scrollY;
    if (!swipe?.pans || paused || performance.now() > swipe.until) return;
    if (y > swipe.high + 1 || y < swipe.low - 1) window.scrollTo({ top: y > swipe.high ? swipe.high : swipe.low, behavior: "instant" });
  }
  /** How far a finger that came down may take the page either way, whether the film was still busy then, where it came down, whether it moves the page at all, and until when the page may still roll on. */
  private swipe: { low: number; high: number; busy: boolean; from: number; pans: boolean; until: number } | null = null;
  /** Until when the page may be rolling because of a hand: a finger, the wheel or a key. */
  private rolls = 0;
  /** Until when a link may take the page straight to its place, and whether it is on its way there. */
  private straight = 0;
  private led = false;
  /** When the page was laid out anew: somebody turned their phone. */
  private laid = -1e4;
  /** The place the film is waiting for, and since when. */
  private late = { id: "", since: 0 };

  /** From here on it is not a hand that moves the page. */
  private lead(ms: number) {
    this.straight = performance.now() + ms;
    this.led = false;
    this.free();
  }

  private free() {
    this.swipe = null;
    this.rolls = 0;
  }

  /** Space and the Page keys go from stop to stop. By themselves they would go a little further than that, and further off with every press. */
  private turn = (e: KeyboardEvent) => {
    if (e.key === "End" || e.key === "Home") this.lead(1500);
    const on = e.key === "PageDown" || (e.key === " " && !e.shiftKey), back = e.key === "PageUp" || (e.key === " " && e.shiftKey), { timeline } = this, { acts } = timeline;
    if (!(on || back) || this.paused || !acts.length || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target instanceof Element && e.target.closest("button, input, select, textarea, summary, video")) return;
    const y = performance.now() - this.aimed.when < 900 ? this.aimed.y : window.scrollY, { at, next } = timeline.reach(y), { top, over } = acts[at];
    if (on && timeline.busy(at)) {
      e.preventDefault();
      return timeline.spur();
    }
    // words that are taller than the screen are read to their end first
    const goal = on ? (y < top + over - 2 ? top + over : next < 0 ? top : acts[next].top) : y > top + 2 ? top : acts[timeline.last(at)].top;
    e.preventDefault();
    this.aimed = { y: goal, when: performance.now() };
    this.rolls = Math.max(this.rolls, this.aimed.when + 900);
    this.swipe = null;
    window.scrollTo({ top: goal, behavior: "smooth" });
  };
  private aimed = { y: 0, when: -1e4 };

  /** Someone tabbed to something that is not up yet. Browsers scroll until its box is on the screen, which says nothing about whether it can be seen. */
  private reveal = (e: FocusEvent) => {
    const at = e.target, { timeline } = this, { acts, screen } = timeline;
    this.halt = -1;
    if (!(at instanceof HTMLElement) || !at.matches(":focus-visible")) return;
    const show = (act: number, second: number, further = 0) => {
      window.scrollTo({ top: this.paused ? timeline.place(act, second) + further : acts[act].top + further });
      if (this.paused) return;
      this.y = this.lastY = window.scrollY;
      timeline.seek(second);
    };
    if (at.dataset.label) {
      // the map at dawn shows all its names at once, but on an upright screen it glides past them, from the sea to the hut
      const act = acts.findIndex((one) => one.shot.el === at.closest("[data-stage]")), seen = this.width > this.height * 0.8 ? 0.38 : /dvindex|loop/.test(at.dataset.label) ? 0.27 : 0.418;
      if (act < 0) return;
      show(act, timeline.when(act, seen));
      this.halt = window.scrollY;
      return;
    }
    const words = this.words.find((w) => w.el.contains(at));
    if (!words || (words.on && !words.over)) return;
    const act = words.act >= 0 ? words.act : acts.findIndex((one) => one.shot.el === words.stage && one.keys[one.keys.length - 1][0] >= words.from);
    if (act < 0) return;
    // a tall panel is moved until the middle of what is left of the screen
    const inside = at.getBoundingClientRect().top - words.el.getBoundingClientRect().top, further = words.over ? Math.min(words.over, Math.max(0, inside - screen * 0.3)) : 0;
    show(act, words.act < 0 && words.from > 0 ? timeline.when(act, words.from + 0.005) + 0.05 : words.on ? timeline.now : acts[act].from, further);
  };

  // ---- frame ---------------------------------------------------------------------------------------------------

  private touch() {
    this.dirty = true;
    this.wake();
  }

  private wake() {
    if (this.raf || this.dead || document.hidden) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  private fit() {
    const { canvas, layer } = this.parts, width = Math.max(1, layer.clientWidth), { screen } = this.timeline;
    if (!this.shape || width !== this.width || screen !== this.screen) this.shape = shapeHere();
    this.width = width;
    this.height = Math.max(1, layer.clientHeight);
    this.screen = screen;
    if (!this.world) return;
    const { pixels, maxDpr } = this.quality, effort = EFFORT[this.effort];
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr, Math.sqrt((pixels * effort.pixels) / (this.width * this.height)));
    this.world.spare(effort.spare);
    this.world.resize(this.width, this.height, dpr, screen, this.shape);
    canvas.dataset.effort = `${this.quality.tier} ${this.effort} at ${dpr.toFixed(2)}`;
  }

  private tick = (now: number) => {
    this.raf = 0;
    const { world } = this;
    if (this.dead || document.hidden) return;
    const lapse = (now - this.last) / 1000, dt = Math.min(0.1, lapse);
    this.last = now;
    let turn = false;
    if (this.stale) {
      const { timeline } = this, page = timeline.acts[0]?.el, end = timeline.acts.at(-1)?.top ?? 0, spot = page && timeline.spot(this.lastY);
      this.measure();
      // another page: whoever comes back to it finds it as they left it. The finger that opened it does not move it
      if (page !== timeline.acts[0]?.el) {
        timeline.arrive(window.scrollY, true);
        this.free();
        this.y = this.lastY = window.scrollY;
        turn = page !== undefined;
      } else if (spot && Math.abs(timeline.acts.at(-1)!.top - end) > 2) {
        // somebody has turned their phone: the page stays at its stop, at whatever height that is now, and nothing of the scene is lost
        const { swipe } = this, { at, way } = spot, { top, over } = timeline.acts[at];
        window.scrollTo({ top: timeline.back(spot), behavior: "instant" });
        this.laid = now;
        this.free();
        // a swipe may still be on its way to where a stop was before
        if (swipe && now < swipe.until) this.swipe = { ...swipe, low: top, high: way > 0 ? timeline.acts[timeline.following(at)].top : top + over, busy: false };
      }
      // a phone's toolbars change the height of the window all the time; the picture is as tall as the tallest one
      if (this.parts.layer.clientWidth !== this.width || this.parts.layer.clientHeight !== this.height || this.timeline.screen !== this.screen) this.fit();
      this.stale = false;
      this.dirty = true;
    }

    // the wheel moves in steps; the picture should not
    const target = window.scrollY, { timeline } = this, far = Math.abs(target - this.lastY) > timeline.screen * 1.2, rolling = target !== this.lastY, direct = this.led || now < this.straight, settling = now - this.laid < SETTLE;
    // a link takes the page straight to another place, until it has come to rest there. A hand does not, even if a slow machine sees a long way of it at once
    const jumped = direct || (far && now > this.rolls && !settling);
    if (direct && rolling) this.straight = now + 150;
    this.led = direct && rolling;
    this.lastY = target;
    this.y = jumped || settling || this.paused || !world ? target : this.y + (target - this.y) * (1 - Math.exp(-dt * 12));
    if (Math.abs(target - this.y) < 0.4) this.y = target;
    if (Math.abs(target - this.halt) > 2) this.halt = -1;

    if (this.paused) timeline.still(target);
    // the words do not wait for the picture
    else if (!world || !world.ready(timeline.at(timeline.now)?.a ?? "name")) {
      timeline.arrive(target, true);
      this.unseen = true;
    } else if (this.unseen) {
      // but what plays there begins once it can be seen
      this.unseen = false;
      timeline.arrive(target, timeline.reach(target).at === 0);
      turn = this.drawn > 0;
    } else if (jumped && now - this.opened < 900) {
      timeline.arrive(target, true);
      turn = true;
    } else if (this.halt < 0 && !(direct && rolling) && !settling && timeline.play(this.y, dt, jumped)) turn = true;
    const cue = timeline.at(timeline.now);
    if (!cue) return;
    this.tell(cue);
    if (!world) return;

    this.need(world, cue.a);
    if (cue.b) this.need(world, cue.b);
    if (turn && !this.paused) world.travel(cue, 0.7);
    else world.set(cue);
    if (this.veil && now > this.veil) {
      // a hand that has moved meanwhile takes the moon along now
      this.veil = 0;
      world.aim(this.hand);
    }

    // a finger that rests on the picture still touches it
    if (this.drag?.finger) world.pointer(this.at.x, this.at.y, false);

    if (!this.paused || this.dirty) {
      this.dirty = false;
      const timed = !this.paused && this.drawn > 8 && this.timings.length < 7, begun = performance.now();
      // the first picture is complete at once, and when the film hurries, so do the wind and the water
      const still = this.paused || !this.drawn;
      if (world.frame(still ? 0 : dt * Math.min(2.5, timeline.pace), still, lapse)) {
        this.overlay(world);
        if (!this.drawn++) {
          document.documentElement.dataset.picture = "live";
          this.veil = now + VEIL;
        }
        if (timed) this.judge(world.finish() - begun);
        else if (!this.paused && !turn) this.watch(dt * 1000);
      }
    }
    if (this.drawn > 20) this.fetchAhead(world);
    if (!this.paused || this.y !== target) this.raf = requestAnimationFrame(this.tick);
  };

  /** Fetch a place that is about to be on screen, and try again now and then if the connection is bad. */
  private need(world: World, id: StageId) {
    if (world.ready(id) || this.loading.has(id)) return;
    this.loading.add(id);
    world.prepare(id).then(
      () => this.touch(),
      () => setTimeout(() => {
        this.loading.delete(id);
        this.touch();
      }, 4000),
    );
  }

  /** Which words are up, and where the picture has to keep calm for them. The style sheet does the coming and going. */
  private tell(cue: Moment) {
    const { y, lastY, width, menu, timeline: { acts, ahead, gliding, pace } } = this, { act, way } = cue, root = document.documentElement, main = cue.next && way > 0.5 ? cue.next : cue.shot;
    // the sun is on the ground behind them: from here on everything written is dark
    const morning = main.id === "dawn", bright = morning || main.id === "window", day = morning && main === cue.shot && cue.ta > 0.27 && this.drawn > 0;
    // whoever goes on is done with the words that would have made way for the next act anyway
    const done = gliding ? acts[act + 1].keys[0][0] : 0, grounds = new Map<Side, Ground>();
    for (const w of this.words) {
      let on = false;
      if (w.act >= 0 && ahead >= 0) on = w.act === ahead;
      else if (w.act >= 0) on = w.act === act ? way < GONE : w.act === act + 1 && way > (cue.next ? COME : TURNED);
      else if (w.stage !== cue.shot.el) on = w.stage === cue.next?.el && way > COME && w.from <= 0;
      else on = (!cue.next || way < GONE) && cue.ta >= w.from && cue.ta <= w.to && w.to >= done && (w.kind !== "caption" || pace < LEGIBLE);
      on &&= lastY >= w.since && lastY <= w.until;
      if (on !== w.on) {
        w.on = on;
        w.el.toggleAttribute("data-on", on);
      }
      const moved = w.over && w.act >= 0 ? Math.min(w.over, Math.max(0, y - acts[w.act].top)) : 0;
      if (w.over && (on || moved === 0 || moved === w.over)) w.el.style.translate = moved ? `0 ${-moved.toFixed(1)}px` : "";
      if (on) this.settle(grounds, w, moved, day);
    }
    const { world } = this;
    if (world) {
      for (const side of ["left", "right", "above", "below", "whole"] as const) world.ground(side, grounds.get(side) ?? null);
      // in a snowstorm and at sunrise the picture is bright behind the menu. A long, soft edge looks like the sky doing that
      world.ground("menu", { x: 0, y: 0, w: width, h: menu, day, soft: bright ? [1, 0.3] : undefined });
    }
    this.lit = [...grounds.values()];

    this.along(cue);
    this.mark(root, "told", "1");
    this.mark(root, "ground", day ? "day" : "night");
    this.mark(root, "top", cue.shot.id === "name" && act === 0 && way < GONE ? "1" : "");
    if (this.mark(root, "part", main.el.dataset.part ?? "")) {
      for (const a of document.querySelectorAll<HTMLElement>("[data-nav]")) {
        if (a.dataset.nav === main.el.dataset.part) a.setAttribute("aria-current", "true");
        else a.removeAttribute("aria-current");
      }
    }
  }
  private lit: Ground[] = [];

  /** Put words on the side of the picture where they stand. Two things on the same side share one ground. */
  private settle(grounds: Map<Side, Ground>, { ink, kind, wide, over }: Words, moved: number, day: boolean) {
    const { width, menu, timeline: { screen } } = this, top = Math.max(ink.y - moved, over ? menu : 0), bottom = Math.min(ink.y + ink.h - moved, over ? screen - 72 : screen);
    const side: Side = kind === "caption" ? "below" : wide ? ((top + bottom) / 2 < screen * 0.5 ? "above" : "below") : ink.x + ink.w / 2 < width / 2 ? "left" : "right";
    const now: Ground = { x: ink.x, y: top, w: ink.w, h: Math.max(1, bottom - top), day };
    // most words can have a side of the picture to themselves. These share it with something that has to stay clear
    const close = CLOSE[kind === "title" && wide ? "opening" : kind === "list" && !wide ? "words" : kind];
    if (close) Object.assign(now, { soft: [wide ? 1 : close[0], close[1]], blur: close[2], shade: close[3] });
    // behind a real screen everything steps back a little
    if (kind === "screen") grounds.set("whole", { x: 0, y: 0, w: width, h: screen, strength: 0.5, blur: 0.9, shade: 1 });
    const other = grounds.get(side);
    if (other) {
      const x = Math.min(now.x, other.x), y = Math.min(now.y, other.y);
      Object.assign(now, { x, y, w: Math.max(now.x + now.w, other.x + other.w) - x, h: Math.max(now.y + now.h, other.y + other.h) - y, strength: Math.max(now.strength ?? 1, other.strength ?? 1) });
    }
    grounds.set(side, now);
  }

  /** Which chapter has been reached, and how far it is to the next one. The line goes on while the film plays. */
  private along({ act, way }: Moment) {
    const { stops, timeline: { acts, now, ahead } } = this, n = stops.length - 1;
    if (n < 1) return;
    const reached = ahead >= 0 ? ahead : act + (way > 0.5 ? 1 : 0), next = acts[act + 1], at = act + (next ? clamp01((now - acts[act].from) / (next.from - acts[act].from)) : 1);
    let i = 0;
    while (i < n && stops[i + 1].act <= reached) i++;
    const to = i < n ? stops[i + 1].act : acts.length, done = (i + clamp01((at - stops[i].act) / Math.max(1, to - stops[i].act))) / n;
    this.parts.route()?.style.setProperty("--way", Math.min(1, done).toFixed(4));
    if (i !== this.reached) this.parts.here((this.reached = i));
  }

  private mark(el: HTMLElement, name: string, value: string) {
    if (el.dataset[name] === value) return false;
    el.dataset[name] = value;
    return true;
  }

  /** Labels give way to anything there is to read, and to the edge of the screen. */
  private clear(el: HTMLElement, x: number, y: number) {
    const half = (el.firstElementChild as HTMLElement).offsetWidth / 2 + 4;
    return x > half && x < this.width - half && !this.lit.some((t) => x + half > t.x && x - half < t.x + t.w && y > t.y - 8 && y - 76 < t.y + t.h);
  }

  private overlay(world: World) {
    this.mark(document.documentElement, "moon", world.swing < 0.2 ? "none" : "");
    const seen = new Set<string>();
    world.labels((id, x, y, on) => {
      const el = this.labels.get(id);
      if (!el || on < 0.004) return;
      seen.add(id);
      const px = x * this.width, py = y * this.height, now = this.room.get(id) ?? 0, room = this.clear(el, px, py) ? 1 : 0;
      this.room.set(id, this.paused ? room : now + (room - now) * 0.16);
      const shown = on * this.room.get(id)!;
      el.style.opacity = shown.toFixed(3);
      el.style.pointerEvents = shown > 0.5 ? "auto" : "";
      el.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0)`;
    });
    for (const [id, el] of this.labels) {
      if (seen.has(id) || el.style.opacity === "0") continue;
      el.style.opacity = "0";
      el.style.pointerEvents = "";
    }
    if (this.onMood) {
      Object.assign(this.mood, world.mood());
      this.onMood(this.mood);
    }
  }

  /** The place you are heading for, then the one you came from, then the rest, one at a time while nothing else is going on. */
  private fetchAhead(world: World) {
    if (this.busy) return;
    const id = [this.timeline.after(), this.timeline.before(), ...this.timeline.acts.map((act) => act.shot.id)].find((s): s is StageId => s !== undefined && !this.asked.has(s));
    if (!id) return;
    this.asked.add(id);
    this.busy = true;
    const go = () => void world.prepare(id).catch(() => undefined).finally(() => (this.busy = false));
    if ("requestIdleCallback" in window) requestIdleCallback(go, { timeout: 1500 });
    else setTimeout(go, 200);
  }

  // ---- speed ---------------------------------------------------------------------------------------------------

  /** The first few frames are timed to the last pixel. Screens hide how fast a machine really is; this does not. */
  private judge(ms: number) {
    this.timings.push(ms);
    if (this.timings.length < 7) return;
    const typical = [...this.timings].sort((a, b) => a - b)[3];
    this.go(typical < 5.5 ? START - 2 : typical < 8 ? START - 1 : typical < 15 ? START : typical < 24 ? START + 1 : START + 2);
  }

  private go(effort: number) {
    this.average = 16;
    this.slow = -60;
    if (effort === this.effort) return;
    this.effort = effort;
    this.fit();
  }

  /** After that it only ever goes down, so the picture cannot flicker between two levels. */
  private watch(ms: number) {
    if (ms > 95 || this.capped) return;
    this.average += (ms - this.average) * 0.04;
    this.slow = this.average > 21.5 ? this.slow + 1 : Math.max(Math.min(this.slow, 0) + 1, this.slow - 2);
    if (this.slow < 45) return;
    if (this.average > 60 && this.effort >= START + 2 && !this.forced) this.stop("too slow here");
    else if (this.before && this.average < 40 && this.average > this.before * 0.93) {
      this.capped = true;
      this.go(this.effort - 1);
    } else if (this.effort < EFFORT.length - 1) {
      this.before = this.average;
      this.go(this.effort + 1);
    }
  }

  close() {
    this.dead = true;
    document.documentElement.removeAttribute("data-paused");
    cancelAnimationFrame(this.raf);
    this.off.abort();
    this.observer.disconnect();
    this.world?.dispose();
    this.world = null;
  }
}
