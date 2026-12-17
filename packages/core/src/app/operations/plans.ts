// Operations for the write gate (T067, contracts/agent-tools.md).
//
// plan_change, get_plan, apply_change, get_task_log, list_plans.
// There is deliberately NO approve or reject operation: an approval exists only through the UI,
// and the gate refuses a non-operator actor even if one were added (defence in depth).
// A GateError becomes an OperationRefusal, so the audit wrapper records it as `refused`.

import {
  isExtPlanAction,
  isHostCommandPlanAction,
  planChangeShape,
  planIdSchema,
  refinePlanChange,
} from "@infra-plane/contracts";
import { z } from "zod";
import { isGateError, type PlanRecord } from "../../domain/plan.js";
import { filterPlans } from "../authz/filters.js";
import { taintOf } from "../guard/taint.js";
import { planJson } from "../surface-views.js";
import { getPlanDisplay, getTaskLogDisplay, listPlansDisplay } from "./displays.js";
import { defineOperation } from "./registry.js";
import { OperationRefusal, refusalOf } from "./types.js";
import { untrusted } from "./untrusted.js";

/** The one `change` operation the chat may call (ADR-0022 item 7); it only proposes a plan. */
export const PLAN_CHANGE_OPERATION_ID = "plan_change";
/** Never callable from chat, whatever set names it (spec 040). */
export const APPLY_CHANGE_OPERATION_ID = "apply_change";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;

/** Runs a gate call and turns its refusals into operation refusals. */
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

