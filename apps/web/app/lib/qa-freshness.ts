// Citation freshness, loaded lazily (spec 007 US3, ADR-0015). One request per answer per page
// session, made the first time a hover card of that answer opens. A failed request is forgotten so
// the next open tries again; the chip shows nothing extra meanwhile and never an error.
import { request } from "./api";

export type CurrentVersion =
  | { known: true; version: string }
  | { known: false; reason: "unsupported" | "gone" | "unreachable" };

export interface FreshnessEntry {
  handle: string;
  source: string;
  /** fresh, stale, unknown (version unknown) or as-of (a live item). */
  state: "fresh" | "stale" | "unknown" | "as-of";
  cited: string;
  current: CurrentVersion;
  /** "as-indexed": versions lag the engine's own indexing. */
  versionBasis: "exact" | "as-indexed" | "live" | null;
}

type ByHandle = ReadonlyMap<string, FreshnessEntry>;

const cache = new Map<string, Promise<ByHandle | null>>();

/** Resolves with the entries by handle, or null when the request failed. Never rejects. */
export function loadFreshness(answerId: string): Promise<ByHandle | null> {
  const hit = cache.get(answerId);
  if (hit) return hit;
  const p = request<FreshnessEntry[]>(
    `/api/qa/answers/${encodeURIComponent(answerId)}/freshness`,
    null,
  ).then(
    (entries) => new Map(entries.map((e) => [e.handle, e])) as ByHandle,
    () => {
      cache.delete(answerId);
      return null;
    },
  );
  cache.set(answerId, p);
  return p;
}

/** For tests. */
export function resetFreshness(): void {
  cache.clear();
}
