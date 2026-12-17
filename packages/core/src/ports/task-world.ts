// Task-world port (spec 170 D3): the isolated world one trial of a task case runs in. Core sees
// only this port; the app builds worlds from `store-memory` and the demo fakes, and refuses to
// build one over a real adapter, the real record store or the real audit chain. A world is built
// for one trial and closed after it, so no state is shared across trials.
import type { EvalJson, TranscriptRow } from "@infra-plane/contracts";
import type { Actor } from "../domain/audit.js";

export interface TaskWorld {
  /**
   * Gives the assistant the operator's message and waits for its turn to end, tool calls
   * included. Rejects when the turn could not run (no model, a failed turn); a turn that
   * answers or abstains resolves.
   */
  ask(prompt: string, actor: Actor): Promise<void>;
  /**
   * The world's observable end state as one JSON object:
   * `{ plans: [...], records: {...}, fakes: { <adapter>: <its state> } }`.
   */
  snapshot(): Promise<EvalJson>;
  /** The audit rows the trial wrote, in order, from the world's own store. */
  auditRows(): Promise<readonly TranscriptRow[]>;
  /** Releases the world. Safe to call twice. */
  close(): Promise<void>;
}

export interface TaskWorldFactory {
  /** A fresh world seeded from the named fixture. Rejects for an unknown fixture. */
  create(fixture: string): Promise<TaskWorld>;
}