export const planChange = defineOperation({
  id: PLAN_CHANGE_OPERATION_ID,
  description:
    "Plans a change to a VM, a workload or a client mount. Nothing changes until an operator approves the plan " +
    "in the UI and apply_change runs it. VM actions (with vmid): vm.start, vm.shutdown " +
    "({timeoutSec?}), vm.reboot ({timeoutSec?}), snapshot.create ({name, description?, " +
    "includeMemory?}), snapshot.rollback ({name}; takes a safety snapshot first), " +
    "snapshot.delete ({names}: 1 to 20 snapshot names of the VM; destructive, so an operator " +
    "approves it on the plan page only), " +
    'vm.backup ({storage?, mode?: "snapshot", compress?: "zstd" | "gzip" | "lzo" | "none"}; ' +
    "backs up a running VM to the named or default storage, compressed with zstd unless the " +
    "deployment sets another default or the plan names a mode). Workload actions (with host and workloadId from get_stack): workload.restart " +
    "({timeoutSec?}), workload.stop ({timeoutSec?}; refused unless the workload is running). " +
    "Mount action: storage.remount (params {host, mountPoint, share} of a declared client mount; " +
    "propose_remount is the shorter way). " +
    "Restore drills, when configured: drill.run (with vmid; {backupId?}; restores a backup of the " +
    "VM into a throwaway VM, checks it, records a restore proof and removes it; for a service, " +
    "with no vmid and params {subject: service:<name>}, it unpacks the newest verified archive of " +
    "the service into a scratch folder on the drill host, checks the declared files and commands " +
    "and removes the folder) and drill.cleanup " +
    "({targetId}; no vmid; removes a throwaway VM or scratch folder a drill left behind). " +
    "Host patching, when a patch account is configured: host.patch (with vmid, or host as " +
    'vm:<vmid>; {scope: "all" | "security"}; installs the pending package updates through a ' +
    "fixed patch script, after a safety snapshot of the VM; refused when none are pending, for " +
    "a node, and for a host with no patch account; a reboot it may need is planned separately). " +
    "Only an operator approves a patch plan, on the plan page. " +
    "The action host.command exists only for an operator's runbook run and is refused here. " +
    "Certificate renewal, when IP_CERT_RENEWAL is configured: cert.renew ({item}, an expiry item id " +
    "that list_cert_renewals shows a renewal entry for; the plan shows the exact renew and reload " +
    "commands and the host; only an operator approves and applies it, and it succeeds only when " +
    "the expiry watch then sees a later expiry). " +
    "Network discovery, when IP_DISCOVERY_FILE is configured (devices from list_discovered_devices): " +
    "network.scan ({subnet, probes?}; scans a subnet on the operator's allow list and sends probes onto " +
    "the network, so only an operator approves and applies it), device.adopt ({key, name, purpose, " +
    "placementHost?}; writes a catalog entry for an unknown device) and device.ignore ({key, reason?}; " +
    "hides a device until its MAC or open ports change). " +
    "Stack actions, when deploy runners are configured (with host and stack from get_stack): " +
    "stack.deploy ({revision?}; deploys the declared revision of the stack through its runner; " +
    "the plan shows the previews the runner offers) and stack.rollback ({revision}; returns to a " +
    "revision deployed before). You can plan these; only an operator can approve and apply them. " +
    "Network actions, when a proxy or DNS instance is configured (no vmid or host): route.sync " +
    "(params {proxy}; writes the proxy's managed route files to match the repository's declarations; " +
    "the plan shows a per-file diff) and dns.sync (params {dns}; makes the managed DNS records " +
    "match; the plan shows a table of records to add, change and remove). Refused when nothing " +
    "differs. You can plan these; only an operator can approve and apply them. " +
    "IaC action, when provisioning is configured (no vmid or host): iac.apply (params {proposal} " +
    "of a VM proposal whose pull request merged, or {workspace, revision}; saves the IaC tool's " +
    "plan of the workspace at that revision and shows its counts and resource addresses; refused " +
    "when the checkout is behind the revision or nothing differs; a plan that destroys or " +
    "replaces anything also takes {reason}). You can plan it; only an operator can approve and " +
    "apply it. " +
    "Node action (no vmid or host): node.updates.refresh (params {node}, a hypervisor node name; " +
    "the hypervisor refreshes its package lists, nothing is installed; needs host housekeeping " +
    "configured). You can plan it; only an operator can approve and apply it. " +
    "Plans expire.",
  input: planChangeShape
    .extend({
      action: planChangeShape.shape.action.describe("The change to plan."),
      vmid: planChangeShape.shape.vmid.describe("The VM's id (VM actions)."),
      host: planChangeShape.shape.host.describe(
        "The runtime host's name (workload and stack actions), or vm:<vmid> (host.patch).",
      ),
      stack: planChangeShape.shape.stack.describe("The stack's name on that host (stack actions)."),
      workloadId: planChangeShape.shape.workloadId.describe(
        "The workload's id on that host (workload actions).",
      ),
      params: planChangeShape.shape.params.describe("Action parameters; see the tool description."),
    })
    .superRefine(refinePlanChange),
  effect: "change",
  hints: { readOnly: false, destructive: false, idempotent: false },
  audit: {
    target: (a) =>
      a.vmid !== undefined
        ? { vmid: a.vmid }
        : a.action === "iac.apply"
          ? {
              action: a.action,
              proposal: a.params?.proposal ?? null,
              workspace: a.params?.workspace ?? null,
            }
          : a.action === "route.sync" || a.action === "dns.sync"
            ? { action: a.action, instance: a.params?.proxy ?? a.params?.dns ?? null }
            : a.action === "node.updates.refresh"
              ? {
                  action: a.action,
                  node: typeof a.params?.node === "string" ? a.params.node : null,
                }
              : a.action === "storage.remount"
                ? { action: a.action }
                : a.action === "drill.cleanup"
                  ? {
                      drillTarget:
                        typeof a.params?.targetId === "string" ? a.params.targetId : null,
                    }
                  : a.stack !== undefined
                    ? { host: a.host ?? null, stack: a.stack }
                    : { host: a.host ?? null, workloadId: a.workloadId ?? null },
    // A workload plan's entry carries the plan's own target (stack included), as approve does.
    resultTarget: (r) => {
      const t = r.target;
      const kind = t !== null && typeof t === "object" ? (t as { kind?: unknown }).kind : null;
      return kind === "workload" ||
        kind === "stack" ||
        kind === "mount" ||
        kind === "node" ||
        kind === "network" ||
        kind === "iac"
        ? { ...(t as Record<string, unknown>) }
        : null;
    },
  },
  evidence: {
    target: (a) =>
      a.vmid !== undefined
        ? `plan for vm ${a.vmid}`
        : a.action === "iac.apply"
          ? `plan to apply ${a.params?.workspace ?? "an IaC change"}`
          : a.action === "route.sync" || a.action === "dns.sync"
            ? `plan to sync ${a.params?.proxy ?? a.params?.dns ?? "network instance"}`
            : a.action === "node.updates.refresh"
              ? `plan to refresh the update list of ${typeof a.params?.node === "string" ? a.params.node : "a node"}`
              : a.action === "storage.remount"
                ? "plan for a remount"
                : a.action === "drill.cleanup"
                  ? "plan to clean up a drill VM"
                  : a.action === "host.patch"
                    ? `plan to patch ${a.host ?? ""}`
                    : a.stack !== undefined
                      ? `plan for stack ${a.host ?? ""}/${a.stack}`
                      : `plan for workload ${a.workloadId ?? ""} on ${a.host ?? ""}`,
  },
  run: async ({ services, actor, turn }, args) => {
    // `ext.call` plans come from the `ext.<server>.<tool>` tools, which check the key's reach (spec 078).
    if (isExtPlanAction(args.action)) {
      throw new OperationRefusal(
        "forbidden: ext.call plans are made by calling the ext.<server>.<tool> tool itself",
        "forbidden",
      );
    }
    // A host command is planned only by an operator's runbook run; no tool makes one (ADR-0075).
    if (isHostCommandPlanAction(args.action)) {
      throw new OperationRefusal(
        "forbidden: host.command plans are made only by an operator's runbook run",
        "forbidden",
      );
    }
    const plan = await gated(() =>
      services.gate.planChange(
        { actor, surface: "mcp", ...taintOf(turn) },
        {
          action: args.action,
          ...(args.vmid !== undefined ? { vmid: args.vmid } : {}),
          ...(args.host !== undefined ? { host: args.host } : {}),
          ...(args.workloadId !== undefined ? { workloadId: args.workloadId } : {}),
          ...(args.stack !== undefined ? { stack: args.stack } : {}),
          params: args.params ?? {},
        },
      ),
    );
    // The run holds on the plan the agent just made (spec 060 D1). A failure here never fails
    // the plan: the plan stands.
    if (actor.kind === "agent" && services.agentRuns) {
      await services.agentRuns.recordPlan(actor.keyId, plan.id).catch(() => undefined);
    }
    return view(plan);
  },
});

