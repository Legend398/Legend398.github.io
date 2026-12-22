import { Fragment } from "react";
import type { Session as Lines } from "@/lib/portfolio";

/** A command breaks before an option, so that an option and its value stay together. */
const parts = (command: string) => command.split(/ (?=--\w)/);

/** What someone really types, and what really comes back. */
export function Session({ lines }: { lines: Lines }) {
  return (
    <pre className="session">
      {lines.map(([kind, text], i) =>
        kind === "typed" ? (
          <kbd key={i}>
            {parts(text).map((part, n) => (
              <Fragment key={part}>
                {n ? " " : null}
                <span>{part}</span>
              </Fragment>
            ))}
          </kbd>
        ) : (
          <samp className={kind} key={i}>
            {text}
          </samp>
        ),
      )}
    </pre>
  );
}
