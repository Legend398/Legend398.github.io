"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type { Chapter } from "./director";

type RouteProps = {
  line: RefObject<HTMLElement | null>;
  chapters: readonly Chapter[];
  here: number;
  /** The page these are parts of. Its name goes in front of theirs. */
  under?: string;
};

/**
 * The way through a page, drawn as the trail it is: footprints from stop to stop, bright as far as you have come, with the lantern at their head.
 * On a small screen it folds into the name of the place you are at and how many there are, and opens into the list of them.
 */
export function Route({ line, chapters, here, under }: RouteProps) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const now = (
    <span>
      {under && here ? <span className="under">{under}: </span> : null}
      {chapters[here]?.name}
    </span>
  );

  useEffect(() => {
    if (!open) return;
    const off = new AbortController(), { signal } = off;
    document.addEventListener("pointerdown", (e) => {
      if (e.target instanceof Node && !line.current?.contains(e.target)) setOpen(false);
    }, { signal });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    }, { signal });
    return () => off.abort();
  }, [open, line]);

  return (
    <nav className="route" aria-label="Chapters" ref={line} data-open={open || undefined} data-solid>
      <button type="button" ref={button} aria-expanded={open} aria-controls="chapters" onClick={() => setOpen(!open)}>
        {/* where the name needs all the room, the count drops to a second line that nobody sees */}
        <span className="where">
          {now}
          <small>
            {here + 1} of {chapters.length}
          </small>
        </span>
        <svg viewBox="0 0 12 8" aria-hidden="true">
          <path d="M1.5 6 6 1.8 10.5 6" />
        </svg>
      </button>
      <ol id="chapters">
        {chapters.map((chapter, i) => (
          <li key={chapter.id} data-been={i <= here || undefined}>
            <a href={`#${chapter.id}`} aria-current={i === here ? "location" : undefined} onClick={() => setOpen(false)}>
              <span>{chapter.name}</span>
            </a>
          </li>
        ))}
      </ol>
      <p aria-hidden="true">{now}</p>
    </nav>
  );
}
