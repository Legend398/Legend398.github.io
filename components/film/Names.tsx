import type { Project } from "@/lib/portfolio";

/** What the lanterns of a place are called. The text says the same, so these are only for the eyes. */
export function Names({ of: { inputs, stage } }: { of: Project }) {
  return inputs ? (
    <div className="places" aria-hidden="true">
      {inputs.map((name, i) => (
        <span className="filmLabel named" data-label={`${stage}:${i}`} key={name}>
          <b>{name}</b>
        </span>
      ))}
    </div>
  ) : null;
}
