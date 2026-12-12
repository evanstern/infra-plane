import type { EvidenceBody } from "./evidence-bodies";

/**
 * The body of an `engine.unreachable` item (spec 085 D2): what the state means for answers. The
 * facts (since, count, error code, last answered) are the item's own evidence rows.
 */
export const EngineUnreachableBody: EvidenceBody = () => (
  <p data-slot="engine-unreachable-note" className="m-0 max-w-prose text-sm text-fg-muted">
    Answers go on without it and say so on their Sources line.
  </p>
);
