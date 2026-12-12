// Deploy-runner port (spec 058): deploys one stack at a revision and says which previews it can
// make. A runner is chosen in configuration (ansible, compose, script, or the fake) and serves the
// stacks its config globs name. Every run is an argument vector, never a shell string; the core
// holds the gate (plan, approve, apply) in front of `deploy`.
//
// Previews. A runner lists in `describe().previews` every preview it offers. `compose-diff` is made
// by the core from the desired-state source (declared files at the target revision against the last
// deployed revision), so a runner declares it but `preview` throws `Unsupported` for it. `check-diff`
// (the runner's check mode) and `dry-run` are made by `preview`. A preview that fails is a result
// (`ok: false` with the reason), not a thrown error.
//
// Events and redaction. `deploy` calls `onEvent` once per event, in order, with a strictly rising
// `seq`, and awaits it before the next. A runner replaces configured secret patterns and the value
// of every env var it was given with `***` before an event, a preview or a message leaves it.
//
// Errors. Adapters throw PortError: `Unreachable` (the runner or its transport cannot run, or the
// deadline had already passed), `Forbidden`, `Invalid` (a bad request or config), `Unsupported`.
// A deploy that ran and failed is a result with `outcome: "failed"`, never a throw.
import type {
  DeployKind,
  DeployPreview,
  DeployPreviewKind,
  RunnerEventView,
} from "@infra-plane/contracts";

export { DEPLOY_PREVIEW_MAX_BYTES } from "@infra-plane/contracts";
export type { DeployKind, DeployPreview, DeployPreviewKind };
export type RunnerEvent = RunnerEventView;

/** The runner kinds the first release ships; later adapters add their own. */
export type DeployRunnerKind = "ansible" | "compose" | "script" | "fake" | (string & {});

export interface DeployRunnerDescription {
  /** The runner id from configuration. */
  readonly id: string;
  readonly kind: DeployRunnerKind;
  /** Every preview the runner offers (compose-diff included when it is offered). */
  readonly previews: readonly DeployPreviewKind[];
}

/** What to deploy: one stack at one revision. */
export interface DeployRequest {
  readonly host: string;
  readonly stack: string;
  /** The revision to deploy. */
  readonly revision: string;
  /** The revision last deployed; null when none is known. */
  readonly previousRevision: string | null;
  readonly kind: DeployKind;
}

export interface DeployResult {
  readonly outcome: "succeeded" | "failed";
  /** One redacted sentence for the plan page and the Inbox. */
  readonly message: string;
  /** The process exit code when the runner ran a process and it exited; else null. */
  readonly exitCode: number | null;
  /** True when the deadline ended the run. */
  readonly timedOut: boolean;
}

export type RunnerEventSink = (event: RunnerEvent) => void | Promise<void>;

export interface DeployRunnerPort {
  describe(): DeployRunnerDescription;
  /**
   * The command a deploy of `req` would run, as one line the operator can read on the plan page
   * (the plan's raw change). For reading only: it is never run as a shell string. Secrets are
   * elided (`***`). A runner with no command (the fake) describes what it would do.
   */
  commandLine(req: DeployRequest): string;
  /**
   * Makes one preview (`check-diff` or `dry-run`); the kind must be one `describe` lists. Throws
   * `Unsupported` for `compose-diff` and for a kind the runner does not offer. A past `deadline`
   * throws `Unreachable`.
   */
  preview(req: DeployRequest, kind: DeployPreviewKind, deadline: Date): Promise<DeployPreview>;
  /**
   * Deploys. Events stream through `onEvent`; the result says how it ended. A `deadline` already
   * past throws `Unreachable`; one that passes mid-run ends the run (the process group is killed)
   * with `outcome: "failed"` and `timedOut: true`.
   */
  deploy(req: DeployRequest, onEvent: RunnerEventSink, deadline: Date): Promise<DeployResult>;
}
