// Memory port (spec 179 D1, ADR-0134). Short notes the assistant proposes and an operator accepts.
// A note is `pending` until an operator accepts it, `accepted` while it may be read back, and
// `expired` once its expiry has passed. A dropped note is deleted. `search` and `currentVersion`
// speak only of accepted notes: pending, dropped and expired notes are never read into a prompt.
//
// Every change takes who made it (`by`, an operator or system key, never a note body) and when
// (`at`), so an adapter can word its history and date its undo window without a clock of its own.
import type {
  MemoryDraft,
  MemoryNote,
  MemoryProvenance,
  MemoryState,
} from "@infra-plane/contracts";

export type {
  MemoryDraft,
  MemoryNote,
  MemoryProvenance,
  MemoryState,
} from "@infra-plane/contracts";
export { memoryNoteSchema } from "@infra-plane/contracts";

export interface MemoryActing {
  /** The acting actor's key (`operator:<id>`, `system`); goes in history, never a note body. */
  readonly by: string;
  readonly at: Date;
}

export interface MemoryProposal extends MemoryActing {
  readonly draft: MemoryDraft;
  readonly provenance: MemoryProvenance;
}

export interface MemoryGuarded extends MemoryActing {
  /** The version the caller read; a different current version is `VersionConflict`. */
  readonly expectedVersion: number;
}

export interface MemoryAcceptOptions extends MemoryGuarded {
  /** When the accepted note expires. */
  readonly expiresAt: Date;
}

/** The result of a change: the note after it (null after a drop) and how to take it back. */
export interface MemoryChangeResult {
  readonly id: string;
  readonly note: MemoryNote | null;
  /** Opaque; pass to `undo` within the undo window. Null for a renewal, which is not undone. */
  readonly undoToken: string | null;
}

export interface MemoryListOptions {
  readonly state: MemoryState;
  readonly limit?: number;
  readonly cursor?: string;
}

export interface MemoryPage {
  readonly items: readonly MemoryNote[];
  readonly nextCursor: string | null;
}

export interface MemoryCapabilities {
  /** The adapter id, `git` or `fake`. */
  readonly adapter: string;
}

export interface MemoryPort {
  capabilities(): MemoryCapabilities;
  /** Writes a pending note with version 1. */
  propose(input: MemoryProposal): Promise<MemoryNote>;
  /** Any state; null when there is no such note (a dropped note is gone). */
  get(id: string): Promise<MemoryNote | null>;
  /** Newest first. */
  list(opts: MemoryListOptions): Promise<MemoryPage>;
  /** pending -> accepted. `NotFound`, `Conflict` (not pending) or `VersionConflict`. */
  accept(id: string, opts: MemoryAcceptOptions): Promise<MemoryChangeResult>;
  /** Deletes a pending note. Same errors as `accept`. */
  drop(id: string, opts: MemoryGuarded): Promise<MemoryChangeResult>;
  /** accepted -> accepted with a new expiry. */
  renew(id: string, opts: MemoryAcceptOptions): Promise<MemoryChangeResult>;
  /**
   * Takes back the change the token names: an accept goes back to pending, a drop is restored as
   * pending. `Conflict` when the note moved on since, `Invalid` when the token is not for it or the
   * undo window (`windowMs`) has passed.
   */
  undo(
    id: string,
    token: string,
    opts: MemoryActing & { readonly windowMs: number },
  ): Promise<MemoryNote>;
  /** Moves accepted notes whose expiry is at or before `now` to expired; returns their ids. */
  expire(now: Date, by: string): Promise<readonly string[]>;
  /** Accepted notes only, best match first. A query with no terms returns nothing. */
  search(query: string, limit: number): Promise<readonly MemoryNote[]>;
  /** The version of an accepted note; null for a note that is not accepted or does not exist. */
  currentVersion(id: string): Promise<number | null>;
  /** Counts per state, for Settings. */
  counts(): Promise<Readonly<Record<MemoryState, number>>>;
  /** The newest history entry, for Settings; null when the adapter keeps none. */
  lastChange(): Promise<{
    readonly id: string;
    readonly at: string;
    readonly subject: string;
  } | null>;
}
