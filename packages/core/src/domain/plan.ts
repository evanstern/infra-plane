// Plan records and the plan state machine (data-model "Plan", "Plan state machine").
//
//   pending ──approve──▶ approved ──claim──▶ applying ──▶ applied (succeeded | failed | unknown)
//   pending ──reject──▶ rejected
//   pending | approved ──past expiresAt──▶ expired
//   approved ──drift or counter moved at claim──▶ invalid
//
// Every timestamp except createdAt is an ISO string: record stores revive only createdAt as a
// Date, so a Date field would compare as a string on one store and a Date on another.
import {
  type BackupEstimateView,
  type BackupPlanDisks,
  type BlastRadiusView,
  type CertRenewalPlanTarget,
  type DeployPreview,
  type DiscoveryPlanTarget,
  type DrillPlanTarget,
  type ErrorCode,
  type ExtPlanTarget,
  type HostCommandPlanTarget,
  type IacPlanTarget,
  type NetworkPlanTarget,
  type NodePlanTarget,
  PLAN_ACTIONS,
  type PlanAction,
  type PlanBrief,
  type PlanOutcome,
  type PlanStatus,
  type PlanStepKind,
  type PlanWarning,
  type StackPlanTarget,
  type StepStatus,
  type TaintRecord,
} from "@infra-plane/contracts";
import type { Actor } from "./audit.js";
import type { PlanFingerprint } from "./fingerprint.js";

export {
  type CertRenewalPlanTarget,
  type DiscoveryPlanTarget,
  type DrillPlanTarget,
  type ExtPlanTarget,
  type HostCommandPlanTarget,
  type IacPlanTarget,
  type NetworkPlanTarget,
  type NodePlanTarget,
  PLAN_ACTIONS,
  type PlanAction,
  type PlanOutcome,
  type PlanStatus,
  type StackPlanTarget,
  type StepStatus,
};
/** A step's kind: a plan action, or one of the drill family's own steps (spec 049). */
export type StepKind = PlanStepKind;

export interface PlanStep {
  readonly index: number;
  readonly kind: StepKind;
  readonly params: Readonly<Record<string, unknown>>;
  readonly status: StepStatus;
  readonly taskRef: string | null;
  readonly startedAt: string | null;
  readonly endedAt: string | null;
  readonly message: string | null;
}

/** The VM target. Records stored before the workload variant carry no `kind` and read as `vm`. */
export interface VmPlanTarget {
  readonly kind?: "vm";
  readonly adapter: string;
  readonly node: string;
  readonly vmid: number;
  readonly name: string;
}

/** The workload target (research R4). `vmid` is null for a host not placed on a VM. */
export interface WorkloadPlanTarget {
  readonly kind: "workload";
  readonly host: string;
  readonly stack: string;
  readonly workloadId: string;
  readonly workloadName: string;
  readonly vmid: number | null;
}

/** The mount target (spec 060): one declared client mount of a share. `vmid` is null when unplaced. */
export interface MountPlanTarget {
  readonly kind: "mount";
  readonly host: string;
  readonly mountPoint: string;
  /** `<instance>/<share>`. */
  readonly share: string;
  /** `<host>:<mountPoint>`. */
  readonly name: string;
  readonly vmid: number | null;
}

export type PlanTarget =
  | VmPlanTarget
  | WorkloadPlanTarget
  | MountPlanTarget
  | DrillPlanTarget
  | StackPlanTarget
  | NetworkPlanTarget
  | IacPlanTarget
  | ExtPlanTarget
  | HostCommandPlanTarget
  | NodePlanTarget
  | CertRenewalPlanTarget
  | DiscoveryPlanTarget;

export const isWorkloadTarget = (t: PlanTarget): t is WorkloadPlanTarget => t.kind === "workload";
export const isMountTarget = (t: PlanTarget): t is MountPlanTarget => t.kind === "mount";
export const isDrillTarget = (t: PlanTarget): t is DrillPlanTarget => t.kind === "drill";
export const isStackTarget = (t: PlanTarget): t is StackPlanTarget => t.kind === "stack";
export const isNetworkTarget = (t: PlanTarget): t is NetworkPlanTarget => t.kind === "network";
export const isIacTarget = (t: PlanTarget): t is IacPlanTarget => t.kind === "iac";
export const isNodeTarget = (t: PlanTarget): t is NodePlanTarget => t.kind === "node";
export const isExtTarget = (t: PlanTarget): t is ExtPlanTarget => t.kind === "ext";
export const isCertRenewalTarget = (t: PlanTarget): t is CertRenewalPlanTarget =>
  t.kind === "cert-renewal";
