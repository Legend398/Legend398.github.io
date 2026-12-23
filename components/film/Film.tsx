"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Chapter, Director } from "./director";
import { mode, remember, type Mode } from "./mode";
import { Route } from "./Route";

/** Leaves the film for the stills. They are laid out differently, so it goes back to the same place. */
function leave(next: Mode, where: HTMLElement | null) {
  mode.set(next);
  if (where && window.scrollY > 40) requestAnimationFrame(() => where.scrollIntoView());
}

/** The picture behind every page, the way through it, and a slider that moves the moon. Nothing on it looks like a video player. The menu goes in between, so that the keyboard gets to the pause first. */
export function Film({ children }: { children: ReactNode }) {
  const playing = useSyncExternalStore(mode.subscribe, mode.get, mode.server);
  const path = usePathname();
  const canvas = useRef<HTMLCanvasElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLDivElement>(null);
  const moon = useRef<HTMLInputElement>(null);
  const director = useRef<Director | null>(null);
  const [paused, setPaused] = useState(false);
  const line = useRef<HTMLElement>(null);
  const [chapters, setChapters] = useState<readonly Chapter[]>([]);
  const [here, setHere] = useState(0);

  useEffect(() => {
    if (playing !== "on") return;
    let open: Director | null = null, cancelled = false;
    const begin = async () => {
      const { Director } = await import("./director").catch(() => ({ Director: null }));
      // without it nobody would ever tell the words when to show
      if (!Director) return mode.set("none");
      if (cancelled || !canvas.current || !layer.current || !probe.current) return;
      open = new Director({
        canvas: canvas.current,
        layer: layer.current,
        probe: probe.current,
        moon: () => moon.current,
        route: () => line.current,
        chapters: (list) => {
          setChapters(list);
          setHere(0);
        },
        here: setHere,
        giveUp(why, where) {
          leave("none", where);
          canvas.current?.setAttribute("data-stopped", why);
        },
      });
      director.current = open;
      if (remember.get("paused") === "yes") {
        open.pause(true);
        setPaused(true);
      }
      void open.open();
    };
    // words first, then the heavy part
    const idle = window.requestIdleCallback?.(() => void begin(), { timeout: 600 });
    const timer = idle === undefined ? window.setTimeout(() => void begin(), 60) : undefined;
    // the same net as in CHOOSE, for whoever starts the film later
    const net = window.setTimeout(() => {
      if (!document.documentElement.dataset.told) mode.set("none");
    }, 9000);
    return () => {
      cancelled = true;
      if (idle !== undefined) window.cancelIdleCallback(idle);
      window.clearTimeout(timer);
      window.clearTimeout(net);
      open?.close();
      director.current = null;
    };
  }, [playing]);

  useEffect(() => {
    director.current?.scan();
  }, [path]);

  const pause = () => {
    const next = !paused;
    setPaused(next);
    remember.set("paused", next ? "yes" : "no");
    director.current?.pause(next);
  };
  // less motion is switched on, and they started the film themselves. So they can stop it again in the same place
  const asked = playing === "on" && remember.get("film") === "play";
  const change = () => {
    remember.set("film", asked ? "stills" : "play");
    if (asked) leave("ask", document.getElementById(chapters[here]?.id ?? ""));
    else mode.set("on");
  };

  return (
    <>
      {/* out of sight until the keyboard or a screen reader gets to it */}
      {playing === "on" ? (
        <button className="skipLink" type="button" onClick={pause}>
          {paused ? "Let the picture move" : "Pause the picture"}
        </button>
      ) : null}
      {children}
      <div className="film" ref={layer} aria-hidden="true">
        <canvas ref={canvas} />
      </div>
      <div className="filmProbe" ref={probe} aria-hidden="true" />
      {playing === "on" && path === "/" ? (
        <p className="begin" aria-hidden="true">
          Scroll to start walking
        </p>
      ) : null}
      {playing === "on" && chapters.length > 2 ? <Route line={line} chapters={chapters} here={Math.min(here, chapters.length - 1)} under={path === "/" ? undefined : chapters[0].name} /> : null}
      {playing === "ask" || asked ? (
        <div className="controls" data-solid>
          <button type="button" onClick={change}>
            {asked ? "Stop the motion" : "Play the moving version"}
          </button>
        </div>
      ) : playing === "on" ? (
        <div className="controls" data-solid>
          <label>
            <span>Move the moon</span>
            <input ref={moon} type="range" min={-100} max={100} step={1} defaultValue={0} onInput={(e) => director.current?.aim(Number(e.currentTarget.value) / 100)} />
          </label>
        </div>
      ) : null}
    </>
  );
}
