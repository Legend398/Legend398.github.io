import Link from "next/link";
import { Act, Pinned } from "@/components/film/Pinned";
import { Still } from "@/components/film/Still";

export default function NotFound() {
  return (
    <main className="scene lost" id="main-content" data-stage="lost">
      <Still id="lost" opens />
      <Act keys={[[0, 0]]} />
      <Pinned>
        <div className="words" data-words="words">
          {/* the storm writes the number, for everyone who can see it */}
          <h1>
            <span className="srOnly">404. </span>This path isn’t on the map.
          </h1>
          <p>This page doesn’t exist, or it has moved.</p>
          <p className="links">
            <Link href="/">Back to the start</Link>
            <Link href="/#work">See the work</Link>
          </p>
        </div>
      </Pinned>
    </main>
  );
}
