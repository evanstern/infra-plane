// Pure rules of the memory wiki (spec 179): ids, the search both adapters share, and the sentence
// an adapter writes into its history. No I/O.
import { randomBytes } from "node:crypto";
import type { MemoryNote } from "@infra-plane/contracts";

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

/** Lower-cased terms of a query: letters and digits, at least two characters, no repeats. */
export const memoryTerms = (query: string): string[] => {
  const terms = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length >= 2);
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
