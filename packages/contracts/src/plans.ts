// Plans on the wire: statuses, actions, plan views and the plan routes' bodies.
import { z } from "zod";
import { actorSchema } from "./actor.js";
import { auditEntrySchema } from "./audit.js";
import {
  certRenewalFingerprintSchema,
  certRenewalPlanTargetSchema,
  isCertRenewPlanAction,
} from "./cert-renewal.js";
import { blastRadiusSchema } from "./dependencies.js";
import {
  deployPreviewSchema,
  isStackPlanAction,
  stackFingerprintSchema,
  stackPlanTargetSchema,
} from "./deploys.js";
import {
  discoveryFingerprintSchema,
  discoveryPlanTargetSchema,
  isDiscoveryPlanAction,
} from "./discovery.js";
import { taintRecordSchema } from "./guard.js";
import {
  hostCommandFingerprintSchema,
  hostCommandPlanTargetSchema,
  isHostCommandPlanAction,
} from "./host-command.js";
import {
  HOUSEKEEPING_NODE_PATTERN,
  isHousekeepingPlanAction,
  nodePlanTargetSchema,
  nodeRefreshFingerprintSchema,
} from "./host-housekeeping.js";
import { HOST_ENTITY_PATTERN, HOST_PATCH_SCOPES } from "./host-hygiene.js";
import { extFingerprintSchema, extPlanTargetSchema, isExtPlanAction } from "./mcp-gateway.js";
import {
  isNetworkPlanAction,
  networkFingerprintSchema,
  networkParamKey,
  networkPlanTargetSchema,
} from "./network.js";
import { iacFingerprintSchema, iacPlanTargetSchema, isIacPlanAction } from "./provisioning.js";
import { workloadFingerprintSchema, workloadPlanTargetSchema } from "./runtime.js";
import { mountFingerprintSchema, mountPlanTargetSchema, remountParamsSchema } from "./storage.js";

export const PLAN_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "expired",
  "invalid",
  "applying",
  "applied",
] as const;
export const PLAN_ACTIONS = [
  "vm.start",
  "vm.shutdown",
  "vm.reboot",
  "snapshot.create",
  "snapshot.rollback",
  "snapshot.delete",
  "vm.backup",
  "workload.restart",
  "workload.stop",
  "drill.run",
  "drill.cleanup",
  "vm.disk.grow",
  "stack.deploy",
  "stack.rollback",
  "storage.remount",
  "host.patch",
  "route.sync",
  "dns.sync",
  "iac.apply",
  "ext.call",
  "host.command",
  "node.updates.refresh",
  "cert.renew",
  "network.scan",
  "device.adopt",
  "device.ignore",
] as const;
/**
 * The steps of the drill family (spec 049). They are step kinds only: a plan is never requested
 * with one, so they are not in PLAN_ACTIONS.
 */
export const DRILL_STEP_KINDS = [
  "drill.restore",
  "drill.start",
  "drill.check",
  "drill.record",
  "drill.teardown",
] as const;
/** The step kinds of the host family (spec 063) that are not plan actions: a read-only re-collection. */
export const HOST_STEP_KINDS = ["hygiene.recollect"] as const;
export const PLAN_STEP_KINDS = [...PLAN_ACTIONS, ...DRILL_STEP_KINDS, ...HOST_STEP_KINDS] as const;
export const PLAN_OUTCOMES = ["succeeded", "failed", "unknown"] as const;
export const STEP_STATUSES = [
  "pending",
  "running",
  "succeeded",
  "failed",
  "skipped",
  "unknown",
] as const;
export const VM_STATUSES = ["running", "stopped", "paused", "unknown"] as const;

export const planStatusSchema = z.enum(PLAN_STATUSES);
export const planActionSchema = z.enum(PLAN_ACTIONS);
export const planStepKindSchema = z.enum(PLAN_STEP_KINDS);
export const planOutcomeSchema = z.enum(PLAN_OUTCOMES);
export const stepStatusSchema = z.enum(STEP_STATUSES);
export const vmStatusSchema = z.enum(VM_STATUSES);

export type PlanStatus = z.infer<typeof planStatusSchema>;
export type PlanAction = z.infer<typeof planActionSchema>;
export type PlanStepKind = z.infer<typeof planStepKindSchema>;
export type PlanOutcome = z.infer<typeof planOutcomeSchema>;
export type StepStatus = z.infer<typeof stepStatusSchema>;
export type VmStatus = z.infer<typeof vmStatusSchema>;

