import type { CSSProperties, ReactNode } from "react";
import { Recording } from "@/components/Recording";
import { Session } from "@/components/Session";
import type { Project, Shot } from "@/lib/portfolio";

/** Never larger than it was taken, and on a low screen never taller than the space there is. */
const natural = (shot: Shot) => {
  const small = shot.small ?? shot;
  return { "--natural": `${shot.width}px`, "--ratio": (shot.width / shot.height).toFixed(3), "--ratio-small": (small.width / small.height).toFixed(3) } as CSSProperties;
};

function Picture({ shot }: { shot: Shot }) {
  const picture = (
    <picture>
      {shot.small ? <source media="(max-width: 759px)" srcSet={shot.small.src} width={shot.small.width} height={shot.small.height} /> : null}
      <img alt={shot.alt} src={shot.src} width={shot.width} height={shot.height} loading="lazy" decoding="async" />
    </picture>
  );
  return (
    <>
      {shot.recording ? <Recording src={shot.recording}>{picture}</Recording> : picture}
      {shot.caption ? <figcaption>{shot.caption}</figcaption> : null}
    </>
  );
}

/** A real screen from the product, at its own shape, with a tighter crop for phones where there is one. */
export function ProductShot({ shot }: { shot: Shot }) {
  return (
    <figure className="productShot" data-words="screen" style={natural(shot)}>
      <Picture shot={shot} />
    </figure>
  );
}

/** How every project ends: its place has told the story, so here is the real thing and the way on. */
export function Proof({ shot, ending, children }: { shot?: Shot; ending?: Project["ending"]; children: ReactNode }) {
  return (
    <div className="proof" data-words="proof" data-from="0.965" style={shot ? natural(shot) : undefined}>
      {shot ? (
        <figure className="productShot">
          <Picture shot={shot} />
        </figure>
      ) : null}
      {ending ? (
        <figure>
          <Session lines={ending.session} />
          <figcaption>{ending.caption}</figcaption>
        </figure>
      ) : null}
      <p className="links">{children}</p>
    </div>
  );
}
