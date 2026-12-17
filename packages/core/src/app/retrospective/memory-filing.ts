// The retrospective's seam to the memory wiki (spec 185 D3, D4). The runner may only file a
// pending note, look a note up and list the finding keys notes already carry; the service may only
// accept or drop the note a proposal names, as the operator's own act. Nothing in the miner or the
// runner is given `accept`: the runner's dependency type does not have it.
import type { MemoryNote, MemoryReview } from "@infra-plane/contracts";
import type { Actor } from "../../domain/audit.js";
import { isPortError } from "../../ports/errors.js";
import type { MemoryPort } from "../../ports/memory.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import type { MemoryActionResult, MemoryProposeContext, MemoryService } from "../memory/service.js";
import type { RetroProposal, RetroRunRecord } from "./record.js";

/** The tag that carries a finding's key on its note, for de-dup (spec 185 D4). */
export const RETRO_KEY_TAG = "retro-key:";

/** What the runner may do with memory: file a pending note, read, and list keys. No accept. */
export interface RetroMemoryFiler {
  propose(
    actor: Actor,
    draft: { readonly title: string; readonly body: string; readonly tags: readonly string[] },
    ctx: MemoryProposeContext,
  ): Promise<{ note: MemoryNote; review: MemoryReview }>;
  /** Any state; null when there is no such note (a dropped note is gone). */
  get(id: string): Promise<MemoryNote | null>;
  /** The `retro-key:` keys carried by accepted and pending notes. */
  taggedKeys(): Promise<ReadonlySet<string>>;
}

/** What the service may do for a memory-note proposal: the note's own Accept and Drop. */
export interface RetroMemoryDecider {
  get(id: string): Promise<MemoryNote | null>;
  accept(
    actor: Actor,
    id: string,
    opts: { expectedVersion: number; opened?: boolean },
  ): Promise<MemoryActionResult>;
  drop(actor: Actor, id: string, opts: { expectedVersion: number }): Promise<MemoryActionResult>;
}

export type RetroMemory = RetroMemoryFiler & RetroMemoryDecider;

const PAGE = 200;
const MAX_PAGES = 50;

/** Wires the seam over the memory service (propose, accept, drop) and the port (reads). */
export const createRetroMemory = (d: {
  readonly service: Pick<MemoryService, "propose" | "accept" | "drop">;
  readonly port: Pick<MemoryPort, "get" | "list">;
}): RetroMemory => ({
  propose: (actor, draft, ctx) =>
    d.service.propose(actor, { title: draft.title, body: draft.body, tags: [...draft.tags] }, ctx),
  get: (id) => d.port.get(id),
  accept: (actor, id, o) => d.service.accept(actor, id, o),
  drop: (actor, id, o) => d.service.drop(actor, id, o),
  async taggedKeys() {
    const keys = new Set<string>();
    for (const state of ["pending", "accepted"] as const) {
      let cursor: string | undefined;
      for (let i = 0; i < MAX_PAGES; i++) {
        const page = await d.port.list({ state, limit: PAGE, ...(cursor ? { cursor } : {}) });
        for (const n of page.items) {
          for (const t of n.tags) {
            if (t.startsWith(RETRO_KEY_TAG)) keys.add(t.slice(RETRO_KEY_TAG.length));
          }
        }
        if (page.nextCursor === null) break;
        cursor = page.nextCursor;
      }
    }
    return keys;
  },
});

/** The `retro-key:` key a memory-note proposal's tags carry; null for any other proposal. */
export const retroKeyOf = (action: {
  readonly kind: string;
  readonly tags?: readonly string[];
}): string | null => {
  if (action.kind !== "memory-note") return null;
  const t = action.tags?.find((x) => x.startsWith(RETRO_KEY_TAG));
  return t === undefined ? null : t.slice(RETRO_KEY_TAG.length);
};

/**
 * What a memory-note proposal's state is when read from its note (spec 185 D3): a pending note is
 * open, an accepted or expired one accepted, and a note that is gone (dropped) dismissed. Returns
 * the changes to make to the stored proposal, or null when it already agrees.
 */
export const noteStatePatch = (
  p: RetroProposal,
  note: MemoryNote | null,
  now: Date,
): Partial<RetroProposal> | null => {
  if (p.action.kind !== "memory-note" || p.resultId === null) return null;
  if (note !== null && note.state === "pending") {
    return p.state === "open"
      ? null
      : { state: "open", decidedAt: null, decidedBy: null, evidenceAtDecision: null };
  }
  if (note !== null) {
    return p.state === "accepted"
      ? null
      : {
          state: "accepted",
          decidedAt: note.acceptedAt ?? now.toISOString(),
          decidedBy: note.acceptedBy ?? null,
          evidenceAtDecision: p.evidence.length,
        };
  }
  return p.state === "dismissed"
    ? null
    : {
        state: "dismissed",
        decidedAt: now.toISOString(),
        decidedBy: null,
        evidenceAtDecision: p.evidence.length,
      };
};

/**
 * Brings the memory-note proposals of `runs` in line with their notes and stores what changed, so a
 * note decided on the memory page (or undone) shows in both places. A decision seen here for the
 * first time is dated now, which only ever makes the 90 day de-dup hold slightly longer.
 */
export const syncMemoryStates = async (
  d: {
    readonly store: RecordStorePort;
    readonly clock: () => Date;
    readonly memory: Pick<RetroMemoryFiler, "get">;
  },
  runs: readonly RetroRunRecord[],
): Promise<RetroRunRecord[]> => {
  const out: RetroRunRecord[] = [];
  for (const run of runs) {
    let changed = false;
    const proposals: RetroProposal[] = [];
    for (const p of run.proposals) {
      let next = p;
      if (p.action.kind === "memory-note" && p.resultId !== null) {
        try {
          const patch = noteStatePatch(p, await d.memory.get(p.resultId), d.clock());
          if (patch) {
            next = { ...p, ...patch };
            changed = true;
          }
        } catch {
          // A note that cannot be read leaves the proposal as it was.
        }
      }
      proposals.push(next);
    }
    if (!changed) {
      out.push(run);
      continue;
    }
    const updated: RetroRunRecord = {
      ...run,
      version: run.version + 1,
      updatedAt: d.clock().toISOString(),
      proposals,
    };
    try {
      await d.store.compareAndSet("retro-run", run.id, run.version, updated);
      out.push(updated);
    } catch (err) {
      if (!isPortError(err, "VersionConflict")) throw err;
      out.push({ ...run, proposals });
    }
  }
  return out;
};
