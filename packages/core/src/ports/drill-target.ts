// Restore-drill port (ADR-0040, spec 049): throwaway targets that a backup is restored into and
// checked in. The port owns those targets and nothing else. Every operation that takes a target
// refuses one outside the adapter's pool (PortError Forbidden), and `teardown` also refuses a
// target that does not carry the drill marker. Adapters throw PortError, never a client string
// that could hold a credential.
/** The kinds of backup an adapter can restore. The first is a hypervisor VM backup. */
export type DrillSourceKind = "hypervisor-vm";

/** The kinds of check an adapter can run in a restored target. */
export type DrillCheckKind = "boot" | "agent" | "file";

export const DRILL_CHECK_KINDS: readonly DrillCheckKind[] = ["boot", "agent", "file"];

/** One check to run. A file check reads a path in the guest and may compare a SHA-256. */
export type DrillCheck =
  | { readonly kind: "boot" }
  | { readonly kind: "agent" }
  | { readonly kind: "file"; readonly path: string; readonly sha256?: string };

export interface DrillCheckResult {
  readonly check: DrillCheck;
  /** `not-run` means an earlier check made this one impossible (for example no guest agent). */
  readonly status: "passed" | "failed" | "not-run";
  /** A short human line. It never holds file content or a credential. */
  readonly detail: string;
}

/** The backup to restore, as the hypervisor lists it. */
export interface DrillBackup {
  readonly kind: DrillSourceKind;
  /** The hypervisor's volume id. */
  readonly id: string;
  readonly vmid: number;
  readonly node: string;
  readonly storage: string;
}

export interface DrillPrepareOptions {
  /** The plan the drill belongs to; written into the target as part of the drill marker. */
  readonly planId: string;
}

/** A throwaway target: an id inside the adapter's pool and a label for the proof. */
export interface DrillTarget {
  readonly id: string;
  readonly label: string;
}

export interface DrillCapabilities {
  readonly sources: readonly DrillSourceKind[];
  readonly checks: readonly DrillCheckKind[];
}

export interface DrillTargetPort {
  /** "proxmox" | "fake" | later others. */
  readonly kind: string;
  capabilities(): DrillCapabilities;
  /**
   * Restores one backup into a new throwaway target: isolated (network down), marked, not started.
   * Throws `Conflict` when the pool has no free id, `NotFound` when the backup is gone and
   * `Invalid` for a source kind the adapter cannot restore.
   */
  prepare(backup: DrillBackup, opts: DrillPrepareOptions): Promise<DrillTarget>;
  /** Starts the target. Refuses a target that is not isolated. */
  start(target: DrillTarget): Promise<void>;
  /**
   * Runs the checks and returns one result per check, in order. A check that fails is a result,
   * not an error. A check the deadline cuts short is `failed`; one an earlier failure makes
   * impossible is `not-run`.
   */
  probe(
    target: DrillTarget,
    checks: readonly DrillCheck[],
    deadline: Date,
  ): Promise<DrillCheckResult[]>;
  /** Stops the target hard and destroys it with its disks. A target already gone is not an error. */
  teardown(target: DrillTarget): Promise<void>;
  /** The throwaway targets the adapter finds in its pool that carry the drill marker. */
  listLeftovers(): Promise<DrillTarget[]>;
  /**
   * True when the pool has a free id, so `prepare` would not refuse with `Conflict`. A read: it
   * changes nothing. The write gate asks it at plan time (spec 049: "no free drill VM id").
   */
  hasFreeId(): Promise<boolean>;
}

/** The tag every throwaway target carries; the marker's machine-readable half. */
export const DRILL_MARKER_TAG = "infra-plane-drill";

/** The marker's description, naming the plan. */
export const drillMarkerDescription = (planId: string): string =>
  `infra-plane restore drill, plan ${planId}. Throwaway: safe to delete.`;
