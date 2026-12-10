// Reciprocal Rank Fusion over each source's ranked hits (research R5, ADR-0007).
// Only ranks are used. Scores from different sources are never compared.
import type { SourceHit } from "../ports/context-source.js";

export const RRF_K = 60;

export interface RankedSource {
  readonly source: string;
  readonly hits: readonly Pick<SourceHit, "id" | "rank">[];
}

export interface FusedHit {
  readonly source: string;
  readonly id: string;
  readonly score: number;
}

/**
 * Fuses ranked lists. An item's score is the sum of 1 / (k + rank) over the lists that hold it.
 * Ties break on the best single rank, then on the order of the input lists, then on the id.
 */
export const fuseRankings = (lists: readonly RankedSource[], k: number = RRF_K): FusedHit[] => {
  interface Acc {
    source: string;
    id: string;
    score: number;
    best: number;
    order: number;
  }
  const acc = new Map<string, Acc>();
  lists.forEach((list, order) => {
    for (const hit of list.hits) {
      const key = `${list.source}\u0000${hit.id}`;
      const cur = acc.get(key);
      const add = 1 / (k + hit.rank);
      if (cur) {
        cur.score += add;
        cur.best = Math.min(cur.best, hit.rank);
      } else {
        acc.set(key, { source: list.source, id: hit.id, score: add, best: hit.rank, order });
      }
    }
  });
  return [...acc.values()]
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.best - b.best ||
        a.order - b.order ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    )
    .map(({ source, id, score }) => ({ source, id, score }));
};
