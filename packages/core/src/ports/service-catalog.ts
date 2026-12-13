// Service-catalog port (ADR-0028, spec 046): where per-service facts are read and written, in
// neutral nouns. Akashic is the first adapter; a file adapter serves tests and the demo.
// Adapters throw only PortError with codes Unreachable | NotFound | Forbidden | Conflict | Invalid |
// Exists | Unsupported, and never put a credential in a message.

/** The catalog key: `[a-z0-9][a-z0-9-]{0,62}`. */
export const CATALOG_NAME = /^[a-z0-9][a-z0-9-]{0,62}$/;

export type CatalogPlacement =
  | { readonly stack: string }
  | { readonly host: string }
  | { readonly vmid: number };

export interface CatalogDoc {
  readonly title: string;
  /** A URL or `akashic:<id>`. */
  readonly ref: string;
}

export type CatalogBackup =
  | { readonly expected: "subject"; readonly subject: string }
  | { readonly expected: "none"; readonly reason: string };

/** A declared link (spec 055): this service needs `service`; `label` says how ("reads"). */
export interface CatalogDependsOn {
  /** May name a service not (yet) in the catalog. */
  readonly service: string;
  readonly label: string;
}

/** The household status block of an entry (spec 133, ADR-0126). */
export interface CatalogHousehold {
  readonly show: boolean;
  /** A friendly name for the household page. */
  readonly name?: string | undefined;
  readonly description?: string | undefined;
}

/** The facts an operator edits, with the entry's key. */
export interface CatalogEntryInput {
  readonly name: string;
  readonly displayName: string | null;
  readonly purpose: string;
  readonly placement: CatalogPlacement | null;
  readonly docs: readonly CatalogDoc[];
  readonly backup: CatalogBackup | null;
  readonly notes: string;
  /** Declared service links; absent or an entry stored before spec 055 reads as empty. */
  readonly dependsOn?: readonly CatalogDependsOn[];
  /** Whether and how the service shows on the household status page (spec 133); absent: not shown. */
  readonly household?: CatalogHousehold | null | undefined;
}

export interface CatalogEntry extends CatalogEntryInput {
  /** Integer from 1; every successful put adds 1. */
  readonly version: number;
  readonly updatedAt: Date;
  readonly updatedBy: string | null;
  /** The adapter's own id for the entry (an Akashic entry id); null when it has none. */
  readonly sourceId: string | null;
}

export interface UnreadableCatalogEntry {
  readonly sourceId: string;
  readonly reason: string;
}

export interface CatalogList {
  readonly entries: CatalogEntry[];
  /** Entries that do not parse, or whose name another entry also holds. Never guessed at. */
  readonly unreadable: UnreadableCatalogEntry[];
}

export interface ServiceCatalogCapabilities {
  readonly write: boolean;
}

export interface ServiceCatalogPort {
  /** The source name from configuration. */
  readonly name: string;
  /** "akashic" | "file" | later others. */
  readonly kind: string;
  capabilities(): ServiceCatalogCapabilities;
  /** A `deadline` already past throws Unreachable. */
  list(deadline: Date): Promise<CatalogList>;
  /** Null when the catalog has no such entry. */
  get(name: string, deadline: Date): Promise<CatalogEntry | null>;
  /**
   * Creates (`expectedVersion` null; `Exists` when the name is taken) or updates (`Conflict` when
   * the stored version differs, `NotFound` when there is no entry). Returns the stored entry with
   * its new version. `Unsupported` when `capabilities().write` is false; `Invalid` for a bad name.
   */
  put(
    entry: CatalogEntryInput,
    expectedVersion: number | null,
    actor: string | null,
    deadline: Date,
  ): Promise<CatalogEntry>;
}