const params = z.record(z.string(), z.unknown());

/** Compression of a VM backup (spec 107): hypervisor-neutral names. */
export const BACKUP_COMPRESS_MODES = ["zstd", "gzip", "lzo", "none"] as const;
export const backupCompressSchema = z.enum(BACKUP_COMPRESS_MODES);
export type BackupCompress = z.infer<typeof backupCompressSchema>;

/**
 * Params of a `vm.backup` plan: the target storage, the mode (snapshot keeps the VM running) and
 * the compression (absent: the deployment's default, zstd unless IP_BACKUP_COMPRESS says otherwise).
 */
export const vmBackupParamsSchema = z.object({
  storage: z.string().min(1).optional(),
  mode: z.literal("snapshot").optional(),
  compress: backupCompressSchema.optional(),
});
export type VmBackupParams = z.infer<typeof vmBackupParamsSchema>;

export const planStepSchema = z.object({
  index: z.number(),
  kind: planStepKindSchema,
  params,
  status: stepStatusSchema,
  taskRef: z.string().nullable(),
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
  message: z.string().nullable(),
});
export type PlanStepView = z.infer<typeof planStepSchema>;

/** The VM target. Records stored before the workload variant carry no `kind` and read as `vm`. */
export const vmPlanTargetSchema = z.object({
  kind: z.literal("vm").optional(),
  adapter: z.string(),
  node: z.string(),
  vmid: z.number(),
  name: z.string(),
});

/**
 * The target of a `drill.cleanup` plan (spec 049): a throwaway target by its id in the drill pool.
 * `name` is its label, so readers that show a name need no special case; `vmid` is always null.
 */
export const drillPlanTargetSchema = z.object({
  kind: z.literal("drill"),
  targetId: z.string(),
  name: z.string(),
  vmid: z.null(),
  /** A `drill.run` of a service (spec 082): the subject `service:<name>`. */
  subject: z.string().optional(),
});
export type DrillPlanTarget = z.infer<typeof drillPlanTargetSchema>;

/**
 * A plan's target: a VM, a workload (spec 044, research R4), a client mount (spec 060), a drill
 * target (spec 049) or a stack (spec 058).
 */
export const planTargetSchema = z.union([
  vmPlanTargetSchema,
  workloadPlanTargetSchema,
  mountPlanTargetSchema,
  drillPlanTargetSchema,
  stackPlanTargetSchema,
  networkPlanTargetSchema,
  iacPlanTargetSchema,
  extPlanTargetSchema,
  hostCommandPlanTargetSchema,
  nodePlanTargetSchema,
  certRenewalPlanTargetSchema,
  discoveryPlanTargetSchema,
]);

export const fingerprintSchema = z.object({
  status: vmStatusSchema,
  node: z.string(),
  name: z.string(),
  lock: z.string().nullable(),
  configDigest: z.string().nullable(),
  targetCounter: z.number(),
  snapshotPresent: z.boolean().nullable(),
});

/**
 * The fingerprint of a drill plan (spec 049): the backup to restore and whether it still exists.
 * A `drill.cleanup` plan carries a null backup id and `backupExists: false`.
 */
export const drillFingerprintSchema = z.object({
  backupId: z.string().nullable(),
  backupExists: z.boolean(),
  targetCounter: z.number(),
  /** An archive drill (spec 082): the archive's size and sidecar hash at plan time. */
  archiveSize: z.number().nullable().optional(),
  archiveSha256: z.string().nullable().optional(),
});
export type DrillFingerprint = z.infer<typeof drillFingerprintSchema>;

/**
 * The fingerprint of a `host.patch` plan (spec 063): a hash of the pending set in scope, and how
 * many packages it holds. Drift means the set changed between plan and apply.
 */
export const hostPatchFingerprintSchema = z.object({
  pendingHash: z.string(),
  pending: z.number(),
  targetCounter: z.number(),
});
export type HostPatchFingerprint = z.infer<typeof hostPatchFingerprintSchema>;

/**
 * A plan's fingerprint: VM-shaped, the workload fingerprint, the mount fingerprint, the drill
 * fingerprint, the host-patch fingerprint or the stack fingerprint.
 */