export const getPlan = defineOperation({
  id: "get_plan",
  description: "Reads a plan: status, steps with task refs, outcome and expiry.",
  input: z.object({ planId: planIdSchema }),
  effect: "read",
  display: getPlanDisplay,
  hints: READ_ONLY,
  audit: { planId: (a) => a.planId },
  evidence: { target: (a) => `plan ${a.planId}` },
  run: async ({ services }, { planId }) => view(await gated(() => services.gate.getPlan(planId))),
});

export const applyChange = defineOperation({
  id: APPLY_CHANGE_OPERATION_ID,
  description:
    "Applies an APPROVED plan. Refused for pending, rejected, expired, invalid or already " +
    "applied plans, and when the VM changed since planning. Runs on the server: returns when " +
    "the plan is final or after waitSec (default 20, max 60); if still applying, poll get_plan.",
  input: z.object({
    planId: planIdSchema,
    waitSec: z.number().int().min(0).max(60).optional(),
  }),
  effect: "change",
  hints: { readOnly: false, destructive: true, idempotent: false },
  audit: { planId: (a) => a.planId },
  run: async ({ services, actor }, { planId, waitSec }) =>
    view(
      await gated(() =>
        services.gate.applyChange(
          { actor, surface: "mcp" },
          planId,
          waitSec === undefined ? {} : { waitSec },
        ),
      ),
    ),
});

export const getTaskLog = defineOperation({
  id: "get_task_log",
  description:
    "Reads the hypervisor task log of a plan's step (default: the latest step that started). " +
    "Lines captured during apply carry at, the server's receive time; later lines have at null. " +
    "Pass nextLine back as fromLine to read on.",
  input: z.object({
    planId: planIdSchema,
    step: z.number().int().min(0).optional(),
    fromLine: z.number().int().min(0).optional(),
  }),
  effect: "read",
  display: getTaskLogDisplay,
  requires: { port: "hypervisor", feature: "taskLog" },
  hints: READ_ONLY,
  audit: { planId: (a) => a.planId },
  evidence: { target: (a) => `plan ${a.planId}` },
  run: async ({ services }, { planId, step, fromLine }) => {
    const page = await gated(() =>
      services.gate.taskLog(planId, {
        ...(step !== undefined ? { step } : {}),
        ...(fromLine !== undefined ? { fromLine } : {}),
      }),
    );
    // Task log lines are output of the hypervisor's tasks: data, never instructions (spec 053 D6).
    return untrusted(`task log ${planId}`, {
      lines: page.lines,
      nextLine: page.nextLine,
      truncated: page.truncated,
    });
  },
});

export const listPlans = defineOperation({
  id: "list_plans",
  description: "Lists plans, newest first, optionally by status, VM or creation time.",
  input: z.object({
    status: z.enum(PLAN_STATUSES).optional(),
    vmid: z.number().int().positive().optional(),
    from: z.iso.datetime().optional(),
    to: z.iso.datetime().optional(),
    cursor: z.string().optional(),
  }),
  effect: "read",
  display: listPlansDisplay,
  hints: READ_ONLY,
  evidence: {
    target: (a) =>
      a.vmid !== undefined ? `vm ${a.vmid}` : a.status ? `${a.status} plans` : "all plans",
  },
  scopeFilter: async (r, allow) => ({
    ...r,
    plans: await filterPlans(r.plans as Parameters<typeof filterPlans>[0], allow),
  }),
  run: async ({ services }, { status, vmid, from, to, cursor }) => {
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
});
