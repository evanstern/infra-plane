import type { CitationState } from "./citation-chip";
import { StatusBadge } from "./status-badge";

/** The order the pills read in: what the reader can trust first, what needs a look last. */
export const CITATION_STATE_ORDER: readonly CitationState[] = [
  "supported",
  "unsupported",
  "checking",
  "stale",
  "not-verified",
];

export type CitationCounts = Partial<Record<CitationState, number>>;

/**
 * The line under an answer (decision record, Option C): one line naming the sources the answer
 * cites, and a row of pills counting its citations by state. A state with a count of zero shows no
 * pill; an answer with no citations shows nothing at all. The counts come from the caller, so they
 * follow the verdicts as they settle.
 */
export function AnswerSources({
  sources,
  counts,
  className,
}: {
  /** Names of the sources the answer cites, in the order the caller wants them read. */
  sources: readonly string[];
  counts: CitationCounts;
  className?: string;
}) {
  const pills = CITATION_STATE_ORDER.filter((s) => (counts[s] ?? 0) > 0);
  if (pills.length === 0) return null;
  return (
    <div
      data-slot="answer-sources"
      className={`mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 border-t pt-2 text-sm ${className ?? ""}`.trim()}
    >
      {sources.length > 0 ? (
        <p className="min-w-0 [overflow-wrap:anywhere]" data-slot="answer-sources-line">
          <span className="font-semibold">Cited</span>{" "}
          <span className="text-fg-muted">{sources.join(", ")}</span>
        </p>
      ) : null}
      <ul aria-label="Citations by state" className="m-0 flex list-none flex-wrap gap-1.5 p-0">
        {pills.map((state) => (
          <li key={state} data-slot="answer-sources-pill" data-state={state}>
            <StatusBadge family="Citation" state={state} count={counts[state]} />
          </li>
        ))}
      </ul>
    </div>
  );
}
