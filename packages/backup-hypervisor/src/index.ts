// Backup source over any HypervisorPort (spec 030, research R3). It imports the core only.
// The hypervisor owns verification: ok -> verified, failed -> failed, absent -> unverified.
import {
  type BackupSourceCapabilities,
  type BackupSourcePort,
  type HypervisorBackup,
  type HypervisorPort,
  isPortError,
  PortError,
  type SourceBackup,
} from "@infra-plane/core";

export interface HypervisorBackupSourceOptions {
  /** Stable name shown to the operator, from configuration. */
  readonly name: string;
  readonly clock?: () => Date;
}

const CAPABILITIES: BackupSourceCapabilities = {
  verification: "native",
  reportsFailedRuns: true,
};

/** Rejects with `Unreachable` when the deadline passes first. */
const within = <T>(work: Promise<T>, deadline: Date, now: () => Date): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const left = deadline.getTime() - now().getTime();
    if (left <= 0) {
      reject(new PortError("Unreachable", "hypervisor backup listing ran past its deadline"));
      return;
    }
    const timer = setTimeout(
      () => reject(new PortError("Unreachable", "hypervisor backup listing ran past its deadline")),
      left,
    );
    work.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });

export const createHypervisorBackupSource = (
  hypervisor: HypervisorPort,
  opts: HypervisorBackupSourceOptions,
): BackupSourcePort => {
  const clock = opts.clock ?? (() => new Date());

  const toSource = (b: HypervisorBackup, observedAt: Date): SourceBackup => {
    const base = { id: b.id, subject: `vm:${b.vmid}` as const, at: b.at, sizeBytes: b.sizeBytes };
    if (b.outcome === "failed") {
      return {
        ...base,
        outcome: "failed",
        verification: { state: "unverified", reason: null, checkedAt: null },
      };
    }
    // The hypervisor reports a result, not when it checked; the time it was read stands in.
    const verification: SourceBackup["verification"] =
      b.verification === "ok"
        ? { state: "verified", reason: null, checkedAt: observedAt }
        : b.verification === "failed"
          ? {
              state: "failed",
              reason: "the hypervisor reports verification failed",
              checkedAt: observedAt,
            }
          : {
              state: "unverified",
              reason: "the backup storage does not verify backups",
              checkedAt: null,
            };
    return { ...base, outcome: "ok", verification };
  };

  return {
    name: opts.name,
    kind: "hypervisor",
    capabilities: () => CAPABILITIES,
    async listBackups(deadline) {
      try {
        const rows = await within(hypervisor.listBackups(), deadline, clock);
        const observedAt = clock();
        return rows.map((b) => toSource(b, observedAt));
      } catch (err) {
        if (
          isPortError(err, "Unreachable") ||
          isPortError(err, "Forbidden") ||
          isPortError(err, "Invalid")
        ) {
          throw err;
        }
        throw new PortError("Unreachable", "hypervisor backup listing failed");
      }
    },
  };
};
