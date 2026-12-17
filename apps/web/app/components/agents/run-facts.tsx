import type { ReactNode } from "react";

/** A few facts as label and value, the brief's and the About tab's shape (spec 155). */
export function RunFacts({
  facts,
  slot,
}: {
  facts: readonly { label: string; value: ReactNode }[];
  slot: string;
}) {
  return (
    <dl
      data-slot={slot}
      className="m-0 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm max-nav:grid-cols-1 max-nav:gap-y-0.5"
    >
      {facts.map((f) => (
        <div key={f.label} className="contents max-nav:flex max-nav:flex-col max-nav:pb-2">
          <dt className="text-fg-muted">{f.label}</dt>
          <dd className="m-0 min-w-0 [overflow-wrap:anywhere]">{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}
