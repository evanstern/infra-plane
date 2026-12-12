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
}
