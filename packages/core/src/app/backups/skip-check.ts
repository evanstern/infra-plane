// The skip-list check of a backup plan (spec 081 D4 to D6). Pure: it reads the entries and the
// disk facts, and never a device path, because the facts carry none.
import type { BackupSkipState } from "@infra-plane/contracts";
import type { VmBackupDisk } from "../../ports/hypervisor.js";

/** One enabled skip entry. */
export interface SkipEntry {
  readonly vmid: number;
  readonly disk: string;
  readonly reason: string;
}

/**
 * The command that sets `backup=0` on a disk (D5). It reads the disk's present value from `qm
 * config`, so it holds no device path. Only root can run it: Proxmox lets no token change a disk
 * that is attached by a device path.
 */
export const markCommand = (vmid: number, disk: string): string =>
  `qm set ${vmid} --${disk} "$(qm config ${vmid} | sed -n 's/^${disk}: //p'),backup=0"`;

export interface DiskStatus {
  readonly state: BackupSkipState;
  /** The command of D5; null when the disk is marked, missing, unknown or has a true option. */
  readonly command: string | null;
  readonly note: string;
}

/** What the VM shows for one listed disk; `disks` is null when the VM could not be read. */
export const diskStatus = (
  vmid: number,
  disk: string,
  disks: readonly VmBackupDisk[] | null,
): DiskStatus => {
  if (disks === null) {
    return {
      state: "unknown",
      command: null,
      note: "The VM's disks could not be read, so the mark is not checked.",
    };
  }
  const found = disks.find((d) => d.key === disk);
  if (found === undefined) {
    return { state: "not-found", command: null, note: `VM ${vmid} has no disk ${disk}.` };
  }
  if (found.backupOption === "off") {
    return { state: "marked", command: null, note: "The disk is marked backup=0 in Proxmox." };
  }
  if (found.backupOption === "on") {
    return {
      state: "unmarked",
      command: null,
      note: `The disk has a true backup option. Change that option to backup=0 in Proxmox, as root (disk ${disk} of VM ${vmid}).`,
    };
  }
  return {
    state: "unmarked",
    command: markCommand(vmid, disk),
    note: "The disk is not marked backup=0 in Proxmox. Run the command on the node as root.",
  };
};

/**
 * The refusal of a plan for a listed disk that exists on the VM and has no false `backup` option
 * (D4), or null when every listed disk passes. A listed disk the VM does not have never refuses.
 */
export const skipRefusal = (
  vmid: number,
  entries: readonly SkipEntry[],
  disks: readonly VmBackupDisk[],
): string | null => {
  const problems: string[] = [];
  for (const entry of entries) {
    const found = disks.find((d) => d.key === entry.disk);
    if (found === undefined || found.backupOption === "off") continue;
    const status = diskStatus(vmid, entry.disk, disks);
    const how =
      status.command !== null
        ? `an administrator must run, as root on the node: ${status.command}`
        : `an administrator must change the disk's backup option to backup=0 in Proxmox, as root`;
    problems.push(
      `disk ${entry.disk} is on the skip list (${entry.reason}) but is not marked backup=0; ${how}`,
    );
  }
  return problems.length === 0 ? null : problems.join("; ");
};

/** A disk of a backup plan as the plan page shows it (D6). Names and sizes; never a path. */
export interface PlanDisk {
  readonly key: string;
  readonly sizeBytes: number | null;
  /** The skip list's reason, "marked in Proxmox, not on the list" or null for an included disk. */
  readonly skipped: string | null;
}

export const NOT_ON_LIST = "marked in Proxmox, not on the list";

/** Splits the disks into those a backup includes and those it skips for a `backup=0` mark (D6). */
export const planDisks = (
  entries: readonly SkipEntry[],
  disks: readonly VmBackupDisk[],
): { readonly included: PlanDisk[]; readonly skipped: PlanDisk[] } => {
  const included: PlanDisk[] = [];
  const skipped: PlanDisk[] = [];
  for (const d of disks) {
    if (d.included) {
      included.push({ key: d.key, sizeBytes: d.sizeBytes, skipped: null });
    } else if (d.backupOption === "off") {
      const entry = entries.find((e) => e.disk === d.key);
      skipped.push({ key: d.key, sizeBytes: d.sizeBytes, skipped: entry?.reason ?? NOT_ON_LIST });
    }
  }
  return { included, skipped };
};

export type EstimateBasis = "last-backup" | "disk-sizes";

export interface BackupEstimate {
  readonly bytes: number;
  /** Which figure the estimate used: the newest backup's size, or the sum of the disk sizes. */
  readonly basis: EstimateBasis;
}

/**
 * The size estimate of D7. The upper bound is the sum of the included disk sizes, unknown when an
 * included disk has no size. The estimate is the smaller of that and the newest successful backup's
 * size; with one of them unknown it is the other; with neither it is null.
 */
export const estimateBackup = (
  included: readonly PlanDisk[] | null,
  lastSizeBytes: number | null,
): BackupEstimate | null => {
  const upper =
    included === null || included.length === 0 || included.some((d) => d.sizeBytes === null)
      ? null
      : included.reduce((sum, d) => sum + (d.sizeBytes ?? 0), 0);
  if (upper !== null && lastSizeBytes !== null) {
    return lastSizeBytes < upper
      ? { bytes: lastSizeBytes, basis: "last-backup" }
      : { bytes: upper, basis: "disk-sizes" };
  }
  if (upper !== null) return { bytes: upper, basis: "disk-sizes" };
  if (lastSizeBytes !== null) return { bytes: lastSizeBytes, basis: "last-backup" };
  return null;
};
