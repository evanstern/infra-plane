// In-memory IaC runner (spec 073): serves the contract suite, the tests of the layers above and
// the demo. It runs no process and touches no repository. Each workspace is scripted: in sync,
// drifted with named resources, or failed with an error word. Control methods change a workspace
// out of band, like an operator changing real infrastructure would.
//
// Spec 076 (ADR-0064): the fake also plans and applies. Its "checkout" is a set of files per
// workspace and a revision history; `commit()` plays a merge that pulls files into the checkout.
// Each unapplied file is one pending change: a `create` of `fake_vm.<file name without extension>`.
// A speculative plan adds the same for each overlay file. Applying a saved plan runs `onApply`, the
// injectable hook that lets a wiring (phase 4) add a VM to the shared fake hypervisor, then marks
// the files applied. An overlay whose content has a line `fake-error: <word>` fails its plan with
// that word.
import { createHash } from "node:crypto";
import {
  IAC_RUN_ERROR_WORDS,
  type IacApplyResult,
  type IacChangeAction,
  type IacErrorWord,
  type IacOverlayFile,
  type IacPlanChange,
  type IacPlanHandle,
  type IacPlanResult,
  type IacProgressEvent,
  type IacResourceDrift,
  type IacRevision,
  type IacRunErrorWord,
  type IacRunnerDescription,
  type IacRunnerPort,
  type IacSpeculativeResult,
  type IacWorkspaceFinding,
  PortError,
  summarizeIacChanges,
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
  /** Default on: `plan`, `apply` and `revision`. Turn one off to model a runner without it. */
  readonly capabilities?: { plan?: boolean; apply?: boolean; revision?: boolean };
  /** Runs when a saved plan is applied, before the files count as applied. May throw to fail. */
  readonly onApply?: (event: FakeApplyEvent) => void | Promise<void>;
  /** How long a saved plan lives. Default one hour. */
  readonly planTtlMs?: number;
}

/** What `onApply` is told: the workspace, the revision, and each resource with its file's text. */
export interface FakeApplyEvent {
  readonly workspace: string;
  readonly revision: string;
  readonly changes: readonly (IacPlanChange & {
    /** The checkout file behind a create; absent for a seeded change. */
    readonly file?: IacOverlayFile;
  })[];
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
  /** Plays a merge: adds files to the workspace's checkout and moves HEAD to `revision`. */
  commit(workspace: string, revision: string, files?: readonly IacOverlayFile[]): void;
  /** Sets changes pending in the checkout that no file explains (a seeded plan). */
  setPending(workspace: string, changes: readonly IacPlanChange[]): void;
  /** Extra changes every speculative plan of the workspace also reports (outside the new file). */
  setSpeculativeExtra(workspace: string, changes: readonly IacPlanChange[]): void;
  /** While set, `speculativePlan` and `plan` of the workspace fail with this word. */
  failPlan(workspace: string, word: IacRunErrorWord | null): void;
  /** While set, `apply` of the workspace fails with this word. */
  failApply(workspace: string, word: IacRunErrorWord | null): void;
  /** Makes saved plans of the workspace stale, as a state change behind the plan would. */
  touchState(workspace: string): void;
  /** Every apply that ran, in order. */
  readonly applies: readonly FakeApplyEvent[];
  /** Saved plans currently held. */
  heldPlans(): number;
}

