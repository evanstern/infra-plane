// IaC-runner port (spec 073, ADR-0061; plan and apply added by spec 076, ADR-0064): reads what an
// infrastructure-as-code tool says about the real world against its recorded state, and, for a
// runner that declares the capability, plans and applies a change.
//
// Read side: `checkDrift` never applies. Write side: `speculativePlan` (a plan of the workspace
// with overlay files, in a temp copy; never touches the checkout or the state lock), `plan` (a
// saved plan of the checkout), `apply` (runs a saved plan exactly) and `revision` are optional
// methods behind `describe().capabilities`. Only the gate's `iac.apply` action reaches `apply`;
// nothing here is called by a read path. A saved plan can hold secrets: the adapter keeps it in a
// private temp location, never returns its content, and deletes it after apply, `discard` or expiry.
//
// A runner serves the IaC workspaces its configuration names. `checkDrift` runs the tool's
// refresh-only plan in one workspace and returns what differs, as names only: a resource address,
// an action and attribute NAMES. It never returns, logs or stores an attribute value; an attribute
// the plan marks sensitive is named `(sensitive)`.
//
// Errors. A check that ran and could not finish (the binary is missing, the deadline passed, the
// tool exited with an error, its output could not be read) is a result with `state: "failed"` and
// an error word, never a throw, so one bad workspace never stops a run. Adapters throw PortError:
// `NotFound` (no such workspace), `Unreachable` (the deadline had already passed), `Invalid` (a bad
// config).
import type {
  IacChangeAction,
  IacErrorWord,
  IacPlanChange,
  IacPlanCounts,
  IacPlanSummary,
  IacResourceDrift,
  IacRunErrorWord,
  IacWorkspaceFinding,
  IacWorkspaceInfo,
  IacWorkspaceState,
} from "@infra-plane/contracts";

export {
  IAC_ERROR_WORDS,
  IAC_RUN_ERROR_WORDS,
  IAC_SENSITIVE_ATTRIBUTE,
  summarizeIacChanges,
} from "@infra-plane/contracts";
export type {
  IacChangeAction,
  IacErrorWord,
  IacPlanChange,
  IacPlanCounts,
  IacPlanSummary,
  IacResourceDrift,
  IacRunErrorWord,
  IacWorkspaceFinding,
  IacWorkspaceInfo,
  IacWorkspaceState,
};

/** The runner kinds the first release ships; later adapters add their own. */
export type IacRunnerKind = "terraform" | "fake" | (string & {});

/** What a runner can do beyond reading drift. Absent on a description reads as all false. */
export interface IacRunnerCapabilities {
  /** `speculativePlan`, `plan` and `discard`. */
  readonly plan: boolean;
  /** `apply`. */
  readonly apply: boolean;
  /** `revision`. */
  readonly revision: boolean;
}

/** A file overlaid on a workspace for a speculative plan: a path relative to the workspace root. */
export interface IacOverlayFile {
  readonly path: string;
  readonly content: string;
}

/** The result of a speculative plan: a summary, or the one word that says why it failed. */
export type IacSpeculativeResult =
  | { readonly state: "planned"; readonly summary: IacPlanSummary }
  | { readonly state: "failed"; readonly errorWord: IacRunErrorWord };

/** An opaque reference to a saved plan the adapter holds. It carries no plan content. */
export interface IacPlanHandle {
  readonly id: string;
  readonly workspace: string;
  /** SHA-256 of the saved plan file. */
  readonly hash: string;
  /** When the adapter deletes the saved plan if nobody applied or discarded it. */
  readonly expiresAt: Date;
}

export type IacPlanResult =
  | {
      readonly state: "planned";
      readonly handle: IacPlanHandle;
      readonly summary: IacPlanSummary;
      /** The checkout's revision when the runner can say; null otherwise. */
      readonly revision: string | null;
    }
  | { readonly state: "failed"; readonly errorWord: IacRunErrorWord };

/** One progress event of an apply: names and counts, never a value. */
export interface IacProgressEvent {
  readonly kind: "start" | "complete" | "error" | "summary";
  readonly addr?: string;
  readonly action?: IacChangeAction;
  readonly counts?: IacPlanCounts;
}

export type IacApplyResult =
  | {
      readonly state: "applied";
      readonly counts: IacPlanCounts;
      /** The resources the tool applied, with the action done. */
      readonly addresses: readonly IacPlanChange[];
      readonly durationMs: number;
    }
  | {
      readonly state: "failed";
      readonly errorWord: IacRunErrorWord;
      readonly counts: IacPlanCounts;
      readonly addresses: readonly IacPlanChange[];
      readonly durationMs: number;
    };

/**
 * Where the checkout is. `head` is null when the workspace is not a checkout. `containsSince` says
 * whether `head` is `since` or a descendant of it; null when `since` was not asked or is unknown.
 */
export interface IacRevision {
  readonly head: string | null;
  readonly containsSince: boolean | null;
}

export interface IacRunnerDescription {
  /** The runner id from configuration. */
  readonly id: string;
  readonly kind: IacRunnerKind;
  /** Every workspace the runner serves, by id. */
  readonly workspaces: readonly IacWorkspaceInfo[];
  readonly capabilities?: IacRunnerCapabilities;
}

export interface IacRunnerPort {
  describe(): IacRunnerDescription;
  /**
   * Runs a refresh-only plan in one workspace and says what differs. The finding's `id` is the
   * workspace id. A past `deadline` throws `Unreachable`; one that passes mid-run ends the run (the
   * process group is killed) with `state: "failed"` and `errorWord: "timeout"`. An unknown
   * workspace throws `NotFound`.
   */
  checkDrift(workspace: string, deadline: Date): Promise<IacWorkspaceFinding>;
  /**
   * Present when `capabilities.plan`. Plans the workspace with the overlay files added in a temp
   * copy; the checkout and the state lock are not touched. A failure is a result with an error
   * word; an unknown workspace throws `NotFound`, a past deadline `Unreachable`, an overlay path
   * outside the workspace `Invalid`.
   */
  speculativePlan?(
    workspace: string,
    overlay: readonly IacOverlayFile[],
    deadline: Date,
  ): Promise<IacSpeculativeResult>;
  /**
   * Present when `capabilities.plan`. Saves a plan of the checkout as it is now and returns its
   * handle, summary, hash and the checkout's revision.
   */
  plan?(workspace: string, deadline: Date): Promise<IacPlanResult>;
  /** Present when `capabilities.plan`. Deletes a saved plan; unknown handles are ignored. */
  discard?(handle: IacPlanHandle): Promise<void>;
  /**
   * Present when `capabilities.apply`. Runs the saved plan exactly, then deletes it. A plan the
   * tool calls stale ends `failed` with `stale`; an unknown or expired handle is `stale` too. A
   * deadline that passes ends the run (process group killed) with `timeout`.
   */
  apply?(
    handle: IacPlanHandle,
    deadline: Date,
    onProgress?: (event: IacProgressEvent) => void,
  ): Promise<IacApplyResult>;
  /**
   * Present when `capabilities.revision`. The checkout's HEAD, and when `since` is given, whether
   * HEAD is `since` or contains it.
   */
  revision?(workspace: string, since?: string): Promise<IacRevision>;
}
