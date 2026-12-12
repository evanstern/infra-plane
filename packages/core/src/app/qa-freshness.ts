// Citation freshness (TASK-13 T044; spec US3, FR-025; ADR-0015).
//
// For each cited reference of an answer, ask the source for its current version, once per
// distinct reference, in parallel, each under the source deadline. Never throws: a source that is
// missing, slow or failing gives `unknown`. Live items are read at answer time, so they are never
// stale: they get `as-of` and no call is made.
import type { FreshnessEntry, FreshnessState } from "@infra-plane/contracts";
import type { AnswerRecord, CitationCheck } from "../domain/answer.js";
import type { ContextSourcePort, CurrentVersion } from "../ports/context-source.js";
import { isPortError } from "../ports/errors.js";
import type { RecordStorePort } from "../ports/record-store.js";
import { withDeadline } from "./qa-query.js";
import { getAnswerRecord } from "./qa-records.js";

export type { FreshnessEntry, FreshnessState };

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

/** A check that says what the version is (or that the item is gone), not one that could not look. */
const conclusive = (c: CitationCheck): boolean => c.reason === null || c.reason === "gone";

/**
 * Stores the newest check result of each handle on the answer record (spec 084 D1), so the
 * Retrieval tab can count stale and gone citations. A check that could not look (the source was
 * unreachable, or reports no version) never replaces one that could, so an engine that goes down
 * does not erase what its citations were last known to be. Written only when a handle's result
 * changed, once the answer's own writes are over; a store that fails or a conflict that persists
 * is swallowed, since the check's answer to the viewer does not depend on it. Never throws.
 */
export const storeFreshness = async (
  store: RecordStorePort,
  answerId: string,
  entries: readonly FreshnessEntry[],
  now: Date,
): Promise<void> => {
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const cur = await getAnswerRecord(store, answerId);
      if (!cur || (cur.level3 !== "finished" && cur.level3 !== "deadline")) return;
      const byHandle = new Map((cur.freshness ?? []).map((c) => [c.handle, c]));
      let changed = false;
      for (const e of entries) {
        const next: CitationCheck = {
          handle: e.handle,
          state: e.state,
          reason: e.current.known ? null : e.current.reason,
          checkedAt: now.toISOString(),
        };
        const prev = byHandle.get(e.handle);
        if (prev && !conclusive(next) && conclusive(prev)) continue;
        if (prev && prev.state === next.state && prev.reason === next.reason) continue;
        byHandle.set(e.handle, next);
        changed = true;
      }
      if (!changed) return;
      try {
        await store.compareAndSet("answer", answerId, cur.version, {
          ...cur,
          freshness: [...byHandle.values()],
          version: cur.version + 1,
        });
        return;
      } catch (e) {
        if (isPortError(e, "VersionConflict")) continue;
        return;
      }
    }
  } catch {
    // The viewer's answer does not depend on this write.
  }
};
