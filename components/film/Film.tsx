"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Chapter, Director } from "./director";
import { mode, remember } from "./mode";
import { Route } from "./Route";

/** The picture behind every page, and the three things you can do to it: move the moon, pause it, hear it. */
export function Film() {
  const playing = useSyncExternalStore(mode.subscribe, mode.get, mode.server);
  const path = usePathname();
  const canvas = useRef<HTMLCanvasElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLDivElement>(null);
  const moon = useRef<HTMLInputElement>(null);
  const director = useRef<Director | null>(null);
  const sound = useRef<import("./sound").Sound | null>(null);
  const [paused, setPaused] = useState(false);
  const [heard, setHeard] = useState(false);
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
          mode.set("none");
          // the stills are laid out differently, so go back to the same place
          if (where && window.scrollY > 40) requestAnimationFrame(() => where.scrollIntoView());
          canvas.current?.setAttribute("data-stopped", why);
        },
      });
      director.current = open;
      if (remember.get("film-paused") === "yes") {
        open.pause(true);
        setPaused(true);
      }
      void open.open();
    };
    // words first, then the heavy part
    const idle = window.requestIdleCallback?.(() => void begin(), { timeout: 600 });
    const timer = idle === undefined ? window.setTimeout(() => void begin(), 60) : undefined;
    return () => {
      cancelled = true;
      if (idle !== undefined) window.cancelIdleCallback(idle);
      window.clearTimeout(timer);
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
    remember.set("film-paused", next ? "yes" : "no");
    director.current?.pause(next);
    sound.current?.hold(next);
  };

  const listen = async () => {
    if (!sound.current) {
      const { Sound } = await import("./sound");
      sound.current = new Sound();
    }
    const next = !heard;
    setHeard(next);
    sound.current.play(next && !paused);
    if (director.current) director.current.onMood = next ? (mood) => sound.current?.follow(mood) : null;
  };

  return (
    <>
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
      {playing === "on" ? (
        <div className="controls" role="group" aria-label="Picture and sound" data-solid>
          <label>
            <span>Move the moon</span>
            <input ref={moon} type="range" min={-100} max={100} step={1} defaultValue={0} onInput={(e) => director.current?.aim(Number(e.currentTarget.value) / 100)} />
          </label>
          <button type="button" onClick={pause} aria-pressed={paused} aria-label="Pause the picture" title={paused ? "Play" : "Pause"}>
            <svg viewBox="0 0 20 20" aria-hidden="true">{paused ? <path d="M6 4.2v11.6L15.6 10z" /> : <path d="M5.6 4.4h3v11.2h-3zM11.4 4.4h3v11.2h-3z" />}</svg>
          </button>
          <button type="button" onClick={() => void listen()} aria-pressed={heard} aria-label="Play the sound" title={heard ? "Sound off" : "Sound on"}>
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M3 7.8h2.9L10 4.4v11.2l-4.1-3.4H3z" />
              {heard ? <path className="stroke" d="M12.6 7.4a3.6 3.6 0 0 1 0 5.2M14.8 5.2a6.8 6.8 0 0 1 0 9.6" /> : <path className="stroke" d="m13 8 4 4m0-4-4 4" />}
            </svg>
          </button>
        </div>
      ) : null}
      {playing === "ask" ? (
        <div className="controls" data-solid>
          <button
            className="controlsPlay"
            type="button"
            onClick={() => {
              remember.set("film", "play");
              mode.set("on");
            }}
          >
            Play the moving version
          </button>
        </div>
      ) : null}
    </>
  );
}
