// Source-of-truth port (ADR-0120, spec 129): an inventory system (NetBox first) read in neutral
// nouns. Read only: there is no write method in this spec. One port object per configured instance.
// Adapters throw only PortError with codes Unreachable | Forbidden | NotFound | Invalid | Unsupported
// and never put a credential in a message.

export interface SotDevice {
  readonly name: string;
  /** Lower-case, colon separated. */
  readonly macs: readonly string[];
  /** Addresses without the prefix length. */
  readonly ips: readonly string[];
  readonly role: string | null;
  readonly site: string | null;
  /** The source's own id for the device. */
  readonly ref: string;
}

export interface SotPrefix {
  readonly cidr: string;
  readonly description: string;
}

export interface SotInventory {
  readonly devices: readonly SotDevice[];
  readonly prefixes: readonly SotPrefix[];
}

export interface SourceOfTruthPort {
  /** The instance name from configuration. */
  readonly instance: string;
  /** "netbox" | "fake" | later others. */
  readonly kind: string;
  /** A `deadline` already past throws Unreachable. */
  importInventory(deadline: Date): Promise<SotInventory>;
}
