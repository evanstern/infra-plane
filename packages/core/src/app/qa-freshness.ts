// Citation freshness (TASK-13 T044; spec US3, FR-025; ADR-0015).
//
// For each cited reference of an answer, ask the source for its current version, once per
// distinct reference, in parallel, each under the source deadline. Never throws: a source that is
// missing, slow or failing gives `unknown`. Live items are read at answer time, so they are never
// stale: they get `as-of` and no call is made.
import type { AnswerRecord } from "../domain/answer.js";
import type { ContextSourcePort, CurrentVersion } from "../ports/context-source.js";
import { withDeadline } from "./qa-query.js";

/**
 * fresh: same version. stale: the source moved on. unknown: the source cannot say.
 * as-of: a live item, read at the cited time.
 */
export type FreshnessState = "fresh" | "stale" | "unknown" | "as-of";

export interface FreshnessEntry {
  readonly handle: string;
  readonly source: string;
  readonly state: FreshnessState;
  /** The version at citation time. */
  readonly cited: string;
  readonly current: CurrentVersion;
  /** "as-indexed" sources lag their own indexing; the card says so. Null: source not configured. */
  readonly versionBasis: "exact" | "as-indexed" | "live" | null;
}

export interface FreshnessOptions {
  readonly sources: readonly ContextSourcePort[];
  readonly deadlineMs: number;
  readonly clock: () => Date;
}

const unreachable: CurrentVersion = { known: false, reason: "unreachable" };

/** One entry per handle the answer cites, in handle order. */
export const answerFreshness = async (
  opts: FreshnessOptions,
  answer: AnswerRecord,
): Promise<FreshnessEntry[]> => {
  const cited = new Set(answer.sentences.flatMap((s) => s.citations.map((c) => c.handle)));
  const handles = answer.handles.filter((h) => cited.has(h.handle));
  const byName = new Map(opts.sources.map((s) => [s.name, s]));

  // One call per distinct reference, shared by every handle that cites it.
  const pending = new Map<string, Promise<CurrentVersion>>();
  const currentOf = (source: ContextSourcePort, ref: (typeof handles)[number]["ref"]) => {
    const key = `${source.name}\u0000${ref.locator}`;
    let p = pending.get(key);
    if (!p) {
      p = (async (): Promise<CurrentVersion> => {
        try {
          if (!source.capabilities().currentVersion) {
            return { known: false, reason: "unsupported" };
          }
          const deadline = new Date(opts.clock().getTime() + opts.deadlineMs);
          return await withDeadline(() => source.currentVersion(ref, deadline), opts.deadlineMs);
        } catch {
          return unreachable;
        }
      })();
      pending.set(key, p);
    }
    return p;
  };

  return Promise.all(
    handles.map(async (h): Promise<FreshnessEntry> => {
      const source = byName.get(h.source) ?? null;
      const base = { handle: h.handle, source: h.source, cited: h.ref.version };
      if (h.kind === "live") {
        return {
          ...base,
          state: "as-of",
          current: { known: true, version: h.ref.version },
          versionBasis: "live",
        };
      }
      if (!source) return { ...base, state: "unknown", current: unreachable, versionBasis: null };
      const current = await currentOf(source, h.ref);
      const state: FreshnessState = !current.known
        ? "unknown"
        : current.version === h.ref.version
          ? "fresh"
          : "stale";
      return { ...base, state, current, versionBasis: source.capabilities().versionBasis };
    }),
  );
};
