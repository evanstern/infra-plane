// In-test IaC runner (the core never imports an adapter). Scriptable plan, apply and revision.
import {
  type IacApplyResult,
  type IacChangeAction,
  type IacOverlayFile,
  type IacPlanChange,
  type IacPlanHandle,
  type IacPlanResult,
  type IacProgressEvent,
  type IacRevision,
  type IacRunErrorWord,
  type IacRunnerPort,
  type IacSpeculativeResult,
  summarizeIacChanges,
} from "../../src/index.js";

export interface StubIac extends IacRunnerPort {
  caps: { plan: boolean; apply: boolean; revision: boolean };
  /** The checkout's revision history, oldest first; the last is HEAD. `null` head: not a checkout. */
  history: string[];
  checkout: boolean;
  /** Changes a saved plan reports. */
  pending: IacPlanChange[];
  /** Changes added to every speculative plan, besides the overlay's creates. */
  extra: IacPlanChange[];
  failSpeculative: IacRunErrorWord | null;
  failPlan: IacRunErrorWord | null;
  failApply: IacRunErrorWord | null;
  /** Called with the changes when an apply runs. */
  onApply: ((changes: readonly IacPlanChange[]) => void) | null;
  readonly overlays: IacOverlayFile[][];
  readonly applied: IacPlanChange[][];
  readonly discarded: string[];
  held: Map<string, { changes: IacPlanChange[] }>;
}

export const stubIac = (workspaces: readonly string[] = ["main"], id = "iac"): StubIac => {
  let seq = 0;
  const self: StubIac = {
    caps: { plan: true, apply: true, revision: true },
    history: ["rev-1"],
    checkout: true,
    pending: [],
    extra: [],
    failSpeculative: null,
    failPlan: null,
    failApply: null,
    onApply: null,
    overlays: [],
    applied: [],
    discarded: [],
    held: new Map(),
    describe: () => ({
      id,
      kind: "stub",
      workspaces: workspaces.map((w) => ({ id: w, adapter: "stub" })),
      capabilities: { ...self.caps },
    }),
    async checkDrift(workspace) {
      return {
        id: workspace,
        state: "in-sync",
        errorWord: null,
        resources: [],
        detailsUnavailable: false,
      };
    },
    async speculativePlan(_w, overlay): Promise<IacSpeculativeResult> {
      self.overlays.push([...overlay]);
      if (self.failSpeculative) return { state: "failed", errorWord: self.failSpeculative };
      const creates = overlay.map((f) => ({
        addr: `stub_vm.${f.path
          .split("/")
          .pop()
          ?.replace(/\.[^.]*$/, "")}`,
        action: "create" as IacChangeAction,
      }));
      return { state: "planned", summary: summarizeIacChanges([...creates, ...self.extra]) };
    },
    async plan(workspace): Promise<IacPlanResult> {
      if (self.failPlan) return { state: "failed", errorWord: self.failPlan };
      const id2 = `plan-${++seq}`;
      const changes = self.pending.map((c) => ({ ...c }));
      self.held.set(id2, { changes });
      const handle: IacPlanHandle = {
        id: id2,
        workspace,
        hash: `hash-${id2}`.padEnd(64, "0"),
        expiresAt: new Date(Date.now() + 3_600_000),
      };
      return {
        state: "planned",
        handle,
        summary: summarizeIacChanges(changes),
        revision: self.history.at(-1) ?? null,
      };
    },
    async discard(handle) {
      self.discarded.push(handle.id);
      self.held.delete(handle.id);
    },
    async apply(
      handle,
      _deadline,
      onProgress?: (e: IacProgressEvent) => void,
    ): Promise<IacApplyResult> {
      const zero = { add: 0, change: 0, destroy: 0, replace: 0 };
      const h = self.held.get(handle.id);
      if (!h)
        return { state: "failed", errorWord: "stale", counts: zero, addresses: [], durationMs: 0 };
      self.held.delete(handle.id);
      if (self.failApply) {
        return {
          state: "failed",
          errorWord: self.failApply,
          counts: zero,
          addresses: [],
          durationMs: 3,
        };
      }
      for (const c of h.changes) onProgress?.({ kind: "start", addr: c.addr, action: c.action });
      self.onApply?.(h.changes);
      self.applied.push(h.changes);
      for (const c of h.changes) onProgress?.({ kind: "complete", addr: c.addr, action: c.action });
      const s = summarizeIacChanges(h.changes);
      onProgress?.({ kind: "summary", counts: s.counts });
      return { state: "applied", counts: s.counts, addresses: s.changes, durationMs: 5 };
    },
    async revision(_w, since?): Promise<IacRevision> {
      if (!self.checkout) return { head: null, containsSince: null };
      return {
        head: self.history.at(-1) ?? null,
        containsSince: since === undefined ? null : self.history.includes(since),
      };
    },
  };
  return self;
};
