import type { StageId } from "@/world/types";

/** The frame that stands in for a scene when the film is not playing. Hidden, and so never downloaded, when it is. */
export function Still({ id }: { id: StageId }) {
  return (
    <picture className="still">
      <source media="(max-aspect-ratio: 4/5)" srcSet={`/world/stills/${id}-tall.webp`} />
      <img alt="" src={`/world/stills/${id}-wide.webp`} width={1600} height={1000} loading="lazy" decoding="async" />
    </picture>
  );
}
