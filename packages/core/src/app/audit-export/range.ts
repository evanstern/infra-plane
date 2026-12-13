// Reading audit rows for export (ADR-0111): a range for a download, or the rows past the push
// cursor. Rows come newest first from the store (a createdAt range plus exact-match filters, as
// the Audit page does); this collects them, applies a seq range, and returns them in seq order.
// A seq bound is turned into a time bound by one exact-match lookup, so no scan is needed.
import type { AuditEntry } from "../../domain/audit.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import { type AuditFilter, queryAudit } from "../audit-service.js";

const PAGE = 500;
/** Pages read at most in one call: a bound on one export, 100 times the largest download. */
const MAX_PAGES = 2000;

export interface AuditRange {
  readonly filter?: AuditFilter;
  /** Only rows with seq at or above this. */
  readonly fromSeq?: number;
  /** Only rows with seq at or below this. */
  readonly toSeq?: number;
  /** Only rows with seq above this (the push cursor). */
  readonly afterSeq?: number;
}

export interface AuditRangeResult {
  /** Seq order, oldest first. */
  readonly entries: AuditEntry[];
  /** True when more rows matched than `limit`; the oldest were left out. */
  readonly truncated: boolean;
  /** The seq just below the oldest row returned, to continue a truncated export; else null. */
  readonly nextToSeq: number | null;
}

const rowOfSeq = async (store: RecordStorePort, seq: number): Promise<AuditEntry | null> => {
  const res = await store.query<AuditEntry>("audit", { where: { seq } }, { limit: 1 });
  return res.items[0] ?? null;
};

const atOf = (e: AuditEntry): Date => (e.at instanceof Date ? e.at : new Date(e.at));

/** Matching rows in seq order. With more than `limit` matches, the newest `limit` are returned. */
export const readAuditRange = async (
  store: RecordStorePort,
  range: AuditRange,
  limit: number,
): Promise<AuditRangeResult> => {
  const filter: { -readonly [K in keyof AuditFilter]: AuditFilter[K] } = { ...range.filter };
  const minSeq = Math.max(
    range.fromSeq ?? 0,
    range.afterSeq === undefined ? 0 : range.afterSeq + 1,
  );
  const maxSeq = range.toSeq ?? Number.POSITIVE_INFINITY;
  if (minSeq > 0) {
    const row = await rowOfSeq(store, minSeq);
    if (row === null) {
      // Past the newest row: nothing to read. (A hole in the chain is not expected; the seq
      // filter below still applies, only without a time bound.)
      const head = await queryAudit(store, {}, { limit: 1 });
      const newest = head.items[0];
      if (!newest || newest.seq < minSeq) return { entries: [], truncated: false, nextToSeq: null };
    } else {
      const at = atOf(row);
      if (!filter.from || filter.from < at) filter.from = at;
    }
  }
  if (Number.isFinite(maxSeq)) {
    const row = await rowOfSeq(store, maxSeq);
    if (row !== null) {
      const at = atOf(row);
      if (!filter.to || filter.to > at) filter.to = at;
    }
  }
  const out: AuditEntry[] = [];
  let truncated = false;
  let cursor: string | undefined;
  for (let i = 0; i < MAX_PAGES && !truncated; i++) {
    const page = await queryAudit(store, filter, { limit: PAGE, ...(cursor ? { cursor } : {}) });
    for (const e of page.items) {
      if (e.seq < minSeq || e.seq > maxSeq) continue;
      if (out.length >= limit) {
        truncated = true;
        break;
      }
      out.push(e);
    }
    if (!page.nextCursor) break;
    cursor = page.nextCursor;
  }
  out.sort((a, b) => a.seq - b.seq);
  const oldest = out[0];
  return {
    entries: out,
    truncated,
    nextToSeq: truncated && oldest ? oldest.seq - 1 : null,
  };
};
