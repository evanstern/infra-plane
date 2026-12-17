// Sessions and the repeated-sequence detector for the runbook-drafts miner (spec 183 D2, D3).
// Everything here is pure: rows in, sequences out. A sequence is the ordered list of operation ids
// with argument shapes (argument names and target kind, never values), so the same steps on
// different VMs are one sequence.
import { createHash } from "node:crypto";

/** One operation of a session, as the detector sees it. */
export interface SeqOp {
  readonly op: string;
  /** Argument names (sorted) and target kind; never a value. */
  readonly shape: string;
  /** True for a change; false for a read. */
  readonly change: boolean;
}

/** An audit row reduced to what sessions need. */
export interface SessionRow extends SeqOp {
  readonly seq: number;
  readonly atMs: number;
  /** The operator's actor key; sessions are per operator. */
  readonly actor: string;
}

export const MAX_SEQUENCE_LEN = 8;

const MIN_MS = 60_000;

/**
 * Groups rows (any order of operators, oldest first within each) into sessions per operator. A gap
 * over `gapMin` minutes between two of an operator's rows starts a new session. Reads are kept only
 * between two changes: leading and trailing reads of a session are dropped, and a session with
 * no change at all is dropped.
 */
export const buildSessions = (
  rows: readonly SessionRow[],
  gapMin: number,
): readonly (readonly SessionRow[])[] => {
  const byActor = new Map<string, SessionRow[]>();
  for (const r of rows) {
    const list = byActor.get(r.actor);
    if (list) list.push(r);
    else byActor.set(r.actor, [r]);
  }
  const sessions: SessionRow[][] = [];
  for (const list of byActor.values()) {
    let cur: SessionRow[] = [];
    let last = Number.NEGATIVE_INFINITY;
    for (const r of [...list].sort((a, b) => a.seq - b.seq)) {
      if (cur.length > 0 && r.atMs - last > gapMin * MIN_MS) {
        sessions.push(cur);
        cur = [];
      }
      cur.push(r);
      last = r.atMs;
    }
    if (cur.length > 0) sessions.push(cur);
  }
  const trimmed: SessionRow[][] = [];
  for (const s of sessions) {
    const first = s.findIndex((r) => r.change);
    if (first === -1) continue;
    let end = s.length - 1;
    while (end > first && !(s[end] as SessionRow).change) end--;
    trimmed.push(s.slice(first, end + 1));
  }
  return trimmed.sort((a, b) => (a[0]?.seq ?? 0) - (b[0]?.seq ?? 0));
};

export interface DetectorOptions {
  readonly minLen: number;
  readonly minCount: number;
  /** Defaults to 8. */
  readonly maxLen?: number;
}

export interface SequenceOccurrence {
  readonly session: number;
  /** Index of the first op in the session. */
  readonly start: number;
}

export interface RepeatedSequence {
  /** The operation ids, in order. */
  readonly ops: readonly string[];
  /** Stable hash of the sequence (ids and shapes). */
  readonly key: string;
  /** Distinct sessions it occurs in, after longer sequences took their steps. */
  readonly count: number;
  readonly occurrences: readonly SequenceOccurrence[];
}

const signatureOf = (xs: readonly SeqOp[]): string =>
  xs.map((x) => `${x.op}|${x.shape}`).join("\n");

export const sequenceKey = (xs: readonly SeqOp[]): string =>
  createHash("sha256").update(signatureOf(xs)).digest("hex").slice(0, 16);

/**
 * Finds contiguous sequences of `minLen`..`maxLen` operations that occur in at least `minCount`
 * distinct sessions, containing at least one change. It keeps the longest non-overlapping ones:
 * longer first, then more frequent. A shorter sequence is counted only on the steps no longer
 * sequence has taken, so a 3-step sequence inside an accepted 4-step one is not proposed again
 * unless it repeats elsewhere.
 */
export const findRepeatedSequences = (
  sessions: readonly (readonly SeqOp[])[],
  opts: DetectorOptions,
): RepeatedSequence[] => {
  const maxLen = Math.min(opts.maxLen ?? MAX_SEQUENCE_LEN, MAX_SEQUENCE_LEN);
  const candidates = new Map<
    string,
    { len: number; ops: string[]; at: SequenceOccurrence[]; sessions: Set<number> }
  >();
  for (let len = opts.minLen; len <= maxLen; len++) {
    for (const [si, s] of sessions.entries()) {
      for (let start = 0; start + len <= s.length; start++) {
        const slice = s.slice(start, start + len);
        if (!slice.some((x) => x.change)) continue;
        const sig = signatureOf(slice);
        let c = candidates.get(sig);
        if (!c) {
          c = { len, ops: slice.map((x) => x.op), at: [], sessions: new Set() };
          candidates.set(sig, c);
        }
        c.at.push({ session: si, start });
        c.sessions.add(si);
      }
    }
  }
  const ordered = [...candidates.entries()]
    .filter(([, c]) => c.sessions.size >= opts.minCount)
    .sort(
      (a, b) =>
        b[1].len - a[1].len || b[1].sessions.size - a[1].sessions.size || a[0].localeCompare(b[0]),
    );

  const claimed = sessions.map(() => new Set<number>());
  const out: RepeatedSequence[] = [];
  for (const [, c] of ordered) {
    const kept: SequenceOccurrence[] = [];
    for (const o of [...c.at].sort((a, b) => a.session - b.session || a.start - b.start)) {
      const taken = claimed[o.session] as Set<number>;
      let free = true;
      for (let i = o.start; i < o.start + c.len; i++) if (taken.has(i)) free = false;
      if (!free) continue;
      kept.push(o);
      for (let i = o.start; i < o.start + c.len; i++) taken.add(i);
    }
    const distinct = new Set(kept.map((o) => o.session)).size;
    if (distinct < opts.minCount) {
      // Give the steps back: this sequence is not proposed.
      for (const o of kept) {
        const taken = claimed[o.session] as Set<number>;
        for (let i = o.start; i < o.start + c.len; i++) taken.delete(i);
      }
      continue;
    }
    const first = kept[0] as SequenceOccurrence;
    const slice = (sessions[first.session] as readonly SeqOp[]).slice(
      first.start,
      first.start + c.len,
    );
    out.push({ ops: c.ops, key: sequenceKey(slice), count: distinct, occurrences: kept });
  }
  return out;
};

/**
 * True when `ops` appear, in order, among the cell tools of one existing runbook (not necessarily
 * next to each other). Such a sequence is already written down.
 */
export const coveredBy = (
  ops: readonly string[],
  runbooks: readonly (readonly string[])[],
): boolean =>
  runbooks.some((cells) => {
    let i = 0;
    for (const c of cells) if (i < ops.length && c === ops[i]) i++;
    return i === ops.length;
  });
