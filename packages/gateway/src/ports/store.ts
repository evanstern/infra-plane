// The gateway's store port (spec 171 D4): the subset of the app's record store the upstream
// registry uses (one record type, `mcp-upstream`). The app's `RecordStorePort` satisfies it
// structurally, so no adapter changes. Write conflicts surface as store errors carrying a `code`
// (`Exists`, `VersionConflict`), recognised by `isStoreError`.

/** The record types the gateway keeps: its upstreams, and the task handles bound to callers. */
export type GatewayRecordType = "mcp-upstream" | "mcp-bundle" | "gateway-task";

/** Every stored record has a store-independent id and a version for compare-and-set. */
export interface GatewayStoredRecord {
  readonly id: string;
  readonly version: number;
  readonly createdAt: Date;
  readonly [field: string]: unknown;
}

export interface GatewayPage {
  readonly limit: number;
  readonly cursor?: string;
}

export interface GatewayPageResult<T> {
  readonly items: T[];
  readonly nextCursor: string | null;
}

export interface GatewayStorePort {
  get<T extends GatewayStoredRecord>(type: GatewayRecordType, id: string): Promise<T | null>;
  put<T extends GatewayStoredRecord>(type: GatewayRecordType, record: T): Promise<void>;
  /** Writes only if the stored version equals expectedVersion; else a `VersionConflict` error. */
  compareAndSet<T extends GatewayStoredRecord>(
    type: GatewayRecordType,
    id: string,
    expectedVersion: number,
    next: T,
  ): Promise<void>;
  query<T extends GatewayStoredRecord>(
    type: GatewayRecordType,
    filter: Record<string, never>,
    page: GatewayPage,
  ): Promise<GatewayPageResult<T>>;
}

/**
 * True when `err` is a store error with this code. The app's store errors are `PortError`s named
 * `PortError(<code>)` with a `code` field; the gateway cannot import that class, so it reads the
 * shape.
 */
export const isStoreError = (err: unknown, code: "Exists" | "VersionConflict"): boolean =>
  err instanceof Error &&
  err.name.startsWith("PortError(") &&
  (err as Error & { code?: unknown }).code === code;