export const planFingerprintSchema = z.union([
  fingerprintSchema,
  workloadFingerprintSchema,
  mountFingerprintSchema,
  drillFingerprintSchema,
  hostPatchFingerprintSchema,
  stackFingerprintSchema,
  networkFingerprintSchema,
  iacFingerprintSchema,
  extFingerprintSchema,
  hostCommandFingerprintSchema,
  nodeRefreshFingerprintSchema,
  certRenewalFingerprintSchema,
  discoveryFingerprintSchema,
]);

/**
 * A disk of a backup plan (spec 081 D6): a disk key and a size. `skipped` is the skip list's reason
 * or "marked in Proxmox, not on the list" for a disk the backup skips, and null for an included
 * disk. There is no device path: a path holds a serial number.
 */
export const planDiskSchema = z.object({
  key: z.string(),
  sizeBytes: z.number().nullable(),
  skipped: z.string().nullable(),
});
export type PlanDisk = z.infer<typeof planDiskSchema>;

export const backupPlanDisksSchema = z.object({
  included: z.array(planDiskSchema),
  skipped: z.array(planDiskSchema),
});
export type BackupPlanDisks = z.infer<typeof backupPlanDisksSchema>;

/** The size a backup is expected to have (spec 081 D7) and which figure was used. */
export const backupEstimateSchema = z.object({
  bytes: z.number(),
  basis: z.enum(["last-backup", "disk-sizes"]),
});
export type BackupEstimateView = z.infer<typeof backupEstimateSchema>;

/** A warning on a plan (spec 081 D9): the approval must name its code to override it. */
export const planWarningSchema = z.object({ code: z.string().min(1), message: z.string() });
export type PlanWarning = z.infer<typeof planWarningSchema>;

/** One fact of a plan's brief (spec 140): a label, a value in words, and optional fine print. */
export const planBriefFactSchema = z.object({
  label: z.string().min(1),
  /** Words a person uses: a backup is its time and size, not its file name. */
  value: z.string().min(1),
  /** The fine print: identifiers, file names, volume ids. */
  detail: z.string().min(1).optional(),
});
export type PlanBriefFact = z.infer<typeof planBriefFactSchema>;

/**
 * A plan's brief (spec 140): what a person reads before approving. Built by the gate from the
 * plan's own params and what its family read while planning; never written by a model.
 */
export const planBriefSchema = z.object({
  /** Plain words, no action id: "Restore drill of web-01". */
  title: z.string().min(1),
  /** One sentence on what will happen. */
  sentence: z.string().min(1),
  /** Three to six key facts. */
  facts: z.array(planBriefFactSchema).min(3).max(6),
});
export type PlanBrief = z.infer<typeof planBriefSchema>;

/** A plan as `planJson` serves it: every timestamp an ISO string. */
export const planSchema = z.object({
  id: z.string(),
  version: z.number(),
  createdAt: z.string(),
  action: planActionSchema,
  target: planTargetSchema,
  /** Null for a workload on a host not placed on a VM. */
  vmid: z.number().nullable(),
  params,
  requestedBy: actorSchema,
  fingerprint: planFingerprintSchema,
  steps: z.array(planStepSchema),
  destructive: z.boolean(),
  /** What the operator should expect once the plan succeeds. */
  expectedResult: z.string(),
  status: planStatusSchema,
  expiresAt: z.string(),
  updatedAt: z.string(),
  approvalId: z.string().nullable(),
  outcome: planOutcomeSchema.nullable(),
  outcomeMessage: z.string().nullable(),
  /** What the plan touches, computed when it was made (spec 055); absent on older plans. */
  blastRadius: blastRadiusSchema.optional(),
  /** What a stack plan shows before approval (spec 058): each preview the runner offers. */
  previews: z.array(deployPreviewSchema).optional(),
  /** Warnings an approval must override (spec 081); absent on plans without one. */
  warnings: z.array(planWarningSchema).optional(),
  /** A backup plan's disks (spec 081 D6); absent on older plans and on other actions. */
  backupDisks: backupPlanDisksSchema.optional(),
  /** A backup plan's size estimate (spec 081 D7); absent when none is known. */
  backupEstimate: backupEstimateSchema.optional(),
  /** The plan's brief (spec 140); absent on plans made before it. */
  brief: planBriefSchema.optional(),
  /**
   * Set when the guard tainted the turn that proposed the plan (spec 173 D7, D8): the plan then
   * needs a person's full approval on the plan page. Absent on a clean plan.
   */
  taint: taintRecordSchema.optional(),
});
export type PlanView = z.infer<typeof planSchema>;

