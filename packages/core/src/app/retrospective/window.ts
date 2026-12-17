// Reading and verifying a window of audit rows (spec 177 D3). The rows with seq after the last
// verified one, no older than the window, are read through the record store; each row's hash is
// recomputed and checked against the chain as it is read. A row that does not verify stops the
// run: nothing is proposed from a log that has been altered.
import { type AuditEntry, computeHash, GENESIS_HASH } from "../../domain/audit.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import type { AuditWindow } from "./types.js";

const PAGE = 200;
const MAX_PAGES = 500;
const DAY_MS = 86_400_000;

export type WindowRead =
  | { readonly ok: true; readonly window: AuditWindow | null }
  | { readonly ok: false; readonly seq: number; readonly reason: string };

export interface WindowAnchor {
  readonly seq: number;
  readonly hash: string;
}

const selfHash = (e: AuditEntry): string => {
  const { hash: _hash, ...rest } = e;
  return computeHash(rest);
};

/**
 * Reads the rows after `anchor` (all of them from the window start when null) up to `now`.
 * Returns `window: null` when there are none. `anchor` is the last row an earlier run verified.
 */
export const readAuditWindow = async (
  store: RecordStorePort,
  opts: { readonly anchor: WindowAnchor | null; readonly now: Date; readonly windowDays: number },
): Promise<WindowRead> => {
  const from = new Date(opts.now.getTime() - opts.windowDays * DAY_MS);
  const all: AuditEntry[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < MAX_PAGES; i++) {
    const page = await store.query<AuditEntry>(
      "audit",
      { from, to: opts.now },
      { limit: PAGE, ...(cursor !== undefined ? { cursor } : {}) },
    );
    all.push(...page.items);
    if (page.nextCursor === null) break;
    cursor = page.nextCursor;
  }
  const afterSeq = opts.anchor?.seq ?? -1;
  const rows = all.filter((r) => r.seq > afterSeq).sort((a, b) => a.seq - b.seq);
  const first = rows[0];
  if (first === undefined) return { ok: true, window: null };

  // The row just before the first one we read: its hash is what the first row must chain to.
  let prevHash: string;
  if (first.seq === 0) {
    prevHash = GENESIS_HASH;
  } else {
    const prev = (
      await store.query<AuditEntry>("audit", { where: { seq: first.seq - 1 } }, { limit: 1 })
    ).items[0];
    if (!prev) {
      return { ok: false, seq: first.seq, reason: `the row before seq ${first.seq} is missing` };
    }
    if (selfHash(prev) !== prev.hash) {
      return { ok: false, seq: prev.seq, reason: `hash at seq ${prev.seq} does not match content` };
    }
    prevHash = prev.hash;
  }
  if (opts.anchor && first.seq - 1 === opts.anchor.seq && prevHash !== opts.anchor.hash) {
    return {
      ok: false,
      seq: opts.anchor.seq,
      reason: `the row at seq ${opts.anchor.seq} no longer has the hash an earlier run verified`,
    };
  }

  let expected = first.seq;
  for (const row of rows) {
    if (row.seq !== expected) {
      return { ok: false, seq: expected, reason: `expected seq ${expected}, found ${row.seq}` };
    }
    if (row.prevHash !== prevHash) {
      return { ok: false, seq: row.seq, reason: `prevHash at seq ${row.seq} breaks the chain` };
    }
    if (selfHash(row) !== row.hash) {
      return { ok: false, seq: row.seq, reason: `hash at seq ${row.seq} does not match content` };
    }
    prevHash = row.hash;
    expected += 1;
  }
  const last = rows[rows.length - 1] as AuditEntry;
  return {
    ok: true,
    window: { rows, fromSeq: first.seq, toSeq: last.seq, from, to: opts.now },
  };
};
