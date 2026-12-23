import type { ReactNode } from "react";

/** Words that stay where they are while their scene plays, and come and go in place. */
export function Pinned({ children }: { children: ReactNode }) {
  return (
    <div className="track">
      <div className="pin">{children}</div>
    </div>
  );
}

/** What the film plays by itself at a stop of the page: moments of the place, 0 to 1, and the second at which each of them is reached. */
export type Keys = readonly (readonly [moment: number, second: number])[];

/** `up`: the second at which everything there is to see has come up. Whoever goes on after that is not kept any longer. Without it, that is the end. */
export type Play = { keys: Keys; up?: number };

const written = (keys: Keys) => keys.map(([t, second]) => `${Number(t.toFixed(4))}@${Number(second.toFixed(2))}`).join(" ");

/** A stop of the page with nothing on it. The words of its scene say themselves when they are up. */
export function Act({ keys, up, id, chapter }: Play & { id?: string; chapter?: string }) {
  return <span className="act" id={id} data-chapter={chapter} data-play={written(keys)} data-up={up?.toFixed(2)} />;
}

type BeatProps = {
  /** What plays meanwhile. */
  keys: Keys;
  /** Which camera it is seen with, where that is not simply the next one. */
  view?: number;
  /** The page does not stop here, the film only goes through it. */
  passing?: boolean;
  as?: "section" | "header" | "li" | "div";
  id?: string;
  chapter?: string;
  className?: string;
  children?: ReactNode;
};

/** A stop with words of its own, on a screen of their own. */
export function Beat({ keys, view, passing, as: Tag = "section", id, chapter, className, children }: BeatProps) {
  return (
    <Tag
      className={className ? `beat ${className}` : "beat"}
      id={id}
      data-chapter={chapter}
      data-play={written(keys)}
      data-view={view ?? ""}
      data-passing={passing || undefined}
    >
      {children ? <Pinned>{children}</Pinned> : null}
    </Tag>
  );
}