/** Where an approval was given; absent on records from before spec 040 (read as the plan page). */
export const APPROVAL_VIA = ["chat", "plan-page", "runbook-run"] as const;
export const approvalViaSchema = z.enum(APPROVAL_VIA);
export type ApprovalVia = z.infer<typeof approvalViaSchema>;

/**
 * What a client may send as `via` on an approve or reject call. `runbook-run` is not in it: only
 * the runbook run service sets it, after the gate has matched the plan to the run's approval
 * (ADR-0131 decision 4).
 */
export const planDecisionViaSchema = z.enum(["chat", "plan-page"]);

/**
 * What the plan will do, as the plan holds it (spec 040): the raw action, its parameters and each
 * step. `command` and `diff` are set only where the adapter's own text is known without a new
 * adapter call; nothing is invented, so today they are absent.
 */
export const planRawChangeSchema = z.object({
  action: planActionSchema,
  params,
  steps: z.array(z.object({ index: z.number(), kind: planStepKindSchema, params })),
  command: z.string().optional(),
  diff: z.string().optional(),
});
export type PlanRawChange = z.infer<typeof planRawChangeSchema>;

export const approvalSchema = z.object({
  id: z.string(),
  version: z.number(),
  createdAt: z.string(),
  planId: z.string(),
  decision: z.enum(["approve", "reject"]),
  operator: z.object({ subject: z.string(), issuer: z.string(), displayName: z.string() }),
  planVersion: z.number(),
  decidedAt: z.string(),
  via: approvalViaSchema.optional(),
  /** The run approval that covered this plan (ADR-0131); set when `via` is `runbook-run`. */
  runApprovalId: z.string().optional(),
  /** The plan warnings the approval overrode (spec 081 D10); absent when it overrode none. */
  overriddenWarnings: z.array(z.string()).optional(),
  /** True when the proposer approved their own destructive plan because no other approver exists. */
  selfApproved: z.literal(true).optional(),
  /** Why the self-approval was allowed; present with `selfApproved`. */
  selfApprovedReason: z.string().optional(),
});
export type ApprovalView = z.infer<typeof approvalSchema>;

export const planDetailSchema = planSchema.extend({
  approval: approvalSchema.nullable(),
  /** The raw change of the plan; absent until the API serves it. */
  rawChange: planRawChangeSchema.optional(),
  /**
   * True when the signed-in person proposed this pending destructive plan and no other approver
   * exists: their approval is recorded as a self-approval (ADR-0100 decision 6).
   */
  soleApprover: z.boolean().optional(),
  trail: z.array(auditEntrySchema),
});
export type PlanDetailView = z.infer<typeof planDetailSchema>;

export const planPageSchema = z.object({
  plans: z.array(planSchema),
  nextCursor: z.string().nullable(),
});
export type PlanPage = z.infer<typeof planPageSchema>;

// ---- Requests -------------------------------------------------------------------------------
// Parsed at the API boundary before any operation runs (FR-012); the MCP tools reuse them (FR-013).
// Shape only: the write gate keeps its own rules (capability, params, precheck, status).

export const planIdSchema = z.string().min(1);
export const vmidSchema = z.number().int().positive();

/** Most snapshot names one `snapshot.delete` plan may hold (spec 050 D2). */
export const SNAPSHOT_DELETE_MAX_NAMES = 20;

export const WORKLOAD_PLAN_ACTIONS = ["workload.restart", "workload.stop"] as const;
export const isWorkloadPlanAction = (action: string): boolean =>
  (WORKLOAD_PLAN_ACTIONS as readonly string[]).includes(action);

export const STORAGE_PLAN_ACTIONS = ["storage.remount"] as const;
export const isStoragePlanAction = (action: string): boolean =>
  (STORAGE_PLAN_ACTIONS as readonly string[]).includes(action);

/** The restore-drill actions (spec 049): `drill.run` names a VM, `drill.cleanup` a target by param. */
export const DRILL_PLAN_ACTIONS = ["drill.run", "drill.cleanup"] as const;
export const isDrillPlanAction = (action: string): boolean =>
  (DRILL_PLAN_ACTIONS as readonly string[]).includes(action);