export const createFakeIacRunner = (seed: FakeIacRunnerSeed): FakeIacRunner => {
  interface WsState {
    drift: readonly IacResourceDrift[];
    fail: IacErrorWord | null;
    history: string[];
    /** Checkout files not yet applied, by path. */
    files: Map<string, string>;
    pending: IacPlanChange[];
    extra: IacPlanChange[];
    failPlan: IacRunErrorWord | null;
    failApply: IacRunErrorWord | null;
    stateEpoch: number;
  }
  const state = new Map<string, WsState>();
  for (const w of seed.workspaces) {
    state.set(w.id, {
      drift: [...(w.drift ?? [])],
      fail: w.fail ?? null,
      history: ["rev-0"],
      files: new Map(),
      pending: [],
      extra: [],
      failPlan: null,
      failApply: null,
      stateEpoch: 0,
    });
  }
  const caps = {
    plan: seed.capabilities?.plan ?? true,
    apply: seed.capabilities?.apply ?? true,
    revision: seed.capabilities?.revision ?? true,
  };
  const now = seed.now ?? (() => new Date());
  const ttl = seed.planTtlMs ?? 3_600_000;
  const applies: FakeApplyEvent[] = [];
  interface Held {
    workspace: string;
    changes: (IacPlanChange & { file?: IacOverlayFile })[];
    revision: string;
    epoch: number;
    expiresAt: Date;
  }
  const held = new Map<string, Held>();
  let planSeq = 0;
  const checks: string[] = [];
  let unreachable = false;
  const get = (id: string) => {
    const s = state.get(id);
    if (!s) throw new PortError("NotFound", `${seed.id} serves no workspace ${id}`);
    return s;
  };

  const addrOf = (path: string): string => {
    const base = path.split("/").pop() ?? path;
    const dot = base.lastIndexOf(".");
    return `fake_vm.${dot > 0 ? base.slice(0, dot) : base}`;
  };
  const checkDeadline = (deadline: Date): void => {
    if (deadline.getTime() <= now().getTime() || unreachable) {
      throw new PortError("Unreachable", `${seed.id} was called past its deadline`);
    }
  };
  const errorLine = (content: string): IacRunErrorWord | null => {
    const m = /^fake-error:\s*(\S+)\s*$/m.exec(content);
    const w = m?.[1];
    return w !== undefined && (IAC_RUN_ERROR_WORDS as readonly string[]).includes(w)
      ? (w as IacRunErrorWord)
      : null;
  };
  const pendingChanges = (s: WsState): (IacPlanChange & { file?: IacOverlayFile })[] => [
    ...s.pending,
    ...[...s.files].map(([path, content]) => ({
      addr: addrOf(path),
      action: "create" as IacChangeAction,
      file: { path, content },
    })),
  ];
  const hashOf = (changes: readonly IacPlanChange[], revision: string, epoch: number): string =>
    createHash("sha256")
      .update(JSON.stringify([changes.map((c) => [c.addr, c.action]), revision, epoch]))
      .digest("hex");
  const sweep = (): void => {
    for (const [id, h] of held) if (h.expiresAt.getTime() <= now().getTime()) held.delete(id);
  };

  return {
    get checks() {
      return checks;
    },
    get applies() {
      return applies;
    },
    heldPlans() {
      sweep();
      return held.size;
    },
    describe(): IacRunnerDescription {
      return {
        id: seed.id,
        kind: "fake",
        workspaces: seed.workspaces.map((w) => ({ id: w.id, adapter: "fake" })),
        capabilities: { ...caps },
      };
    },
    ...(caps.plan
      ? {
          async speculativePlan(
            workspace: string,
            overlay: readonly IacOverlayFile[],
            deadline: Date,
          ): Promise<IacSpeculativeResult> {
            checkDeadline(deadline);
            const s = get(workspace);
            for (const f of overlay) {
              if (f.path.startsWith("/") || f.path.split("/").includes("..") || f.path === "") {
                throw new PortError("Invalid", `overlay path ${f.path} is outside the workspace`);
              }
            }
            if (s.failPlan !== null) return { state: "failed", errorWord: s.failPlan };
            for (const f of overlay) {
              const word = errorLine(f.content);
              if (word !== null) return { state: "failed", errorWord: word };
            }
            const changes: IacPlanChange[] = [
              // The plan is of a copy of the checkout, so what is already pending in it shows too.
              ...pendingChanges(s).map((c) => ({ addr: c.addr, action: c.action })),
              ...overlay.map((f) => ({ addr: addrOf(f.path), action: "create" as const })),
              ...s.extra,
            ];
            return { state: "planned", summary: summarizeIacChanges(changes) };
          },
          async plan(workspace: string, deadline: Date): Promise<IacPlanResult> {
            checkDeadline(deadline);
            const s = get(workspace);
            if (s.failPlan !== null) return { state: "failed", errorWord: s.failPlan };
            const changes = pendingChanges(s);
            const revision = s.history.at(-1) ?? "rev-0";
            const hash = hashOf(changes, revision, s.stateEpoch);
            const id = `fake-plan-${++planSeq}`;
            const expiresAt = new Date(now().getTime() + ttl);
            held.set(id, { workspace, changes, revision, epoch: s.stateEpoch, expiresAt });
            const handle: IacPlanHandle = { id, workspace, hash, expiresAt };
            return {
              state: "planned",
              handle,
              summary: summarizeIacChanges(
                changes.map((c) => ({ addr: c.addr, action: c.action })),
              ),
              revision: caps.revision ? revision : null,
            };
          },
          async discard(handle: IacPlanHandle): Promise<void> {
            held.delete(handle.id);
          },
        }
      : {}),
    ...(caps.apply
      ? {
          async apply(
            handle: IacPlanHandle,
            deadline: Date,
            onProgress?: (event: IacProgressEvent) => void,
          ): Promise<IacApplyResult> {
            checkDeadline(deadline);
            sweep();
            const zero = { add: 0, change: 0, destroy: 0, replace: 0 };
            const h = held.get(handle.id);
            if (!h || h.workspace !== handle.workspace) {
              return {
                state: "failed",
                errorWord: "stale",
                counts: zero,
                addresses: [],
                durationMs: 0,
              };
            }
            held.delete(handle.id);
            const s = get(h.workspace);
            if (s.failApply !== null) {
              return {
                state: "failed",
                errorWord: s.failApply,
                counts: zero,
                addresses: [],
                durationMs: 0,
              };
            }
            if (
              h.epoch !== s.stateEpoch ||
              hashOf(pendingChanges(s), h.revision, s.stateEpoch) !== handle.hash
            ) {
              return {
                state: "failed",
                errorWord: "stale",
                counts: zero,
                addresses: [],
                durationMs: 0,
              };
            }
            const started = Date.now();
            const addresses = h.changes.map((c) => ({ addr: c.addr, action: c.action }));
            const event: FakeApplyEvent = {
              workspace: h.workspace,
              revision: h.revision,
              changes: h.changes,
            };
            for (const c of addresses)
              onProgress?.({ kind: "start", addr: c.addr, action: c.action });
            try {
              await seed.onApply?.(event);
            } catch {
              onProgress?.({ kind: "error" });
              return {
                state: "failed",
                errorWord: "exit-error",
                counts: zero,
                addresses: [],
                durationMs: Date.now() - started,
              };
            }
            for (const c of h.changes) if (c.file) s.files.delete(c.file.path);
            s.pending = s.pending.filter(
              (p) => !h.changes.some((c) => c.addr === p.addr && !c.file),
            );
            applies.push(event);
            for (const c of addresses)
              onProgress?.({ kind: "complete", addr: c.addr, action: c.action });
            const counts = summarizeIacChanges(addresses).counts;
            onProgress?.({ kind: "summary", counts });
            return { state: "applied", counts, addresses, durationMs: Date.now() - started };
          },
        }
      : {}),
    ...(caps.revision
      ? {
          async revision(workspace: string, since?: string): Promise<IacRevision> {
            const s = get(workspace);
            const head = s.history.at(-1) ?? null;
            return {
              head,
              containsSince: since === undefined ? null : s.history.includes(since),
            };
          },
        }
      : {}),
    commit(workspace, revision, files = []) {
      const s = get(workspace);
      s.history.push(revision);
      for (const f of files) s.files.set(f.path, f.content);
    },
    setPending(workspace, changes) {
      get(workspace).pending = changes.map((c) => ({ ...c }));
    },
    setSpeculativeExtra(workspace, changes) {
      get(workspace).extra = changes.map((c) => ({ ...c }));
    },
    failPlan(workspace, word) {
      get(workspace).failPlan = word;
    },
    failApply(workspace, word) {
      get(workspace).failApply = word;
    },
    touchState(workspace) {
      get(workspace).stateEpoch += 1;
    },
    async checkDrift(workspace, deadline): Promise<IacWorkspaceFinding> {
      if (deadline.getTime() <= now().getTime() || unreachable) {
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
