// In-memory IaC runner (spec 073): serves the contract suite, the tests of the layers above and
// the demo. It runs no process and touches no repository. Each workspace is scripted: in sync,
// drifted with named resources, or failed with an error word. Control methods change a workspace
// out of band, like an operator changing real infrastructure would. It has no apply method.
import {
  type IacErrorWord,
  type IacResourceDrift,
  type IacRunnerDescription,
  type IacRunnerPort,
  type IacWorkspaceFinding,
  PortError,
} from "@infra-plane/core";

export interface FakeIacWorkspaceSeed {
  readonly id: string;
  /** Resources that drifted; empty or absent means in sync. */
  readonly drift?: readonly IacResourceDrift[];
  /** The workspace's check fails with this word. */
  readonly fail?: IacErrorWord;
}

export interface FakeIacRunnerSeed {
  /** The runner id from configuration. */
  readonly id: string;
  readonly workspaces: readonly FakeIacWorkspaceSeed[];
  readonly now?: () => Date;
}

export interface FakeIacRunner extends IacRunnerPort {
  /** Every workspace checked, in order. */
  readonly checks: readonly string[];
  /** Sets the workspace's drifted resources; an empty list puts it back in sync. */
  setDrift(workspace: string, drift: readonly IacResourceDrift[]): void;
  /** While set, the workspace's check fails with this word. Null clears it. */
  failWorkspace(workspace: string, word: IacErrorWord | null): void;
  /** While on, `checkDrift` throws Unreachable. */
  setUnreachable(on: boolean): void;
}

export const createFakeIacRunner = (seed: FakeIacRunnerSeed): FakeIacRunner => {
  const state = new Map<
    string,
    { drift: readonly IacResourceDrift[]; fail: IacErrorWord | null }
  >();
  for (const w of seed.workspaces) {
    state.set(w.id, { drift: [...(w.drift ?? [])], fail: w.fail ?? null });
  }
  const checks: string[] = [];
  let unreachable = false;
  const get = (id: string) => {
    const s = state.get(id);
    if (!s) throw new PortError("NotFound", `${seed.id} serves no workspace ${id}`);
    return s;
  };

  return {
    get checks() {
      return checks;
    },
    describe(): IacRunnerDescription {
      return {
        id: seed.id,
        kind: "fake",
        workspaces: seed.workspaces.map((w) => ({ id: w.id, adapter: "fake" })),
      };
    },
    async checkDrift(workspace, deadline): Promise<IacWorkspaceFinding> {
      if (deadline.getTime() <= Date.now() || unreachable) {
        throw new PortError("Unreachable", `${seed.id} was called past its deadline`);
      }
      const s = get(workspace);
      checks.push(workspace);
      if (s.fail !== null) {
        return {
          id: workspace,
          state: "failed",
          errorWord: s.fail,
          resources: [],
          detailsUnavailable: false,
        };
      }
      if (s.drift.length === 0) {
        return {
          id: workspace,
          state: "in-sync",
          errorWord: null,
          resources: [],
          detailsUnavailable: false,
        };
      }
      return {
        id: workspace,
        state: "drifted",
        errorWord: null,
        resources: s.drift.map((r) => ({ ...r, attributes: [...r.attributes] })),
        detailsUnavailable: false,
      };
    },
    setDrift(workspace, drift) {
      get(workspace).drift = [...drift];
    },
    failWorkspace(workspace, word) {
      get(workspace).fail = word;
    },
    setUnreachable(on) {
      unreachable = on;
    },
  };
};
