// Record-store port — slice-1 subset of ADR-0011.
// See specs/001-vm-lifecycle/contracts/record-store-port.md.
// Adapters throw PortError with codes Exists | VersionConflict | NotFound | Unreachable | Unsupported.

export type RecordType =
  | "plan"
  | "approval"
  | "audit"
  | "session"
  | "agent-key"
  | "target-counter"
  | "task-log"
  | "conversation"
  | "answer"
  | "restore-proof"
  | "inbox-disposition"
  | "alert"
  | "alert-group"
  | "heartbeat"
  | "notification"
  | "schedule"
  | "schedule-run"
  | "agent-runtime"
  | "agent-run"
  | "capacity-sample"
  | "storage-share"
  | "agent-report"
  | "eval-run"
  | "eval-transcript"
  | "eval-case-draft"
  | "eval-matrix"
  | "guard-eval"
  | "host-facts"
  | "research-item"
  | "retro-run"
  | "deploy"
  | "drift-check"
  | "reconcile-setting"
  | "host-access"
  | "backup-skip"
  | "network-sync"
  | "dns-managed"
  | "incident"
  | "postmortem"
  | "image-update-check"
  | "image-update"
  | "expiry-reading"
  | "expiry-windows"
  | "mcp-upstream"
  | "mcp-bundle"
  | "sandbox"
  | "gateway-task"
  | "delegation-signin"
  | "vm-proposal"
  | "iac-apply"
  | "engine-call"
  | "runbook-run"
  | "host-command-run"
  | "credential"
  | "authz-binding"
  | "authz-person"
  | "model-config"
  | "status-note"
  | "discovered-device"
  | "network-scan"
  | "wiki"
  | "audit-export"
  | "audit-export-state"
  | "history-point";

/** Every stored record has a store-independent id and a version for compare-and-set. */
export interface StoredRecord {
  readonly id: string;
  readonly version: number;
  /** Creation time; used for time-range queries and newest-first ordering. */
  readonly createdAt: Date;
  readonly [field: string]: unknown;
}

export interface StoreCapabilities {
  readonly appendOnly: boolean;
  readonly transactions: boolean;
  readonly conditionalWrite: boolean;
  readonly retention: boolean;
}

/** A scalar to match exactly, or a list meaning "any of". */
export type WhereValue = string | number | boolean | null | readonly (string | number | boolean)[];

export interface QueryFilter {
  readonly from?: Date;
  readonly to?: Date;
  /**
   * Exact-match filters on top-level record fields (for example { status: "pending" }). A list
   * of values matches a record whose field equals any element; an empty list matches nothing.
   */
  readonly where?: Readonly<Record<string, WhereValue>>;
}

export interface Page {
  readonly limit: number;
  readonly cursor?: string;
}

export interface PageResult<T> {
  readonly items: T[];
  readonly nextCursor: string | null;
}

/** Operations available inside a transaction. */
export interface RecordTx {
  get<T extends StoredRecord>(type: RecordType, id: string): Promise<T | null>;
  put<T extends StoredRecord>(type: RecordType, record: T): Promise<void>;
  /** Writes only if the stored version equals expectedVersion; else PortError(VersionConflict). */
  compareAndSet<T extends StoredRecord>(
    type: RecordType,
    id: string,
    expectedVersion: number,
    next: T,
  ): Promise<void>;
}

export interface RecordStorePort extends RecordTx {
  capabilities(type: RecordType): StoreCapabilities;
  query<T extends StoredRecord>(
    type: RecordType,
    filter: QueryFilter,
    page: Page,
  ): Promise<PageResult<T>>;
  /**
   * Append to an append-only type. `build` receives the last record (or null) and returns the
   * next one; it runs under the store's single-writer lock, so hash chains stay linear.
   */
  append<T extends StoredRecord>(type: RecordType, build: (prev: T | null) => T): Promise<T>;
  /** Runs fn atomically; every write inside is rolled back if fn throws. */
  transact<R>(fn: (tx: RecordTx) => Promise<R>): Promise<R>;
  /** Records of a type in creation order, for handover (ADR-0011). */
  export(type: RecordType, cursor: string | null): Promise<PageResult<StoredRecord>>;
  /** Idempotent import for handover; returns count and a content hash. */
  import(
    type: RecordType,
    records: readonly StoredRecord[],
  ): Promise<{ count: number; contentHash: string }>;
  /** Liveness of the underlying store. */
  ping(): Promise<boolean>;
  close(): Promise<void>;
}
