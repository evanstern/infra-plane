// Backup-source port — see specs/030-backup-proof/contracts/backup-source-port.md.
// Adapters throw only PortError with codes Unreachable | Forbidden | Invalid. Read-only.

export type SubjectKey = `vm:${number}` | `service:${string}`;

export interface SourceBackup {
  /** Stable within the source. */
  readonly id: string;
  readonly subject: SubjectKey;
  readonly at: Date;
  readonly outcome: "ok" | "failed" | "in-progress";
  readonly sizeBytes: number | null;
  readonly verification: {
    readonly state: "verified" | "failed" | "unverified" | "pending";
    readonly reason: string | null;
    readonly checkedAt: Date | null;
  };
}

export interface BackupSourceCapabilities {
  readonly verification: "checksum" | "native" | "none";
  readonly reportsFailedRuns: boolean;
}

export interface BackupSourcePort {
  /** From configuration. */
  readonly name: string;
  readonly kind: "hypervisor" | "archive";
  capabilities(): BackupSourceCapabilities;
  /** Never writes to the source. */
  listBackups(deadline: Date): Promise<SourceBackup[]>;
}