export const isDiscoveryTarget = (t: PlanTarget): t is DiscoveryPlanTarget =>
  t.kind === "discovery";
export const isHostCommandTarget = (t: PlanTarget): t is HostCommandPlanTarget =>
  t.kind === "host-command";

/** The name a plan's target goes by: a VM's name, a workload's, a drill target's or `<stack>`. */
export const planTargetName = (t: PlanTarget): string =>
  t.kind === "workload" ? t.workloadName : t.kind === "stack" ? t.stack : t.name;

export interface PlanRecord {
  readonly id: string;
  readonly version: number;
  readonly createdAt: Date;
  readonly action: PlanAction;
  readonly target: PlanTarget;
  /** Top-level copy of target.vmid so record-store `where` filters can match it. */
  readonly vmid: number | null;
  readonly params: Readonly<Record<string, unknown>>;
  readonly requestedBy: Actor;
  readonly fingerprint: PlanFingerprint;
  readonly steps: readonly PlanStep[];
  readonly destructive: boolean;
  /** What the operator should expect once the plan succeeds (FR-009). */
  readonly expectedResult: string;
  readonly status: PlanStatus;
  readonly expiresAt: string;
  readonly updatedAt: string;
  readonly approvalId: string | null;
  readonly outcome: PlanOutcome | null;
  readonly outcomeMessage: string | null;
  /** What the plan touches, computed once when it was made (spec 055); absent on older plans. */
  readonly blastRadius?: BlastRadiusView;
  /** What a stack plan shows before approval (spec 058): each preview the runner offers. */
  readonly previews?: readonly DeployPreview[];
  /** Warnings an approval must override (spec 081 D9); absent on plans without one. */
  readonly warnings?: readonly PlanWarning[];
  /** A backup plan's included and skipped disks (spec 081 D6); no device path. */
  readonly backupDisks?: BackupPlanDisks;
  /** A backup plan's size estimate (spec 081 D7). */
  readonly backupEstimate?: BackupEstimateView;
  /** The plan's brief (spec 140), built by the gate's family at plan time; absent on older plans. */
  readonly brief?: PlanBrief;
  /** The guard tainted the turn that proposed this plan (spec 173 D7): it needs full approval. */
  readonly taint?: TaintRecord;
  readonly [field: string]: unknown;
}

const LIVE: ReadonlySet<PlanStatus> = new Set(["pending", "approved"]);

export const isLive = (status: PlanStatus): boolean => LIVE.has(status);
export const isFinal = (status: PlanStatus): boolean => !LIVE.has(status) && status !== "applying";

/** Expiry is evaluated on read: a live plan past expiresAt is expired. Never touches applying. */
export const effectiveStatus = (plan: PlanRecord, now: Date): PlanStatus =>
  isLive(plan.status) && now.getTime() >= Date.parse(plan.expiresAt) ? "expired" : plan.status;

