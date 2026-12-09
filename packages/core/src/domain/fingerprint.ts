// Fingerprint of a target VM (data-model "Fingerprint"). Captured at plan time, recomputed
// immediately before the claim; apply is refused unless every field matches.
// Both captures MUST come from HypervisorPort.getVm: list reads may omit fields (for example a
// null configDigest), and mixing the two reads would make every plan look drifted.
import type { Vm, VmStatus } from "../ports/hypervisor.js";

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
