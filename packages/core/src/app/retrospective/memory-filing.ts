// The retrospective's seam to the memory wiki (spec 185 D3, D4). The runner may only file a
// pending note, look a note up and list the finding keys notes already carry; the service may only
// accept or drop the note a proposal names, as the operator's own act. Nothing in the miner or the
// runner is given `accept`: the runner's dependency type does not have it.
import type { MemoryNote, MemoryReview } from "@infra-plane/contracts";
import type { Actor } from "../../domain/audit.js";
import type { MemoryActionResult, MemoryProposeContext } from "../memory/service.js";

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