/** A service backup subject as a drill names it (spec 082): `service:<name>`, a plain folder name. */
export const SERVICE_SUBJECT = /^service:[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/** The host action (spec 063): `host.patch` names a VM by `vmid`, or a host entity by `host`. */
export const HOST_PLAN_ACTIONS = ["host.patch"] as const;
export const isHostPlanAction = (action: string): boolean =>
  (HOST_PLAN_ACTIONS as readonly string[]).includes(action);

/**
 * The shape of a plan request: VM actions name a `vmid`, the two workload actions (spec 044,
 * D4/D14) name a runtime `host` and a `workloadId`, the two stack actions (spec 058) a `host` and
 * a `stack`. Kept unrefined so a surface can extend it.
 */
export const planChangeShape = z.object({
  action: planActionSchema,
  vmid: vmidSchema.optional(),
  host: z.string().min(1).optional(),
  workloadId: z.string().min(1).optional(),
  stack: z.string().min(1).optional(),
  params: params.nullish(),
});

/** What each action family requires: a VM action a `vmid`, a workload action `host` and `workloadId`. */
export const refinePlanChange = (
  v: {
    action: string;
    vmid?: number | undefined;
    host?: string | undefined;
    workloadId?: string | undefined;
    stack?: string | undefined;
    params?: Readonly<Record<string, unknown>> | null | undefined;
  },
  ctx: z.core.$RefinementCtx,
): void => {
  if (v.action !== "stack.deploy" && v.action !== "stack.rollback" && v.stack !== undefined) {
    ctx.addIssue({
      code: "custom",
      path: ["stack"],
      message: "stack is only for stack actions",
    });
  }
  if (isIacPlanAction(v.action)) {
    // An apply names its proposal, or its workspace and the revision to apply, in params.
    for (const k of ["vmid", "host", "workloadId"] as const) {
      if (v[k] !== undefined)
        ctx.addIssue({
          code: "custom",
          path: [k],
          message: `${v.action} takes params.proposal or params.workspace and params.revision, not ${k}`,
        });
    }
    const str = (k: string) => {
      const x = v.params?.[k];
      return typeof x === "string" && x.length > 0 ? x : null;
    };
    if (str("proposal") === null && (str("workspace") === null || str("revision") === null)) {
      ctx.addIssue({
        code: "custom",
        path: ["params"],
        message: `${v.action} takes params.proposal, or params.workspace and params.revision`,
      });
    }
  } else if (isHostCommandPlanAction(v.action)) {
    // A runbook command names its host and runs only from a runbook run (spec 119): `host` is the
    // entity; the text, timeout and the run step ride in params.
    for (const k of ["vmid", "workloadId"] as const) {
      if (v[k] !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: [k],
          message: `${v.action} takes host (vm:<vmid> or node:<name>), not ${k}`,
        });
      }
    }
    if (v.host === undefined) {
      ctx.addIssue({ code: "custom", path: ["host"], message: `host is required for ${v.action}` });
    }
  } else if (isHousekeepingPlanAction(v.action)) {
    // A package-list refresh names its hypervisor node in params (spec 110); no VM, host or workload.
    for (const k of ["vmid", "host", "workloadId"] as const) {
      if (v[k] !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: [k],
          message: `${v.action} takes params.node, not ${k}`,
        });
      }
    }
    const node = v.params?.node;
    if (typeof node !== "string" || !HOUSEKEEPING_NODE_PATTERN.test(node)) {
      ctx.addIssue({
        code: "custom",
        path: ["params", "node"],
        message: `${v.action} takes params.node: the hypervisor node name`,
      });
    }
  } else if (isDiscoveryPlanAction(v.action)) {
    // Discovery plans name their subject in params (spec 129); no VM, host or workload.
    for (const k of ["vmid", "host", "workloadId"] as const) {
      if (v[k] !== undefined) {
        ctx.addIssue({ code: "custom", path: [k], message: `${v.action} takes params, not ${k}` });
      }
    }
    const need = v.action === "network.scan" ? "subnet" : "key";
    const value = v.params?.[need];
    if (typeof value !== "string" || value.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["params", need],
        message: `${v.action} takes params.${need}`,
      });
    }
  } else if (isCertRenewPlanAction(v.action)) {
    // A renewal names the expiry item in params.item (spec 111); no VM, host or workload.
    for (const k of ["vmid", "host", "workloadId"] as const) {
      if (v[k] !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: [k],
          message: `${v.action} takes params.item (an expiry item id), not ${k}`,
        });
      }
    }
    const item = v.params?.item;
    if (typeof item !== "string" || item.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["params", "item"],
        message: `${v.action} takes params.item, the expiry item to renew`,
      });
    }
  } else if (isExtPlanAction(v.action)) {
    // A pass-through call names its server and tool in params (spec 078 D5); no VM, host or workload.
    for (const k of ["vmid", "host", "workloadId"] as const) {
      if (v[k] !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: [k],
          message: `${v.action} takes params.server and params.tool, not ${k}`,
        });
      }
    }
    for (const k of ["server", "tool"] as const) {
      const value = v.params?.[k];
      if (typeof value !== "string" || value.length === 0) {
        ctx.addIssue({
          code: "custom",
          path: ["params", k],
          message: `${v.action} takes params.${k}`,
        });
      }
    }
  } else if (isNetworkPlanAction(v.action)) {
    // A sync names its instance in params: `proxy` for route.sync, `dns` for dns.sync.
    for (const k of ["vmid", "host", "workloadId"] as const) {
      if (v[k] !== undefined)
        ctx.addIssue({
          code: "custom",
          path: [k],
          message: `${v.action} takes params.${networkParamKey(v.action)}, not ${k}`,
        });
    }
    const instance = v.params?.[networkParamKey(v.action)];
    if (typeof instance !== "string" || instance.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["params", networkParamKey(v.action)],
        message: `${v.action} takes params.${networkParamKey(v.action)}: the instance id`,
      });
    }
  } else if (isStackPlanAction(v.action)) {
    for (const k of ["host", "stack"] as const) {
      if (v[k] === undefined)
        ctx.addIssue({ code: "custom", path: [k], message: `${k} is required for ${v.action}` });
    }
    for (const k of ["vmid", "workloadId"] as const) {
      if (v[k] !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: [k],
          message: `${v.action} takes host and stack, not ${k}`,
        });
      }
    }
    const revision = v.params?.revision;
    if (revision !== undefined && (typeof revision !== "string" || revision.length === 0)) {
      ctx.addIssue({
        code: "custom",
        path: ["params", "revision"],
        message: "params.revision must be a revision id",
      });
    }
    if (v.action === "stack.rollback" && revision === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["params", "revision"],
        message: "stack.rollback takes params.revision: the revision to return to",
      });
    }
  } else if (isStoragePlanAction(v.action)) {
    // A remount names its mount in `params` ({ host, mountPoint, share }), not at the top level.
    for (const k of ["vmid", "host", "workloadId"] as const) {
      if (v[k] !== undefined)
        ctx.addIssue({
          code: "custom",
          path: [k],
          message: `${v.action} takes host, mountPoint and share in params, not ${k}`,
        });
    }
    if (!remountParamsSchema.safeParse(v.params ?? {}).success) {
      ctx.addIssue({
        code: "custom",
        path: ["params"],
        message: `${v.action} needs params { host, mountPoint, share }`,
      });
    }
  } else if (v.action === "drill.cleanup") {
    // A clean-up names its target in params.targetId; no VM, host or workload.
    for (const k of ["vmid", "host", "workloadId"] as const) {
      if (v[k] !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: [k],
          message: `drill.cleanup takes params.targetId, not ${k}`,
        });
      }
    }
  } else if (v.action === "drill.run" && v.params?.subject !== undefined) {
    // A service drill (spec 082) names its subject in params; no VM, host or workload.
    for (const k of ["vmid", "host", "workloadId"] as const) {
      if (v[k] !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: [k],
          message: `drill.run takes vmid or params.subject, not ${k} with a subject`,
        });
      }
    }
    if (typeof v.params.subject !== "string" || !SERVICE_SUBJECT.test(v.params.subject)) {
      ctx.addIssue({
        code: "custom",
        path: ["params", "subject"],
        message: "params.subject must be service:<name>",
      });
    }
  } else if (isHostPlanAction(v.action)) {
    // One target: a VM by `vmid`, or a host entity (`vm:<vmid>`, `node:<name>`) by `host`. A node
    // passes here and is refused by the gate, which says why.
    if ((v.vmid === undefined) === (v.host === undefined)) {
      ctx.addIssue({
        code: "custom",
        path: ["vmid"],
        message: `${v.action} takes either vmid or host (vm:<vmid> or node:<name>)`,
      });
    }
    if (v.host !== undefined && !HOST_ENTITY_PATTERN.test(v.host)) {
      ctx.addIssue({
        code: "custom",
        path: ["host"],
        message: "host must be vm:<vmid> or node:<name>",
      });
    }
    if (v.workloadId !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["workloadId"],
        message: `${v.action} takes vmid or host, not workloadId`,
      });
    }
    const scope = v.params?.scope;
    if (typeof scope !== "string" || !(HOST_PATCH_SCOPES as readonly string[]).includes(scope)) {
      ctx.addIssue({
        code: "custom",
        path: ["params", "scope"],
        message: `${v.action} takes params.scope: ${HOST_PATCH_SCOPES.join(" or ")}`,
      });
    }
  } else if (isWorkloadPlanAction(v.action)) {
    for (const k of ["host", "workloadId"] as const) {
      if (v[k] === undefined)
        ctx.addIssue({ code: "custom", path: [k], message: `${k} is required for ${v.action}` });
    }
    if (v.vmid !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["vmid"],
        message: `${v.action} takes host and workloadId, not vmid`,
      });
    }
  } else {
    if (v.vmid === undefined)
      ctx.addIssue({ code: "custom", path: ["vmid"], message: `vmid is required for ${v.action}` });
    for (const k of ["host", "workloadId"] as const) {
      if (v[k] !== undefined)
        ctx.addIssue({ code: "custom", path: [k], message: `${k} is only for workload actions` });
    }
    if (v.action === "snapshot.delete") {
      // Shape only; the gate checks each name and that it exists (spec 050 D2).
      const names = v.params?.names;
      if (
        !Array.isArray(names) ||
        names.length < 1 ||
        names.length > SNAPSHOT_DELETE_MAX_NAMES ||
        !names.every((n) => typeof n === "string")
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["params", "names"],
          message: `snapshot.delete takes params.names: 1 to ${SNAPSHOT_DELETE_MAX_NAMES} snapshot names`,
        });
      }
    }
  }
};

