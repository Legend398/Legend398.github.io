import { FIRST, mediaOf } from "@/lib/first";
import { STAMPS } from "@/lib/stamps";
import type { StageId } from "@/world/types";
import type { CSSProperties } from "react";

/**
 * The frame that stands in for a scene when the film is not playing. Hidden, and so never downloaded, when it is.
 * Only the place a page `opens` with is there in any case: dim and out of focus, until the film has loaded.
 */
export function Still({ id, opens }: { id: StageId; opens?: boolean }) {
  return (
    <picture className={opens ? "still opens glimpse" : "still"}>
      <source media="(max-aspect-ratio: 4/5)" srcSet={`/world/stills/${id}-tall.webp`} />
      <img alt="" src={`/world/stills/${id}-wide.webp`} width={1600} height={1000} loading="lazy" fetchPriority={opens ? "high" : undefined} decoding="async" />
    </picture>
  );
}

/** The same picture as small as a stamp, upright and wide. It is written into the page, so not even the first moment is empty. */
const STAMP = { "--stamp-tall": `url(${STAMPS.tall})`, "--stamp-wide": `url(${STAMPS.wide})` } as CSSProperties;

/** What everybody sees first. The film begins with the very same picture, so it can take over whenever it is ready. */
export function First() {
  return (
    <picture className="still opens" style={STAMP}>
      {FIRST.slice(0, -1).map((shape) => (
        <source key={shape.name} media={mediaOf(shape)} srcSet={`/world/stills/name-${shape.name}.webp`} />
      ))}
      <img alt="" src={`/world/stills/name-${FIRST[FIRST.length - 1].name}.webp`} fetchPriority="high" />
    </picture>
  );
}
