// Plans through the write gate (T066). Operator session only; mounted under /api, so every POST
// also passes the CSRF check.
//
// POST /api/plans                 { action, vmid | host+workloadId | host+stack, params? }
//                                                            → 201 PlanJson      (plan_change)
// GET  /api/plans                 ?status&vmid&cursor        → { plans, nextCursor }
// GET  /api/plans/:id                                        → PlanJson + trail
// POST /api/plans/:id/approve     { planVersion }            → PlanJson
// POST /api/plans/:id/reject      { planVersion }            → PlanJson
// POST /api/plans/:id/apply       { waitSec? }               → PlanJson         (apply_change)
// GET  /api/plans/:id/output      → { run }  a host.command plan's stored, redacted output (operator only)
// GET  /api/plans/:id/log         SSE `line` events, then `end` when the plan is final
//
// Every call is audited once by `audited` (./audited.ts): succeeded, refused (a GateError, with its
// reason) or failed. The gate itself audits only the apply lifecycle (intent and outcome).

import {
  type DeepReadonly,
  isDiscoveryPlanAction,
  isHostCommandPlanAction,
  type PlanDetailView,
  type PlanLogEndFrame,
  type PlanLogLineFrame,
  type PlanLogTruncatedFrame,
  type PlanOutputView,
  type PlanPage,
  type PlanView,
  planApplyRequestSchema,
  planChangeRequestSchema,
  planDecisionRequestSchema,
  planIdParamSchema,
  planListQuerySchema,
  planStatusSchema,
} from "@infra-plane/contracts";
import {
  type ApprovalRecord,
  type AuditEntry,
  auditEntryJson,
  filterPlans,
  GateError,
  type HostCommandRunRecord,
  isFinal,
  planJson,
  planRawChange,
} from "@infra-plane/core";
import { type Context, Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { allowOf } from "../auth/authorize.js";
import { operatorActor } from "../auth/session.js";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { asRecord, parseInput, readBody } from "./input.js";

const LOG_POLL_MS = 1000;

const isoOf = (d: unknown): string => (d instanceof Date ? d.toISOString() : String(d));

/** The plan's target for its audit entry, so VM filters find approve/apply calls too. */
const targetOf = async (
  c: Context<ApiEnv>,
  id: string,
): Promise<Readonly<Record<string, unknown>> | null> => {
  const plan = await c
    .get("services")
    .gate.getPlan(id)
    .catch(() => null);
  return plan ? { ...plan.target } : null;
};

export const planRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.post("/", async (c) => {
    const raw = await readBody(c);
    const b = asRecord(raw);
    const vmid = typeof b.vmid === "number" ? b.vmid : Number.NaN;
    const workload = typeof b.host === "string" || typeof b.workloadId === "string";
    return audited(
      c,
      "plan_change",
      workload
        ? {
            target: {
              host: b.host ?? null,
              workloadId: b.workloadId ?? null,
              ...(typeof b.stack === "string" ? { stack: b.stack } : {}),
            },
            args: {
              action: b.action,
              host: b.host,
              workloadId: b.workloadId,
              stack: b.stack,
              params: b.params ?? {},
            },
          }
        : isDiscoveryPlanAction(String(b.action))
          ? {
              target: { key: asRecord(b.params).key ?? asRecord(b.params).subnet ?? null },
              args: { action: b.action, params: b.params ?? {} },
            }
          : b.action === "cert.renew"
            ? {
                target: { item: asRecord(b.params).item ?? null },
                args: { action: b.action, params: b.params ?? {} },
              }
            : b.action === "drill.cleanup"
              ? {
                  target: { drillTarget: asRecord(b.params).targetId ?? null },
                  args: { action: b.action, params: b.params ?? {} },
                }
              : { target: { vmid }, args: { action: b.action, vmid, params: b.params ?? {} } },
      async (actor, produced) => {
        const input = parseInput(planChangeRequestSchema, raw);
        // A host command is planned only by a runbook run, never from a bare request (ADR-0075).
        if (isHostCommandPlanAction(input.action)) {
          throw new GateError(
            "unsupported",
            "host.command plans are made by a runbook run, not requested directly",
          );
        }
        const plan = await c.get("services").gate.planChange(
          { actor, surface: "ui" },
          {
            action: input.action,
            ...(input.vmid !== undefined ? { vmid: input.vmid } : {}),
            ...(input.host !== undefined ? { host: input.host } : {}),
            ...(input.workloadId !== undefined ? { workloadId: input.workloadId } : {}),
            ...(input.stack !== undefined ? { stack: input.stack } : {}),
            params: input.params ?? {},
          },
        );
        produced.planId = plan.id;
        // A workload plan's entry carries the plan's own target (stack included), as approve does.
        if (workload || plan.action === "cert.renew" || isDiscoveryPlanAction(plan.action))
          produced.target = { ...plan.target };
        return c.json(planJson(plan) satisfies DeepReadonly<PlanView>, 201);
      },
    );
  });

  r.get("/", async (c) => {
    const q = c.req.query();
    return audited(c, "list_plans", { args: q }, async () => {
      const query = parseInput(planListQuerySchema, q);
      const status = planStatusSchema.safeParse(query.status).data;
      const vmid = query.vmid === undefined ? undefined : Number(query.vmid);
      const res = await c.get("services").gate.listPlans(
        {
          ...(status ? { status } : {}),
          ...(vmid !== undefined && Number.isInteger(vmid) ? { vmid } : {}),
        },
        { limit: 50, ...(query.cursor ? { cursor: query.cursor } : {}) },
      );
      return c.json({
        plans: await filterPlans(res.items.map(planJson), allowOf(c)),
        nextCursor: res.nextCursor,
      } satisfies DeepReadonly<PlanPage>);
    });
  });

  r.get("/:id", async (c) => {
    const id = c.req.param("id");
    return audited(c, "get_plan", { planId: id, target: await targetOf(c, id) }, async () => {
      parseInput(planIdParamSchema, c.req.param());
      const { gate, store } = c.get("services");
      const plan = await gate.getPlan(id);
      const approval = plan.approvalId
        ? await store.get<ApprovalRecord>("approval", plan.approvalId)
        : null;
      const trail = await store.query<AuditEntry>(
        "audit",
        { where: { planId: id } },
        { limit: 100 },
      );
      return c.json({
        ...planJson(plan),
        approval: approval ? { ...approval, createdAt: isoOf(approval.createdAt) } : null,
        rawChange: planRawChange(plan),
        soleApprover: await gate.isSoleApprover(operatorActor(c.get("session")), plan),
        trail: trail.items.map(auditEntryJson),
      } satisfies DeepReadonly<PlanDetailView>);
    });
  });

  const decide = (decision: "approve" | "reject") => async (c: Context<ApiEnv>) => {
    const id = c.req.param("id") as string;
    const raw = await readBody(c);
    return audited(
      c,
      decision,
      {
        planId: id,
        target: await targetOf(c, id),
        args: {
          planVersion: asRecord(raw).planVersion,
          // Where the operator decided (spec 040); written only when the request names it.
          ...(asRecord(raw).via === undefined ? {} : { via: asRecord(raw).via }),
          // Spec 081 D10: the plan warnings the operator overrides, written to the audit entry.
          ...(asRecord(raw).reviewedTaint === true ? { reviewedTaint: true } : {}),
          ...(asRecord(raw).overrideWarnings === undefined
            ? {}
            : { overrideWarnings: asRecord(raw).overrideWarnings }),
        },
      },
      async (actor, produced) => {
        parseInput(planIdParamSchema, c.req.param());
        const { planVersion, via, overrideWarnings, reviewedTaint } = parseInput(
          planDecisionRequestSchema,
          raw,
        );
        const opts = {
          ...(via === undefined ? {} : { via }),
          ...(overrideWarnings === undefined || decision === "reject" ? {} : { overrideWarnings }),
          ...(reviewedTaint === true && decision === "approve" ? { reviewedTaint } : {}),
        };
        const session = c.get("session");
        const { gate, store } = c.get("services");
        const plan =
          decision === "approve"
            ? await gate.approve(actor, session.displayName, id, planVersion, opts)
            : await gate.reject(actor, session.displayName, id, planVersion, opts);
        // A self-approval (ADR-0100 decision 6) is flagged in the audit entry with its reason.
        if (decision === "approve" && plan.approvalId) {
          const approval = await store.get<ApprovalRecord>("approval", plan.approvalId);
          if (approval?.selfApproved === true) {
            produced.args = {
              selfApproved: true,
              reason: approval.selfApprovedReason ?? "no other approver",
            };
          }
        }
        return c.json(planJson(plan) satisfies DeepReadonly<PlanView>);
      },
    );
  };
  r.post("/:id/approve", decide("approve"));
  r.post("/:id/reject", decide("reject"));

  r.post("/:id/apply", async (c) => {
    const id = c.req.param("id");
    const raw = await readBody(c);
    return audited(
      c,
      "apply_change",
      {
        planId: id,
        target: await targetOf(c, id),
        args: {
          waitSec: typeof asRecord(raw).waitSec === "number" ? asRecord(raw).waitSec : undefined,
        },
      },
      async (actor) => {
        parseInput(planIdParamSchema, c.req.param());
        const { waitSec } = parseInput(planApplyRequestSchema, raw);
        const plan = await c
          .get("services")
          .gate.applyChange({ actor, surface: "ui" }, id, waitSec === undefined ? {} : { waitSec });
        return c.json(planJson(plan) satisfies DeepReadonly<PlanView>);
      },
    );
  });

  // A host.command plan's output (ADR-0075 decision 7): read from its own record for the operator's
  // plan page. The plan and the audit entry never hold it, so the entry here names the plan only.
  r.get("/:id/output", async (c) => {
    const id = c.req.param("id");
    return audited(
      c,
      "get_plan_output",
      { planId: id, target: await targetOf(c, id) },
      async () => {
        parseInput(planIdParamSchema, c.req.param());
        const { gate, store } = c.get("services");
        const plan = await gate.getPlan(id);
        const run = isHostCommandPlanAction(plan.action)
          ? await store.get<HostCommandRunRecord>("host-command-run", id)
          : null;
        return c.json({
          run:
            run === null
              ? null
              : {
                  planId: run.planId,
                  entity: run.entity,
                  account: run.account,
                  exitCode: run.exitCode,
                  durationMs: run.durationMs,
                  stdout: run.stdout,
                  stderr: run.stderr,
                  truncated: run.truncated,
                  error: run.error,
                  errorMessage: run.errorMessage,
                },
        } satisfies DeepReadonly<PlanOutputView>);
      },
    );
  });

  r.get("/:id/log", async (c) => {
    const id = c.req.param("id");
    const { gate } = c.get("services");
    // Audit the stream open once; a missing plan is refused before the stream starts.
    const refused = await audited(
      c,
      "get_task_log",
      { planId: id, target: await targetOf(c, id) },
      async () => {
        parseInput(planIdParamSchema, c.req.param());
        await gate.getPlan(id);
        return c.body(null, 204);
      },
    );
    if (refused.status !== 204) return refused;
    return streamSSE(c, async (stream) => {
      const next = new Map<number, number>();
      const timed = new Map<number, number>(); // stored (timed) lines served per step
      const truncatedSent = new Set<number>();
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
              .catch(() => ({ lines: [], nextLine: from, truncated: false }));
            for (const line of page.lines) {
              const frame: PlanLogLineFrame = {
                step: step.index,
                n: line.n,
                text: line.text,
                ...(line.at === null ? {} : { at: line.at }),
              };
              await stream.writeSSE({ event: "line", data: JSON.stringify(frame) });
              if (line.at !== null) timed.set(step.index, (timed.get(step.index) ?? 0) + 1);
            }
            if (page.truncated && !truncatedSent.has(step.index)) {
              truncatedSent.add(step.index);
              const frame: PlanLogTruncatedFrame = {
                step: step.index,
                after: timed.get(step.index) ?? 0,
              };
              await stream.writeSSE({ event: "truncated", data: JSON.stringify(frame) });
            }
            next.set(step.index, page.nextLine);
            if (page.lines.length === 0 || page.nextLine === from) break;
          }
        }
        if (isFinal(plan.status)) {
          const frame: PlanLogEndFrame = { status: plan.status, outcome: plan.outcome };
          await stream.writeSSE({ event: "end", data: JSON.stringify(frame) });
          return;
        }
        await stream.sleep(LOG_POLL_MS);
      }
    });
  });

  return r;
};
