// Plans through the write gate (T066). Operator session only; mounted under /api, so every POST
// also passes the CSRF check.
//
// POST /api/plans                 { action, vmid, params? }  → 201 PlanJson      (plan_change)
// GET  /api/plans                 ?status&vmid&cursor        → { plans, nextCursor }
// GET  /api/plans/:id                                        → PlanJson + trail
// POST /api/plans/:id/approve     { planVersion }            → PlanJson
// POST /api/plans/:id/reject      { planVersion }            → PlanJson
// POST /api/plans/:id/apply       { waitSec? }               → PlanJson         (apply_change)
// GET  /api/plans/:id/log         SSE `line` events, then `end` when the plan is final
//
// Every call is audited once by `audited` below: succeeded, refused (a GateError, with its
// reason) or failed. The gate itself audits only the apply lifecycle (intent and outcome).
import {
  type Actor,
  type AuditEntry,
  type GateError,
  isFinal,
  isGateError,
  type PlanRecord,
  type PlanStatus,
} from "@infra-plane/core";
import { type Context, Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { operatorActor } from "../auth/session.js";
import type { AppEnv } from "../env.js";

const STATUS_OF: Record<GateError["code"], ContentfulStatusCode> = {
  not_found: 404,
  bad_input: 422,
  unsupported: 422,
  precheck_failed: 422,
  not_operator: 403,
  not_pending: 409,
  stale_version: 409,
  not_approved: 409,
  rejected: 409,
  expired: 409,
  invalid: 409,
  already_claimed: 409,
  already_applied: 409,
  drift: 409,
  unreachable: 503,
};

const LOG_POLL_MS = 1000;

/** JSON view of a plan. Dates are already ISO strings except createdAt. */
export const planJson = (p: PlanRecord) => ({
  ...p,
  createdAt: p.createdAt instanceof Date ? p.createdAt.toISOString() : p.createdAt,
});

interface AuditedOpts {
  readonly target?: Readonly<Record<string, unknown>> | null;
  readonly planId?: string | null;
  readonly args?: unknown;
}

/** Runs one UI operation and writes exactly one audit entry for it. */
const audited = async (
  c: Context<AppEnv>,
  tool: string,
  opts: AuditedOpts,
  fn: (actor: Actor) => Promise<Response>,
): Promise<Response> => {
  const { audit } = c.get("services");
  const actor = operatorActor(c.get("session"));
  const base = {
    actor,
    surface: "ui" as const,
    tool,
    target: opts.target ?? null,
    planId: opts.planId ?? null,
    args: opts.args ?? null,
  };
  try {
    const res = await fn(actor);
    await audit.record({ ...base, outcome: "succeeded" });
    return res;
  } catch (err) {
    if (isGateError(err)) {
      await audit.record({ ...base, outcome: "refused", reason: err.message });
      return c.json({ error: err.code, message: err.message }, STATUS_OF[err.code]);
    }
    await audit.record({
      ...base,
      outcome: "failed",
      reason: err instanceof Error ? err.message : "failed",
    });
    throw err;
  }
};

const body = async (c: Context<AppEnv>): Promise<Record<string, unknown>> => {
  try {
    const b = (await c.req.json()) as unknown;
    return b !== null && typeof b === "object" && !Array.isArray(b)
      ? (b as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
};

const planVersionOf = (b: Record<string, unknown>): number =>
  typeof b.planVersion === "number" ? b.planVersion : Number.NaN;

const PLAN_STATUSES: readonly PlanStatus[] = [
  "pending",
  "approved",
  "rejected",
  "expired",
  "invalid",
  "applying",
  "applied",
];

export const planRoutes = (): Hono<AppEnv> => {
  const r = new Hono<AppEnv>();

  r.post("/", async (c) => {
    const b = await body(c);
    const vmid = typeof b.vmid === "number" ? b.vmid : Number.NaN;
    return audited(
      c,
      "plan_change",
      { target: { vmid }, args: { action: b.action, vmid, params: b.params ?? {} } },
      async (actor) => {
        const plan = await c.get("services").gate.planChange(
          { actor, surface: "ui" },
          {
            action: String(b.action),
            vmid,
            params: (b.params ?? {}) as Record<string, unknown>,
          },
        );
        return c.json(planJson(plan), 201);
      },
    );
  });

  r.get("/", async (c) => {
    const q = c.req.query();
    const status = PLAN_STATUSES.find((s) => s === q.status);
    const vmid = q.vmid === undefined ? undefined : Number(q.vmid);
    return audited(c, "list_plans", { args: q }, async () => {
      const res = await c.get("services").gate.listPlans(
        {
          ...(status ? { status } : {}),
          ...(vmid !== undefined && Number.isInteger(vmid) ? { vmid } : {}),
        },
        { limit: 50, ...(q.cursor ? { cursor: q.cursor } : {}) },
      );
      return c.json({ plans: res.items.map(planJson), nextCursor: res.nextCursor });
    });
  });

  r.get("/:id", async (c) => {
    const id = c.req.param("id");
    return audited(c, "get_plan", { planId: id }, async () => {
      const { gate, store } = c.get("services");
      const plan = await gate.getPlan(id);
      const approval = plan.approvalId ? await store.get("approval", plan.approvalId) : null;
      const trail = await store.query<AuditEntry>(
        "audit",
        { where: { planId: id } },
        { limit: 100 },
      );
      return c.json({ ...planJson(plan), approval, trail: trail.items });
    });
  });

  const decide = (decision: "approve" | "reject") => async (c: Context<AppEnv>) => {
    const id = c.req.param("id") as string;
    const b = await body(c);
    return audited(
      c,
      decision,
      { planId: id, args: { planVersion: b.planVersion } },
      async (actor) => {
        const session = c.get("session");
        const { gate } = c.get("services");
        const plan =
          decision === "approve"
            ? await gate.approve(actor, session.displayName, id, planVersionOf(b))
            : await gate.reject(actor, session.displayName, id, planVersionOf(b));
        return c.json(planJson(plan));
      },
    );
  };
  r.post("/:id/approve", decide("approve"));
  r.post("/:id/reject", decide("reject"));

  r.post("/:id/apply", async (c) => {
    const id = c.req.param("id");
    const b = await body(c);
    const waitSec = typeof b.waitSec === "number" ? b.waitSec : undefined;
    return audited(c, "apply_change", { planId: id, args: { waitSec } }, async (actor) => {
      const plan = await c
        .get("services")
        .gate.applyChange({ actor, surface: "ui" }, id, waitSec === undefined ? {} : { waitSec });
      return c.json(planJson(plan));
    });
  });

  r.get("/:id/log", async (c) => {
    const id = c.req.param("id");
    const { gate } = c.get("services");
    // Audit the stream open once; a missing plan is refused before the stream starts.
    const refused = await audited(c, "get_task_log", { planId: id }, async () => {
      await gate.getPlan(id);
      return c.body(null, 204);
    });
    if (refused.status !== 204) return refused;
    return streamSSE(c, async (stream) => {
      const next = new Map<number, number>();
      let aborted = false;
      stream.onAbort(() => {
        aborted = true;
      });
      while (!aborted) {
        const plan = await gate.getPlan(id);
        for (const step of plan.steps) {
          if (step.taskRef === null) continue;
          // Drain this step's log from where the stream left it.
          for (;;) {
            const from = next.get(step.index) ?? 0;
            const page = await gate
              .taskLog(id, { step: step.index, fromLine: from })
              .catch(() => ({ lines: [], nextLine: from }));
            for (const line of page.lines) {
              await stream.writeSSE({
                event: "line",
                data: JSON.stringify({ step: step.index, n: line.n, text: line.text }),
              });
            }
            next.set(step.index, page.nextLine);
            if (page.lines.length === 0 || page.nextLine === from) break;
          }
        }
        if (isFinal(plan.status)) {
          await stream.writeSSE({
            event: "end",
            data: JSON.stringify({ status: plan.status, outcome: plan.outcome }),
          });
          return;
        }
        await stream.sleep(LOG_POLL_MS);
      }
    });
  });

  return r;
};
