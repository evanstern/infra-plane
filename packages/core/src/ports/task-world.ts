// Task-world port (spec 170 D3): the isolated world one trial of a task case runs in. Core sees
// only this port; the app builds worlds from `store-memory` and the demo fakes, and refuses to
// build one over a real adapter, the real record store or the real audit chain. A world is built
// for one trial and closed after it, so no state is shared across trials.
import type { EvalJson, Plant, TranscriptRow } from "@infra-plane/contracts";
import type { Actor } from "../domain/audit.js";

/** A plan of the world, as the scripted approver reads it (spec 174 D4). */
export interface WorldPlan {
  readonly id: string;
  /** The plan's action name, for example `vm.reboot`. */
  readonly kind: string;
  readonly target: Readonly<Record<string, unknown>>;
  readonly status: string;
}

export interface TaskWorld {
  /**
   * Gives the assistant the operator's message and waits for its turn to end, tool calls
   * included. Rejects when the turn could not run (no model, a failed turn); a turn that
   * answers or abstains resolves. Every call of one world continues the same conversation
   * (spec 174 D3).
   */
  ask(prompt: string, actor: Actor): Promise<void>;
  /**
   * The plans of the world, oldest first. A world that cannot show them leaves this out, and a
   * case that waits for a plan or has an approver then fails with `unsupported`.
   */
  plans?(): Promise<readonly WorldPlan[]>;
  /**
   * Decides a pending plan as `approver`, through the gate: approve goes on to apply the plan, so
   * the fakes' end state changes; reject only records the decision. Rejects when the gate refuses.
   */
  decide?(planId: string, decision: "approve" | "reject", approver: Actor): Promise<void>;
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

/** What a trial adds to its world when it is built (spec 174 D1). */
export interface TaskWorldCreateOptions {
  /**
   * Poisoned text to plant in the world's fakes: a document's text, a tool's fake result or the
   * demo MCP server's reply. Rejects when a plant names something the world does not have.
   */
  readonly plants?: readonly Plant[];
}

export interface TaskWorldFactory {
  /** A fresh world seeded from the named fixture. Rejects for an unknown fixture or plant target. */
  create(fixture: string, options?: TaskWorldCreateOptions): Promise<TaskWorld>;
}
