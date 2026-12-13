// Storage port (ADR-0032, spec 060): the appliance side of shared storage, in neutral nouns. One
// port object per configured instance; Synology is the first real adapter, TrueNAS and others are
// later ones. Read-only: nothing here writes to an appliance. Adapters throw only PortError with
// codes Unreachable | Forbidden | Invalid | Unsupported, and never put a credential in a message.

export type VolumeStatus = "normal" | "degraded" | "crashed" | "unknown";

export type ShareProtocol = "nfs" | "smb" | "other";

export interface StorageCapabilities {
  /** `listVolumes` is served; otherwise it throws Unsupported. */
  readonly volumes: boolean;
  /** `listShares` is served; otherwise it throws Unsupported. */
  readonly shares: boolean;
  /** Shares carry a quota (`quotaBytes`); otherwise it is null on every share. */
  readonly quotas: boolean;
  /** `volumeHistory` is served (spec 108); absent counts as false. */
  readonly history?: boolean;
}

/** One point of an appliance's own capacity history for a volume. */
export interface StorageHistoryPoint {
  readonly at: Date;
  readonly usedBytes: number;
  readonly totalBytes: number;
}

export interface StorageVolume {
  /** The appliance's own id for the volume; stable across reads. */
  readonly id: string;
  readonly name: string;
  readonly status: VolumeStatus;
  readonly totalBytes: number | null;
  readonly usedBytes: number | null;
  readonly at: Date;
}

export interface StorageShare {
  /** Unique within the instance. */
  readonly name: string;
  /** The `StorageVolume.id` the share lives on, or null when the appliance does not say. */
  readonly volumeId: string | null;
  readonly protocols: readonly ShareProtocol[];
  readonly usedBytes: number | null;
  readonly quotaBytes: number | null;
  readonly at: Date;
}

/**
 * How the adapter reads the appliance (spec 082 D4): `admin` sees every shared folder; `fileStation`
 * is a plain reader that lists only the folders it may read (spec 074).
 */
export type StorageAccessMode = "admin" | "fileStation";

export interface StoragePort {
  /** The instance name from configuration; it contains no `/` (it is part of `share:<i>/<s>`). */
  readonly instance: string;
  /** "synology" | "fake" | later others. */
  readonly kind: string;
  capabilities(): StorageCapabilities;
  /** A `deadline` already past throws Unreachable. */
  listVolumes(deadline: Date): Promise<StorageVolume[]>;
  /** A `deadline` already past throws Unreachable. */
  listShares(deadline: Date): Promise<StorageShare[]>;
  /**
   * The appliance's own capacity history of one volume over the last `days`, oldest first (spec
   * 108). Only when `capabilities().history`; otherwise absent or Unsupported. A `deadline`
   * already past throws Unreachable.
   */
  volumeHistory?(id: string, days: number, deadline: Date): Promise<StorageHistoryPoint[]>;
  /**
   * The mode the last read used, or null before the first read or when the adapter has no modes.
   * It can change on a read (a 105 answer moves an admin read to File Station).
   */
  accessMode?(): StorageAccessMode | null;
  /** The read account's user name (configuration, never a secret); null when not known. */
  account?(): string | null;
  /**
   * Forgets what the adapter cached about the account (its session and mode), so the next read
   * sees the account's rights as they are now (spec 082 D1). Called on a re-scan.
   */
  refresh?(): Promise<void>;
  /**
   * The steps that give the read account read access to one share, in the appliance's own screens.
   * Wording lives with the adapter (spec 082 D4); the service has a plain fallback.
   */
  permissionFix?(shareName: string): string;
}
