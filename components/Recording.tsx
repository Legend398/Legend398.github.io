"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/** The product at work. It starts from a picture, plays where it stands, and stops when the walk goes on. */
export function Recording({ src, children }: { src: string; children: ReactNode }) {
  const video = useRef<HTMLVideoElement>(null), [begun, begin] = useState(false);

  useEffect(() => {
    const film = video.current, words = film?.closest("[data-words]");
    if (!film || !words) return;
    const watch = new MutationObserver(() => {
      if (!words.hasAttribute("data-on") && !document.fullscreenElement) film.pause();
    });
    watch.observe(words, { attributeFilter: ["data-on"] });
    return () => watch.disconnect();
  }, []);

  const play = () => {
    const film = video.current;
    if (!film) return;
    begin(true);
    film.play().catch(() => {});
    film.focus({ preventScroll: true });
    // on a phone what is written in it would be too small to read, so it takes the whole screen
    if (window.matchMedia("(max-width: 759px)").matches) film.requestFullscreen?.().catch(() => {});
  };

  return (
    <div className="recording">
      <video ref={video} src={src} width={1280} height={720} preload="none" muted playsInline={false} controls={begun} tabIndex={begun ? 0 : -1} aria-label="Recording of the demo, without sound" />
      {begun ? null : (
        <>
          {children}
          <button type="button" onClick={play}>
            <span>Play the demo</span>
          </button>
        </>
      )}
    </div>
  );
}
