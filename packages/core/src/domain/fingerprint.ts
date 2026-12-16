// Fingerprint of a target VM (data-model "Fingerprint"). Captured at plan time, recomputed
// immediately before the claim; apply is refused unless every field matches.
// Both captures MUST come from HypervisorPort.getVm: list reads may omit fields (for example a
// null configDigest), and mixing the two reads would make every plan look drifted.
import type { DiscoveryFingerprint, NodeRefreshFingerprint } from "@infra-plane/contracts";
import type { Vm, VmStatus } from "../ports/hypervisor.js";
import type { MountState, ProbedMount } from "../ports/mount-probe.js";
import type { Workload } from "../ports/workload-runtime.js";

export interface Fingerprint {
  readonly status: VmStatus;
  readonly node: string;
  readonly name: string;
  readonly lock: string | null;
  readonly configDigest: string | null;
  /** infra-plane's per-target counter, bumped by every claim against the target. */
  readonly targetCounter: number;
  /** Rollback only: the target snapshot exists. Null for every other action. */
  readonly snapshotPresent: boolean | null;
}

export const FINGERPRINT_FIELDS = [
  "status",
  "node",
  "name",
  "lock",
  "configDigest",
  "targetCounter",
  "snapshotPresent",
] as const satisfies readonly (keyof Fingerprint)[];

export const captureFingerprint = (
  vm: Vm,
  targetCounter: number,
  snapshotPresent: boolean | null = null,
): Fingerprint => ({
  status: vm.status,
  node: vm.ref.node,
  name: vm.name,
  lock: vm.lock,
  configDigest: vm.configDigest,
  targetCounter,
  snapshotPresent,
});

/**
 * Names of the fields that differ. A missing VM (null) is drift on its own: ["missing"].
 * An empty array means no drift.
 */
export const driftFields = (planned: Fingerprint, current: Fingerprint | null): string[] => {
  if (current === null) return ["missing"];
  return FINGERPRINT_FIELDS.filter((f) => planned[f] !== current[f]);
};

/** Fingerprint of a target workload (spec 044, data-model "Workload fingerprint"). */
export interface WorkloadFingerprint {
  readonly workloadId: string;
  readonly imageRef: string | null;
  readonly imageDigest: string | null;
  /** Recorded for the operator; a state change is a precheck matter, never drift. */
  readonly state: Workload["state"];
  readonly targetCounter: number;
}

/** Fingerprint of a target client mount (spec 060, `storage.remount`). */
export interface MountFingerprint {
  readonly host: string;
  readonly mountPoint: string;
  readonly share: string;
  /** The mount's source as the probe read it, for example `nas.example.internal:/volume1/media`. */
  readonly source: string | null;
  /** Recorded for the operator; a state change is a precheck matter, never drift. */
  readonly state: MountState;
  readonly targetCounter: number;
}

export const MOUNT_DRIFT_FIELDS = [
  "host",
  "mountPoint",
  "share",
  "source",
  "targetCounter",
] as const satisfies readonly (keyof MountFingerprint)[];

/** Names of the drift fields that differ; a mount that is no longer declared (null) is ["missing"]. */
export const mountDriftFields = (
  planned: MountFingerprint,
  current: MountFingerprint | null,
): string[] => {
  if (current === null) return ["missing"];
  return MOUNT_DRIFT_FIELDS.filter((f) => planned[f] !== current[f]);
};

export const captureMountFingerprint = (
  m: { readonly host: string; readonly mountPoint: string; readonly share: string },
  probed: ProbedMount,
  targetCounter: number,
): MountFingerprint => ({
  host: m.host,
  mountPoint: m.mountPoint,
  share: m.share,
  source: probed.source,
  state: probed.state,
  targetCounter,
});

/**
 * Fingerprint of a drill plan (spec 049): the backup to restore and whether it still exists.
 * Drift means the backup was pruned. A clean-up plan holds a null backup and `false`.
 */
export interface DrillFingerprint {
  readonly backupId: string | null;
  readonly backupExists: boolean;
  readonly targetCounter: number;
  /** An archive drill (spec 082): the archive's size and sidecar hash; a change is drift. */
  readonly archiveSize?: number | null;
  readonly archiveSha256?: string | null;
  /**
   * A VM drill (spec 140): whether the temporary VM id chosen at plan time is still free. It is
   * `true` in the plan; taken at apply time reads `false`, which is drift.
   */
  readonly targetFree?: boolean;
}

/**
 * Fingerprint of a `host.patch` plan (spec 063): a hash of the pending set in scope, and how many
 * packages it holds. Drift means the set changed between plan and apply.
 */
export interface HostPatchFingerprint {
  readonly pendingHash: string;
  readonly pending: number;
  readonly targetCounter: number;
}

