// Pure rules of the memory wiki (spec 179): ids, the search both adapters share, and the sentence
// an adapter writes into its history. No I/O.
import { randomBytes } from "node:crypto";
import { MEMORY_ID_RE, type MemoryNote, type MemoryState } from "@infra-plane/contracts";
import { PortError } from "../ports/errors.js";
import type { MemoryAcceptOptions, MemoryProposal } from "../ports/memory.js";

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** A ulid: 48-bit millisecond time then 80 random bits, 26 Crockford base32 characters. */
export const newMemoryId = (
  now: Date = new Date(),
  random: Uint8Array = randomBytes(10),
): string => {
  let t = BigInt(now.getTime());
  let time = "";
  for (let i = 0; i < 10; i++) {
    time = CROCKFORD[Number(t & 31n)] + time;
    t >>= 5n;
  }
  let r = 0n;
  for (const b of random.slice(0, 10)) r = (r << 8n) | BigInt(b);
  let rand = "";
  for (let i = 0; i < 16; i++) {
    rand = CROCKFORD[Number(r & 31n)] + rand;
    r >>= 5n;
  }
  return time + rand;
};

/** Common English words that say nothing about which note a question wants. */
const STOPWORDS: ReadonlySet<string> = new Set(
  (
    "a about after all also an and any are as at be been but by can could did do does for from had has have how " +
    "i if in into is it its just may me more my no not of on one or our out over she should so some than that the " +
    "their them then there these they this to up us was we were what when where which who why will with would " +
    "you your"
  ).split(" "),
);

/**
 * Lower-cased meaningful terms of a query: letters and digits, at least three characters, not a
 * common English stopword, no repeats. A query of only such words has no terms and matches nothing.
 */
export const memoryTerms = (query: string): string[] => {
  const terms = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t));
  return [...new Set(terms)];
};

/** How many of the terms appear in the note's title, tags or body; each term counts once. */
export const memoryMatches = (
  note: Pick<MemoryNote, "title" | "tags" | "body">,
  terms: readonly string[],
): number => {
  const hay = `${note.title}\n${note.tags.join(" ")}\n${note.body}`.toLowerCase();
  return terms.filter((t) => hay.includes(t)).length;
};

/**
 * Accepted notes that match at least one term, ranked by matches then recency (acceptedAt, then
 * id). The same rule for every adapter (D2: no embeddings).
 */
export const rankMemory = (
  notes: readonly MemoryNote[],
  query: string,
  limit: number,
): MemoryNote[] => {
  const terms = memoryTerms(query);
  if (terms.length === 0 || limit <= 0) return [];
  return notes
    .filter((n) => n.state === "accepted")
    .map((n) => ({ n, score: memoryMatches(n, terms) }))
    .filter((x) => x.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        (b.n.acceptedAt ?? "").localeCompare(a.n.acceptedAt ?? "") ||
        (b.n.id < a.n.id ? 1 : b.n.id > a.n.id ? -1 : 0),
    )
    .slice(0, limit)
    .map((x) => x.n);
};

/** Newest first by creation time, then id: the order of `list`. */
export const newestFirst = (
  a: Pick<MemoryNote, "createdAt" | "id">,
  b: Pick<MemoryNote, "createdAt" | "id">,
): number => b.createdAt.localeCompare(a.createdAt) || (b.id < a.id ? 1 : b.id > a.id ? -1 : 0);

/** The window check of an undo: `at` is inside `windowMs` after `changedAt`. */
export const withinUndoWindow = (changedAt: Date, at: Date, windowMs: number): boolean =>
  at.getTime() - changedAt.getTime() < windowMs;

// ---- State changes both adapters share ---------------------------------------------------
// Pure: each takes the note as stored and returns the note after the change, or throws the port
// error the contract names. An adapter reads, calls one of these, then writes and commits.

export const requireMemoryId = (id: string): void => {
  if (!MEMORY_ID_RE.test(id)) throw new PortError("Invalid", "not a memory note id");
};

/** The note after a proposal: pending, version 1, no expiry. */
export const proposedNote = (id: string, p: MemoryProposal): MemoryNote => ({
  id,
  state: "pending",
  title: p.draft.title,
  body: p.draft.body,
  tags: [...p.draft.tags],
  createdAt: p.at.toISOString(),
  expiresAt: null,
  provenance: p.provenance,
  version: 1,
});

/** Checks a note exists, is in `state` and is at `expectedVersion`. */
export const requireNote = (
  note: MemoryNote | null,
  state: MemoryState,
  expectedVersion: number,
): MemoryNote => {
  if (!note) throw new PortError("NotFound", "no such note");
  if (note.state !== state)
    throw new PortError("Conflict", `the note is ${note.state}, not ${state}`);
  if (note.version !== expectedVersion) {
    throw new PortError("VersionConflict", "the note changed since it was read");
  }
  return note;
};

export const acceptedNote = (note: MemoryNote, o: MemoryAcceptOptions): MemoryNote => ({
  ...note,
  state: "accepted",
  acceptedAt: o.at.toISOString(),
  acceptedBy: o.by,
  expiresAt: o.expiresAt.toISOString(),
  version: note.version + 1,
});

export const renewedNote = (note: MemoryNote, o: MemoryAcceptOptions): MemoryNote => ({
  ...note,
  expiresAt: o.expiresAt.toISOString(),
  version: note.version + 1,
});

export const expiredNote = (note: MemoryNote): MemoryNote => ({
  ...note,
  state: "expired",
  version: note.version + 1,
});

/** Undo of an accept: pending again, without the acceptance. */
export const unacceptedNote = (note: MemoryNote): MemoryNote => {
  const { acceptedAt: _a, acceptedBy: _b, ...rest } = note;
  return { ...rest, state: "pending", expiresAt: null, version: note.version + 1 };
};

/** Undo of a drop: the note as it was, pending, one version on. */
export const restoredNote = (before: MemoryNote): MemoryNote => ({
  ...before,
  version: before.version + 1,
});

/** Undo tokens are `<kind>:<version>[:<ref>]`: what was done, the version it left, an adapter ref. */
export type UndoKind = "accept" | "drop";
export const undoToken = (kind: UndoKind, version: number, ref?: string): string =>
  ref === undefined ? `${kind}:${version}` : `${kind}:${version}:${ref}`;

export const parseUndoToken = (
  token: string,
): { kind: UndoKind; version: number; ref: string | null } => {
  const m = /^(accept|drop):(\d{1,9})(?::([A-Za-z0-9._-]{1,80}))?$/.exec(token);
  if (!m?.[1] || !m[2]) throw new PortError("Invalid", "not an undo token");
  return { kind: m[1] as UndoKind, version: Number(m[2]), ref: m[3] ?? null };
};
