// Agent tools for the write gate (T067, contracts/agent-tools.md).
//
// plan_change, get_plan, apply_change, get_task_log, list_plans.
// There is deliberately NO approve or reject tool: an approval exists only through the UI, and
// the gate refuses a non-operator actor even if one were added (defence in depth).
// A GateError becomes a ToolRefusal, so the audited wrapper records it as `refused`.
import { planChangeRequestSchema, planIdSchema } from "@infra-plane/contracts";
import { isGateError, type PlanRecord, planJson } from "@infra-plane/core";
import { z } from "zod";
import type { McpServices } from "../env.js";
import { type AuditedToolHost, refusalOf, registerAuditedTool } from "../server.js";

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true } as const;

/** Runs a gate call and turns its refusals into tool refusals. */
const gated = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (isGateError(err)) throw refusalOf(err);
    throw err;
  }
};

const view = (p: PlanRecord) => planJson(p) as unknown as Record<string, unknown>;

const PLAN_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "expired",
  "invalid",
  "applying",
  "applied",
] as const;

export const registerPlanTools = (host: AuditedToolHost, services: McpServices): void => {
  registerAuditedTool(
    host,
    "plan_change",
    {
      description:
        "Plans a change to a VM. Nothing changes until an operator approves the plan in the UI " +
        "and apply_change runs it. Actions: vm.start, vm.shutdown ({timeoutSec?}), vm.reboot " +
        "({timeoutSec?}), snapshot.create ({name, description?, includeMemory?}), " +
        "snapshot.rollback ({name}; takes a safety snapshot first), " +
        'vm.backup ({storage?, mode?: "snapshot"}; backs up a running VM to the named or default ' +
        "storage). Plans expire.",
      inputSchema: planChangeRequestSchema.extend({
        action: planChangeRequestSchema.shape.action.describe("The change to plan."),
        vmid: planChangeRequestSchema.shape.vmid.describe("The VM's id."),
        params: planChangeRequestSchema.shape.params.describe(
          "Action parameters; see the tool description.",
        ),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
      target: (a) => ({ vmid: a.vmid }),
    },
    async (args, caller) =>
      view(
        await gated(() =>
          services.gate.planChange(
            { actor: caller.actor, surface: "mcp" },
            { action: args.action, vmid: args.vmid, params: args.params ?? {} },
          ),
        ),
      ),
  );

  registerAuditedTool(
    host,
    "get_plan",
    {
      description: "Reads a plan: status, steps with task refs, outcome and expiry.",
      inputSchema: z.object({ planId: planIdSchema }),
      annotations: READ_ONLY,
      planId: (a) => a.planId,
    },
    async ({ planId }) => view(await gated(() => services.gate.getPlan(planId))),
  );

  registerAuditedTool(
    host,
    "apply_change",
    {
      description:
        "Applies an APPROVED plan. Refused for pending, rejected, expired, invalid or already " +
        "applied plans, and when the VM changed since planning. Runs on the server: returns when " +
        "the plan is final or after waitSec (default 20, max 60); if still applying, poll get_plan.",
      inputSchema: z.object({
        planId: planIdSchema,
        waitSec: z.number().int().min(0).max(60).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
      planId: (a) => a.planId,
    },
    async ({ planId, waitSec }, caller) =>
      view(
        await gated(() =>
          services.gate.applyChange(
            { actor: caller.actor, surface: "mcp" },
            planId,
            waitSec === undefined ? {} : { waitSec },
          ),
        ),
      ),
  );

  registerAuditedTool(
    host,
    "get_task_log",
    {
      description:
        "Reads the hypervisor task log of a plan's step (default: the latest step that started). " +
        "Lines captured during apply carry at, the server's receive time; later lines have at null. " +
        "Pass nextLine back as fromLine to read on.",
      inputSchema: z.object({
        planId: planIdSchema,
        step: z.number().int().min(0).optional(),
        fromLine: z.number().int().min(0).optional(),
      }),
      annotations: READ_ONLY,
      planId: (a) => a.planId,
    },
    async ({ planId, step, fromLine }) => {
      const page = await gated(() =>
        services.gate.taskLog(planId, {
          ...(step !== undefined ? { step } : {}),
          ...(fromLine !== undefined ? { fromLine } : {}),
        }),
      );
      return { lines: page.lines, nextLine: page.nextLine, truncated: page.truncated };
    },
  );

  registerAuditedTool(
    host,
    "list_plans",
    {
      description: "Lists plans, newest first, optionally by status, VM or creation time.",
      inputSchema: z.object({
        status: z.enum(PLAN_STATUSES).optional(),
        vmid: z.number().int().positive().optional(),
        from: z.iso.datetime().optional(),
        to: z.iso.datetime().optional(),
        cursor: z.string().optional(),
      }),
      annotations: READ_ONLY,
    },
    async ({ status, vmid, from, to, cursor }) => {
      const res = await gated(() =>
        services.gate.listPlans(
          {
            ...(status ? { status } : {}),
            ...(vmid !== undefined ? { vmid } : {}),
            ...(from ? { from: new Date(from) } : {}),
            ...(to ? { to: new Date(to) } : {}),
          },
          { limit: 50, ...(cursor ? { cursor } : {}) },
        ),
      );
      return { plans: res.items.map(view), nextCursor: res.nextCursor };
    },
  );
};
