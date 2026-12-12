// Agent-runtime port (ADR-0008, spec 052): a long-running agent task in A2A vocabulary. Hermes is
// the first real adapter; the fake serves CI and the demo. Not the workload-runtime port: that one
// reports what runs on a host, this one runs an agent. Adapters throw only PortError with codes
// Unreachable | NotFound | Forbidden | Conflict | Invalid | Unsupported. Approvals are not modelled
// here: writes are gated at infra-plane's tools (ADR-0009); the port needs only `input-required`
// and `resume`. An adapter's own API key is its configuration, never part of this contract.

export type AgentRunState =
  | "submitted"
  | "working"
  | "input-required"
  | "completed"
  | "failed"
  | "canceled";

const FINAL: readonly AgentRunState[] = ["completed", "failed", "canceled"];
export const isAgentRunFinal = (state: AgentRunState): boolean => FINAL.includes(state);

/** What a run is about: opaque references such as `vm:101`. */
export interface AgentRunContext {
  readonly contextIds: readonly string[];
}

/** Run progress, a closed union. `seq` is the adapter's cursor, increasing within one run. */
export type AgentRunEvent = { readonly seq: number; readonly at: Date } & (
  | { readonly type: "status"; readonly state: AgentRunState }
  | { readonly type: "message"; readonly text: string }
  | {
      readonly type: "tool.started";
      readonly name: string;
      readonly arguments: Readonly<Record<string, unknown>>;
    }
  | {
      readonly type: "tool.completed";
      readonly name: string;
      readonly arguments: Readonly<Record<string, unknown>>;
      readonly summary: string;
    }
  | { readonly type: "plan.proposed"; readonly planId: string }
  | { readonly type: "error"; readonly message: string }
);

export interface AgentRunStatus {
  /** The runtime's own id for the run. */
  readonly ref: string;
  readonly state: AgentRunState;
  /** The final message once the run has finished or paused with one. */
  readonly result: string | null;
}

export interface AgentEventBatch {
  readonly events: readonly AgentRunEvent[];
  /** Pass as `after` to read only what follows this batch. */
  readonly cursor: number;
}

export interface AgentRuntimeCapabilities {
  /** Events arrive as a stream the adapter buffers, rather than by polling. */
  readonly stream: boolean;
  readonly cancel: boolean;
  readonly resume: boolean;
}

export interface AgentRuntimePort {
  /** "hermes" | "fake" | later "openclaw", "paperclip". */
  readonly kind: string;
  /** Idempotent on `idempotencyKey`: a replay returns the same run. */
  submit(task: string, context: AgentRunContext, idempotencyKey: string): Promise<AgentRunStatus>;
  /** Throws NotFound for an unknown ref. */
  get(runRef: string): Promise<AgentRunStatus>;
  /** Events after the cursor (all of them when absent), in order. Throws NotFound. */
  events(runRef: string, after?: number): Promise<AgentEventBatch>;
  /** Stops the run; a finished run is left as it is. Throws NotFound. */
  cancel(runRef: string): Promise<AgentRunStatus>;
  /** Continues a run paused in input-required; Conflict otherwise. */
  resume(runRef: string, message: string): Promise<AgentRunStatus>;
  capabilities(): AgentRuntimeCapabilities;
}
