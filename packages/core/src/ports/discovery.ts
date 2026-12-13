// Discovery port (ADR-0120, spec 129): what a network source sees, in neutral nouns. One port object
// per configured instance. Passive adapters (a DHCP server's leases, a hypervisor's guest NICs, a
// runtime's containers) only read what a connected system already knows; a scan adapter also sends
// probes, and only when the gate runs a `network.scan` plan. Adapters throw only PortError with codes
// Unreachable | Forbidden | NotFound | Invalid | Unsupported and never put a credential in a message.

export type ScanProbeKind = "ping" | "tcp-top";

export interface DiscoveryCapabilities {
  /** `observe` is served; otherwise it throws Unsupported. */
  readonly passive: boolean;
  /** `scan` is served; otherwise it throws Unsupported. */
  readonly scan: boolean;
}

/** One thing a source saw on the network. At least one of `mac` and `ip` is set. */
export interface Sighting {
  /** Lower-case, colon separated; null when the source does not know it. */
  readonly mac: string | null;
  readonly ip: string | null;
  readonly hostname: string | null;
  /** From the MAC prefix when the adapter can say. */
  readonly vendor: string | null;
  /** Open TCP ports a scan saw; absent when nothing probed them. Sorted, unique. */
  readonly ports?: readonly number[];
  readonly seenAt: Date;
  /** The instance that saw it. */
  readonly source: string;
}

export interface DiscoveryPort {
  /** The instance name from configuration; it contains no `/`. */
  readonly instance: string;
  /** "pihole-dhcp" | "hypervisor" | "runtime" | "scan-nmap" | "fake" | later others. */
  readonly kind: string;
  /**
   * True for a source whose sightings are devices the estate already owns (a VM's NIC, a container):
   * they count as known and never become unknown devices.
   */
  readonly known: boolean;
  capabilities(): DiscoveryCapabilities;
  /** A `deadline` already past throws Unreachable. */
  observe(deadline: Date): Promise<Sighting[]>;
  /**
   * Scans one subnet with the probes and returns what answered. Only a scan adapter; the subnet and
   * its size are checked by the adapter against its allow list (Forbidden otherwise).
   */
  scan(subnet: string, probes: readonly ScanProbeKind[], deadline: Date): Promise<Sighting[]>;
}

/** A MAC as the port carries it: lower-case, colon separated. Null when `text` is not a MAC. */
export const normalizeMac = (text: string | null | undefined): string | null => {
  if (text === null || text === undefined) return null;
  const hex = text
    .trim()
    .toLowerCase()
    .replace(/[:\-.]/g, "");
  if (!/^[0-9a-f]{12}$/.test(hex)) return null;
  return hex.match(/../g)?.join(":") ?? null;
};
