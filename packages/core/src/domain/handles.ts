// Handle allocation for one turn (data-model.md "Next-turn rules").
//
// Handles are `S<n>`, unique in a conversation and never reused. A turn continues numbering from
// the conversation's lastHandle. Chunks cited in earlier turns are carried first and count
// against the turn budget; when they alone reach the carry cap, the oldest are dropped from the
// prompt, and their numbers stay reserved.

export const TURN_CHUNK_BUDGET = 16;
export const MAX_CARRIED = 12;
/** Chunk slots held for live-state chunks, taken from the room left after carried chunks. */
export const LIVE_RESERVE = 4;

export interface HandleAllocation<C extends { handle: string }, N> {
  /** Carried chunks kept in the prompt, oldest first. */
  readonly carried: readonly C[];
  /** Carried chunks left out of the prompt. Their handles stay reserved. */
  readonly dropped: readonly C[];
  /** New chunks that got a handle, in input order. Chunks over budget are left out. */
  readonly added: readonly (N & { handle: string })[];
  /** New chunks that did not fit the budget, in input order. */
  readonly skipped: readonly N[];
  /** The conversation's lastHandle after this turn. */
  readonly lastHandle: number;
}

const numberOf = (handle: string): number => Number(handle.slice(1));

export const allocateHandles = <C extends { handle: string }, N>(input: {
  lastHandle: number;
  /** Chunks cited in earlier turns and not retracted. */
  carried: readonly C[];
  newChunks: readonly N[];
  budget?: number;
  maxCarried?: number;
  /** Marks live-state chunks; up to LIVE_RESERVE of them are taken first (spec 021). */
  isLive?: (chunk: N) => boolean;
  /**
   * True when a new chunk repeats a carried chunk. Checked against the carried chunks kept in the
   * prompt only; a matching new chunk is removed and uses no slot (spec 021).
   */
  sameAs?: (carried: C, chunk: N) => boolean;
}): HandleAllocation<C, N> => {
  const budget = input.budget ?? TURN_CHUNK_BUDGET;
  const maxCarried = Math.min(input.maxCarried ?? MAX_CARRIED, budget);
  // Oldest first: a lower handle number was supplied earlier.
  const sorted = [...input.carried].sort((a, b) => numberOf(a.handle) - numberOf(b.handle));
  const overflow = Math.max(0, sorted.length - maxCarried);
  const dropped = sorted.slice(0, overflow);
  const carried = sorted.slice(overflow);
  const room = Math.max(0, budget - carried.length);
  const isLive = input.isLive ?? (() => false);
  const sameAs = input.sameAs;
  const newChunks = sameAs
    ? input.newChunks.filter((n) => !carried.some((c) => sameAs(c, n)))
    : input.newChunks;
  // Pick the first `reserve` live chunks, then fill the other slots in rank order.
  const picked = new Set<number>();
  newChunks.forEach((chunk, i) => {
    if (picked.size < Math.min(LIVE_RESERVE, room) && isLive(chunk)) picked.add(i);
  });
  let open = room - picked.size;
  newChunks.forEach((_, i) => {
    if (open > 0 && !picked.has(i)) {
      picked.add(i);
      open -= 1;
    }
  });
  const take = newChunks.filter((_, i) => picked.has(i));
  const skipped = newChunks.filter((_, i) => !picked.has(i));
  let next = input.lastHandle;
  const added = take.map((chunk) => {
    next += 1;
    return { ...chunk, handle: `S${next}` };
  });
  return { carried, dropped, added, skipped, lastHandle: next };
};