/** POST /api/plans and the plan_change tool. */
export const planChangeRequestSchema = planChangeShape.superRefine(refinePlanChange);
export type PlanChangeRequest = z.infer<typeof planChangeRequestSchema>;

/** `:id` of /api/plans/:id and its verbs. */
export const planIdParamSchema = z.object({ id: planIdSchema });

/** POST /api/plans/:id/approve and /reject. */
export const planDecisionRequestSchema = z.object({
  planVersion: z.number(),
  /** Where the operator decided; absent means the plan page. */
  via: planDecisionViaSchema.optional(),
  /** Spec 081 D10: the codes of the plan's warnings that the operator overrides; approve only. */
  overrideWarnings: z.array(z.string().min(1)).max(20).optional(),
  /**
   * Spec 173 D8: the plan page sets it on approve, saying the operator saw the guard's reasons. A
   * plan the guard tainted is approved only with it, and never from the chat block or a run.
   */
  reviewedTaint: z.boolean().optional(),
});
export type PlanDecisionRequest = z.infer<typeof planDecisionRequestSchema>;

/** POST /api/plans/:id/apply. The body may be empty; the gate clamps `waitSec`. */
export const planApplyRequestSchema = z.object({ waitSec: z.number().optional() });
export type PlanApplyRequest = z.infer<typeof planApplyRequestSchema>;