/**
 * Fingerprint of a stack plan (spec 058, R5): the revision the source declared at plan time and the
 * sorted image refs the stack's workloads ran. Drift on either, or a claim on the stack since,
 * refuses the apply.
 */
export interface StackFingerprint {
  readonly host: string;
  readonly stack: string;
  readonly revision: string;
  readonly images: readonly string[];
  readonly targetCounter: number;
}

/**
 * Fingerprint of a network plan (spec 074, R5): a hash of the instance's sorted live state, a hash
 * of the declared state it was compared with, and the per-target counter.
 */
export interface NetworkFingerprint {
  readonly instance: string;
  readonly role: "proxy" | "dns";
  readonly liveHash: string;
  readonly desiredHash: string;
  readonly targetCounter: number;
}

export const NETWORK_DRIFT_FIELDS = [
  "liveHash",
  "desiredHash",
  "targetCounter",
] as const satisfies readonly (keyof NetworkFingerprint)[];

/** Names of the drift fields that differ; an instance that is no longer configured (null) is ["missing"]. */
export const networkDriftFields = (
  planned: NetworkFingerprint,
  current: NetworkFingerprint | null,
): string[] => {
  if (current === null) return ["missing"];
  return NETWORK_DRIFT_FIELDS.filter((f) => planned[f] !== current[f]);
};

/**
 * Fingerprint of an IaC apply plan (spec 076): the workspace, the checkout's HEAD when the plan
 * was saved, the saved plan's hash and the per-workspace counter. A moved checkout, a replaced
 * plan or an earlier apply all show as drift.
 */
export interface IacFingerprint {
  readonly workspace: string;
  readonly revision: string;
  readonly planHash: string;
  readonly targetCounter: number;
}

export const IAC_DRIFT_FIELDS = [
  "revision",
  "planHash",
  "targetCounter",
] as const satisfies readonly (keyof IacFingerprint)[];

export const iacDriftFields = (
  planned: IacFingerprint,
  current: IacFingerprint | null,
): string[] => {
  if (current === null) return ["missing"];
  return IAC_DRIFT_FIELDS.filter((f) => planned[f] !== current[f]);
};

/**
 * Fingerprint of an `ext.call` plan (spec 078): a hash of the arguments, whether the tool is still
 * offered as a `change` tool, and the per-target counter.
 */
export interface ExtFingerprint {
  readonly server: string;
  readonly tool: string;
  readonly argsSha256: string;
  readonly offered: boolean;
  readonly targetCounter: number;
}

export const EXT_DRIFT_FIELDS = [
  "argsSha256",
  "offered",
  "targetCounter",
] as const satisfies readonly (keyof ExtFingerprint)[];

/** Names of the drift fields that differ; a server that is gone (null) is ["missing"]. */
export const extDriftFields = (
  planned: ExtFingerprint,
  current: ExtFingerprint | null,
): string[] => {
  if (current === null) return ["missing"];
  return EXT_DRIFT_FIELDS.filter((f) => planned[f] !== current[f]);
};

/**
 * Fingerprint of a `host.command` plan (spec 119): a hash of the command text, the timeout, the
 * runbook account's user and whether the host still has one, and the per-target counter.
 */
export interface HostCommandFingerprint {
  readonly commandSha256: string;
  readonly timeoutSec: number;
  readonly account: string;
  readonly accountPresent: boolean;
  readonly targetCounter: number;
}

export const HOST_COMMAND_DRIFT_FIELDS = [
  "commandSha256",
  "timeoutSec",
  "account",
  "accountPresent",
  "targetCounter",
] as const satisfies readonly (keyof HostCommandFingerprint)[];

/** Names of the drift fields that differ; a host that is gone (null) is ["missing"]. */
export const hostCommandDriftFields = (
  planned: HostCommandFingerprint,
  current: HostCommandFingerprint | null,
): string[] => {
  if (current === null) return ["missing"];
  return HOST_COMMAND_DRIFT_FIELDS.filter((f) => planned[f] !== current[f]);
};

/**
 * Fingerprint of a `cert.renew` plan (spec 111): the expiry item's not-after as the expiry watch
 * last read it, a hash of the renew and reload argv lists, the timeout, the account's user and the
 * per-target counter. A certificate renewed elsewhere since the plan moves not-after: drift.
 */
export interface CertRenewalFingerprint {
  readonly notAfter: string;
  readonly commandsSha256: string;
  readonly timeoutSec: number;
  readonly account: string;
  readonly targetCounter: number;
}

export const CERT_RENEWAL_DRIFT_FIELDS = [
  "notAfter",
  "commandsSha256",
  "timeoutSec",
  "account",
  "targetCounter",
] as const satisfies readonly (keyof CertRenewalFingerprint)[];

