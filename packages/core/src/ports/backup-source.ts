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

/** How a scheduled job picks what it backs up; for display only. */
export type BackupJobSelection = "all" | "list" | "pool" | "other";

/** A scheduled backup job (spec 109, ADR-0092). */
export interface BackupJob {
  readonly id: string;
  readonly enabled: boolean;
  /** The source's own text, for example a calendar event. */
  readonly schedule: string;
  readonly storage: string | null;
  /** The source's retention as text, for example "keep-daily=7, keep-weekly=4". */
  readonly retention: string | null;
  /** The `vm:<id>` subjects the job covers, resolved. */
  readonly subjects: readonly SubjectKey[];
  readonly selection: BackupJobSelection;
}

/** What a source knows about schedules: its jobs, and the subjects no job covers. */
export interface BackupJobsReport {
  readonly jobs: readonly BackupJob[];
  readonly uncovered: readonly SubjectKey[];
}

export interface BackupSourceCapabilities {
  readonly verification: "checksum" | "native" | "none";
  readonly reportsFailedRuns: boolean;
  /** Spec 109. Absent reads as false; true means `listJobs` is present. */
  readonly jobs?: boolean;
}

export interface BackupSourcePort {
  /** From configuration. */
  readonly name: string;
  readonly kind: "hypervisor" | "archive";
  capabilities(): BackupSourceCapabilities;
  /** Never writes to the source. */
  listBackups(deadline: Date): Promise<SourceBackup[]>;
  /** Present when capabilities().jobs. Read only; same errors as `listBackups`. */
  listJobs?(deadline: Date): Promise<BackupJobsReport>;
}