/** GET /api/plans. Query values are strings; an unknown status or a non-integer vmid is ignored, as before. */
export const planListQuerySchema = z.object({
  status: z.string().optional(),
  vmid: z.string().optional(),
  cursor: z.string().optional(),
});
export type PlanListQuery = z.infer<typeof planListQuerySchema>;

/**
 * The frames of GET /api/plans/:id/log (server-sent events, ADR-0021). The `line` frame carries
 * the step, the line number the source gave, its text, and a receive time when the line has one.
 */
export const planLogLineFrameSchema = z.object({
  step: z.number().int().nonnegative(),
  n: z.number().int().nonnegative(),
  text: z.string(),
  at: z.string().optional(),
});
export type PlanLogLineFrame = z.infer<typeof planLogLineFrameSchema>;

/** Sent once per step when the stored log was cut; `after` counts the timed lines served so far. */
export const planLogTruncatedFrameSchema = z.object({
  step: z.number().int().nonnegative(),
  after: z.number().int().nonnegative(),
});
export type PlanLogTruncatedFrame = z.infer<typeof planLogTruncatedFrameSchema>;

/** Sent once, when the plan is final; the stream then closes. */
export const planLogEndFrameSchema = z.object({
  status: planStatusSchema,
  outcome: planOutcomeSchema.nullable(),
});
export type PlanLogEndFrame = z.infer<typeof planLogEndFrameSchema>;