/** Names of the drift fields that differ; an entry or item that is gone (null) is ["missing"]. */
export const certRenewalDriftFields = (
  planned: CertRenewalFingerprint,
  current: CertRenewalFingerprint | null,
): string[] => {
  if (current === null) return ["missing"];
  return CERT_RENEWAL_DRIFT_FIELDS.filter((f) => planned[f] !== current[f]);
};

/** What a plan's fingerprint can be. */
export type PlanFingerprint =
  | Fingerprint
  | WorkloadFingerprint
  | MountFingerprint
  | DrillFingerprint
  | HostPatchFingerprint
  | StackFingerprint
  | NetworkFingerprint
  | IacFingerprint
  | ExtFingerprint
  | HostCommandFingerprint
  | NodeRefreshFingerprint
  | DiscoveryFingerprint
  | CertRenewalFingerprint;

export const HOST_PATCH_DRIFT_FIELDS = [
  "pendingHash",
  "pending",
  "targetCounter",
] as const satisfies readonly (keyof HostPatchFingerprint)[];

/** Names of the drift fields that differ; a host with no readable state (null) is ["missing"]. */
export const hostPatchDriftFields = (
  planned: HostPatchFingerprint,
  current: HostPatchFingerprint | null,
): string[] => {
  if (current === null) return ["missing"];
  return HOST_PATCH_DRIFT_FIELDS.filter((f) => planned[f] !== current[f]);
};

export const STACK_DRIFT_FIELDS = ["revision", "images", "targetCounter"] as const;

/** Names of the drift fields that differ; a stack the source no longer declares (null) is ["missing"]. */
export const stackDriftFields = (
  planned: StackFingerprint,
  current: StackFingerprint | null,
): string[] => {
  if (current === null) return ["missing"];
  return STACK_DRIFT_FIELDS.filter((f) =>
    f === "images"
      ? planned.images.join("\n") !== current.images.join("\n")
      : planned[f] !== current[f],
  );
};

export const DRILL_DRIFT_FIELDS = [
  "backupId",
  "backupExists",
  "archiveSize",
  "archiveSha256",
  "targetFree",
  "targetCounter",
] as const satisfies readonly (keyof DrillFingerprint)[];

/** Names of the drift fields that differ; a drill with no readable state (null) is ["missing"]. */
export const drillDriftFields = (
  planned: DrillFingerprint,
  current: DrillFingerprint | null,
): string[] => {
  if (current === null) return ["missing"];
  return DRILL_DRIFT_FIELDS.filter((f) => planned[f] !== current[f]);
};

export const WORKLOAD_DRIFT_FIELDS = [
  "workloadId",
  "imageRef",
  "imageDigest",
  "targetCounter",
] as const satisfies readonly (keyof WorkloadFingerprint)[];

export const captureWorkloadFingerprint = (
  w: Workload,
  targetCounter: number,
): WorkloadFingerprint => ({
  workloadId: w.id,
  imageRef: w.image?.ref ?? null,
  imageDigest: w.image?.digest ?? null,
  state: w.state,
  targetCounter,
});

/** Names of the drift fields that differ; a missing workload (null) is ["missing"]. */
export const workloadDriftFields = (
  planned: WorkloadFingerprint,
  current: WorkloadFingerprint | null,
): string[] => {
  if (current === null) return ["missing"];
  return WORKLOAD_DRIFT_FIELDS.filter((f) => planned[f] !== current[f]);
};

export type { NodeRefreshFingerprint };

export const NODE_REFRESH_DRIFT_FIELDS = [
  "pendingHash",
  "pending",
  "targetCounter",
] as const satisfies readonly (keyof NodeRefreshFingerprint)[];

/** Names of the drift fields that differ; a node that cannot be read (null) is ["missing"]. */
export const nodeRefreshDriftFields = (
  planned: NodeRefreshFingerprint,
  current: NodeRefreshFingerprint | null,
): string[] => {
  if (current === null) return ["missing"];
  return NODE_REFRESH_DRIFT_FIELDS.filter((f) => planned[f] !== current[f]);
};

export type { DiscoveryFingerprint };

export const DISCOVERY_DRIFT_FIELDS = [
  "discoveryHash",
  "targetCounter",
] as const satisfies readonly (keyof DiscoveryFingerprint)[];

/** Names of the drift fields that differ; a device or subnet that is gone (null) is ["missing"]. */
export const discoveryDriftFields = (
  planned: DiscoveryFingerprint,
  current: DiscoveryFingerprint | null,
): string[] => {
  if (current === null) return ["missing"];
  return DISCOVERY_DRIFT_FIELDS.filter((f) => planned[f] !== current[f]);
};
