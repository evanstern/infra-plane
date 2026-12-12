// Opt-in reconcile (spec 073 FR-007, FR-007a, R4, R6). For a stack that is opted in, a check that
// found stack or config drift proposes one `stack.deploy` plan to the declared revision, through
// the gate, as the system actor with the requester word "drift.check". It never approves and never
// applies: the plan waits in the Inbox like any plan, and only an operator approves and applies it.
// At most one open plan per stack: any pending, approved or applying stack plan for the stack
// stands in the way. IaC drift is never reconciled.
//
// The opt-in comes from configuration (`reconcile[]` of `host/stack` keys) and can be switched per
// stack by an operator; a stored setting wins over the configuration, and absence means the
// configuration decides.
import type { ReconcileOutcome, ReconcileSource, ReconcileView } from "@infra-plane/contracts";
import { type Actor, actorKeyOf } from "../../domain/audit.js";
import { GateError, isGateError, isStackTarget } from "../../domain/plan.js";
import type { Gate } from "../gate.js";
import type { ReconcileSettingStore } from "./records.js";
import type { ReconcileCandidate, ReconcileHook } from "./service.js";

/** The requester word the plans this check proposes carry in their params. */
export const RECONCILE_REQUESTER = "drift.check";

const OPEN_STATUSES = ["pending", "approved", "applying"] as const;
const KEY = /^[^/\s]+\/[^/\s]+$/;
const PAGE = 100;

export interface ReconcilerOptions {
  readonly gate: Pick<Gate, "planChange" | "listPlans">;
  readonly settings: ReconcileSettingStore;
  /** `host/stack` keys opted in by configuration. */
  readonly config?: readonly string[];
  readonly clock: () => Date;
}

export interface Reconciler {
  /** The effective value for a stack and where it comes from. */
  view(stack: string): Promise<ReconcileView>;
  /** Switches a stack on or off. Operator only; an agent or the system gets `not-operator`. */
  set(actor: Actor, stack: string, enabled: boolean): Promise<ReconcileView>;
  /** The hook the drift-check service calls with the stacks of a run. */
  readonly hook: ReconcileHook;
  /** The stacks opted in by configuration. */
  readonly configStacks: readonly string[];
}

export const createReconciler = (opts: ReconcilerOptions): Reconciler => {
  const config = new Set(opts.config ?? []);
  for (const k of config) {
    if (!KEY.test(k)) throw new Error(`reconcile entry ${JSON.stringify(k)} is not host/stack`);
  }

  const view = async (stack: string): Promise<ReconcileView> => {
    const setting = await opts.settings.get(stack);
    const source: ReconcileSource = setting ? "setting" : config.has(stack) ? "config" : "off";
    return {
      stack,
      setting,
      effective: setting ? setting.enabled : config.has(stack),
      source,
    };
  };

  /** The id of an open stack plan for the stack, or null. */
  const openPlan = async (host: string, stack: string): Promise<string | null> => {
    for (const status of OPEN_STATUSES) {
      const res = await opts.gate.listPlans({ status }, { limit: PAGE });
      const hit = res.items.find(
        (p) =>
          (p.action === "stack.deploy" || p.action === "stack.rollback") &&
          isStackTarget(p.target) &&
          p.target.host === host &&
          p.target.stack === stack,
      );
      if (hit) return hit.id;
    }
    return null;
  };

  const one = async (c: ReconcileCandidate): Promise<ReconcileOutcome | null> => {
    if (!(await view(c.key)).effective) return null;
    if (!c.drifted) return { stack: c.key, planId: null, reason: "nothing to reconcile" };
    const open = await openPlan(c.host, c.stack);
    if (open !== null) {
      return { stack: c.key, planId: open, reason: "a deploy plan is already open" };
    }
    try {
      const plan = await opts.gate.planChange(
        { actor: { kind: "system" }, surface: "system" },
        {
          action: "stack.deploy",
          host: c.host,
          stack: c.stack,
          params: { redeploy: true, requester: RECONCILE_REQUESTER },
        },
      );
      return { stack: c.key, planId: plan.id, reason: "proposed a deploy plan" };
    } catch (e) {
      if (!isGateError(e)) throw e;
      return { stack: c.key, planId: null, reason: `refused: ${e.code}` };
    }
  };

  return {
    configStacks: [...config],
    view,
    async set(actor, stack, enabled) {
      if (actor.kind !== "operator") {
        throw new GateError("not-operator", "only an operator can switch reconcile");
      }
      if (!KEY.test(stack)) throw new GateError("bad-input", "stack must be host/stack");
      await opts.settings.set({
        stack,
        enabled,
        setBy: actorKeyOf(actor),
        setAt: opts.clock().toISOString(),
      });
      return view(stack);
    },
    async hook(candidates) {
      const out: ReconcileOutcome[] = [];
      for (const c of candidates) {
        const r = await one(c);
        if (r) out.push(r);
      }
      return out;
    },
  };
};