export type GateErrorCode = Extract<
  ErrorCode,
  | "not-found"
  | "bad-input"
  | "unsupported"
  | "precheck-failed"
  | "not-operator"
  | "not-pending"
  | "stale-version"
  | "not-approved"
  | "rejected"
  | "expired"
  | "invalid"
  | "already-claimed"
  | "already-applied"
  | "drift"
  | "unreachable"
  | "runtime.host_not_found"
  | "runtime.workload_not_found"
  | "runtime.unsupported"
  | "runtime.unreachable"
  | "health.bad_entity"
  | "hygiene.bad_entity"
  | "vm.disk_shrink"
  | "vm.disk_ceiling"
  | "catalog.conflict"
  | "catalog.not_found"
  | "catalog.read_only"
  | "catalog.invalid"
  | "household.note_invalid"
  | "host_access.conflict"
  | "host_access.not_found"
  | "host_access.read_only"
  | "host_access.invalid"
  | "models.conflict"
  | "models.not_found"
  | "models.invalid"
  | "models.not_local"
  | "models.in_use"
  | "models.unavailable"
  | "evals.draft_not_found"
  | "evals.draft_conflict"
  | "evals.draft_invalid"
  | "evals.source_invalid"
  | "evals.set_not_writable"
  | "evals.matrix_invalid"
  | "retro.conflict"
  | "retro.not_open"
  | "retro.needs_review"
  | "retro.capture_off"
  | "retro.capture_failed"
  | "memory.conflict"
  | "memory.not_pending"
  | "memory.needs_review"
  | "memory.blocked"
  | "memory.undo_expired"
  | "wiki.conflict"
  | "wiki.not_found"
  | "wiki.invalid"
  | "audit_export.conflict"
  | "audit_export.invalid"
  | "incident.not_found"
  | "incident.conflict"
  | "incident.invalid"
  | "incident.bad_state"
  | "incident.source_not_found"
  | "incident.not_deletable"
  | "postmortem.not_found"
  | "postmortem.no_store"
  | "postmortem.store_failed"
  | "postmortem.confirm_replace"
  | "backup_skip.conflict"
  | "backup_skip.not_found"
  | "backup_skip.invalid"
  | "plan.warning-not-overridden"
  | "plan.taint-not-reviewed"
  | "authz.denied"
  | "authz.last_owner"
  | "expiry.conflict"
  | "expiry.invalid"
  | "expiry.not_configured"
  | "mcp_upstream.conflict"
  | "mcp_upstream.not_found"
  | "mcp_upstream.read_only"
  | "mcp_upstream.invalid"
  | "delegation.unavailable"
  | "delegation.refused"
  | "mcp_bundle.conflict"
  | "mcp_bundle.not_found"
  | "mcp_bundle.invalid"
  | "sandbox.not_configured"
  | "sandbox.not_found"
  | "sandbox.limit"
  | "sandbox.image_not_allowed"
  | "sandbox.invalid"
  | "sandbox.unavailable"
  | "gateway.unknown_upstream"
  | "gateway.upstream_disabled"
  | "gateway.not_allowed"
  | "gateway.tool_not_allowed"
  | "gateway.method_not_allowed"
  | "gateway.upstream_unreachable"
  | "gateway.upstream_timeout"
  | "gateway.upstream_error"
  | "ext.not_offered"
  | "ext.schema_invalid"
  | "ext.arguments_invalid"
  | "logs.bad_query"
  | "logs.unplaced_entity"
  | "logs.store_refused"
  | "logs.no_native"
  | "logs.draft_failed"
  | "drift.not_found"
  | "dependencies.bad_entity"
  | "dependencies.not_found"
  | "agent.run_finished"
  | "secrets.bad_entity"
  | "deploy.no_runner"
  | "deploy.up_to_date"
  | "deploy.bad_entity"
  | "storage.bad_share"
  | "storage.unknown_share"
  | "storage.unknown_instance"
  | "storage.no_remount"
  | "storage.share_from_file"
  | "routes.up_to_date"
  | "dns.up_to_date"
  | "network.unknown_instance"
  | "iac.behind"
  | "iac.plan_stale"
  | "iac.plan_failed"
  | "iac.apply_unsupported"
  | "image.up_to_date"
  | "image.not_literal"
  | "image.has_proposal"
  | "image.unknown"
  | "forbidden"
>;

/** A refusal by the write gate. Surfaces map it to their own refusal (and audit it). */
export class GateError extends Error {
  constructor(
    readonly code: GateErrorCode,
    message: string,
    /** Optional structured detail a surface may send in the error envelope (never a secret). */
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "GateError";
  }
}

export const isGateError = (e: unknown): e is GateError => e instanceof GateError;

/** Why apply is refused for a plan in this (effective) status; null when apply may proceed. */
export const applyRefusal = (status: PlanStatus): GateError | null => {
  switch (status) {
    case "approved":
      return null;
    case "pending":
      return new GateError("not-approved", "plan is not approved");
    case "rejected":
      return new GateError("rejected", "plan was rejected");
    case "expired":
      return new GateError("expired", "plan has expired; plan the change again");
    case "invalid":
      return new GateError("invalid", "plan is invalid (the target changed); plan again");
    case "applying":
      return new GateError("already-claimed", "plan is already being applied");
    case "applied":
      return new GateError("already-applied", "plan was already applied");
  }
};

/**
 * Outcome of a finished run. A skipped step means the requested change was not made (a step
 * runs only after the previous one succeeded, FR-013), so failed or skipped → failed;
 * all succeeded → succeeded; otherwise (a step whose result is unknown) → unknown.
 */
export const outcomeOf = (steps: readonly PlanStep[]): PlanOutcome => {
  if (steps.some((s) => s.status === "failed" || s.status === "skipped")) return "failed";
  if (steps.every((s) => s.status === "succeeded")) return "succeeded";
  return "unknown";
};

export const newStep = (
  index: number,
  kind: StepKind,
  params: Readonly<Record<string, unknown>>,
): PlanStep => ({
  index,
  kind,
  params,
  status: "pending",
  taskRef: null,
  startedAt: null,
  endedAt: null,
  message: null,
});
