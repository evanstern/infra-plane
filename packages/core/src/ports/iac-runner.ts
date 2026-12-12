// IaC-runner port (spec 073, ADR-0061): reads what an infrastructure-as-code tool says about the
// real world against its recorded state. It reads; it never applies. There is no apply method on
// this port, so no core code path can reach one (applying is a later slice, TASK-63, behind the
// gate).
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
  IacErrorWord,
  IacResourceDrift,
  IacWorkspaceFinding,
  IacWorkspaceInfo,
  IacWorkspaceState,
} from "@infra-plane/contracts";

export { IAC_ERROR_WORDS, IAC_SENSITIVE_ATTRIBUTE } from "@infra-plane/contracts";
export type {
  IacErrorWord,
  IacResourceDrift,
  IacWorkspaceFinding,
  IacWorkspaceInfo,
  IacWorkspaceState,
};

/** The runner kinds the first release ships; later adapters add their own. */
export type IacRunnerKind = "terraform" | "fake" | (string & {});

export interface IacRunnerDescription {
  /** The runner id from configuration. */
  readonly id: string;
  readonly kind: IacRunnerKind;
  /** Every workspace the runner serves, by id. */
  readonly workspaces: readonly IacWorkspaceInfo[];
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
}
