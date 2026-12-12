// Expiry source port (ADR-0044, spec 065): what expires and which tunnels are up, in neutral
// nouns. One port object per configured source instance; TLS probes, RDAP and Tailscale are the
// first adapters. Read-only: nothing here writes to a certificate, a registry or a VPN. Adapters
// throw only PortError with codes Unreachable | Forbidden | Invalid | Unsupported | NotFound, and
// never put a credential, a URL or private key material in a message.

export type ExpiryItemKind = "certificate" | "domain" | "vpn-key";

export interface ExpiryItem {
  /** Unique within the source; stable across reads (it is the same subject next time). */
  readonly id: string;
  readonly kind: ExpiryItemKind;
  /** What expires, for a person: a host:port, a domain, a device name. */
  readonly subject: string;
  /** The estate entity key (`vm:9001`, `service:<name>`) when the source knows one. */
  readonly entity?: string | null;
  readonly notAfter: Date;
  /** One line: which certificate, who issued it, which device. No secret. */
  readonly detail: string;
}

export interface ExpiryTunnel {
  readonly id: string;
  readonly subject: string;
  readonly entity?: string | null;
  readonly online: boolean;
  readonly lastSeen: Date | null;
}

/** A subject that could not be read while the rest of the source could. */
export interface ExpirySubjectError {
  /** The item or tunnel id the subject would have had. */
  readonly id: string;
  readonly word: "unreachable" | "timeout" | "forbidden" | "not-found" | "invalid" | "unsupported";
}

export interface ExpiryRead {
  readonly items: readonly ExpiryItem[];
  readonly tunnels: readonly ExpiryTunnel[];
  /** Subjects that failed; a whole-source failure throws instead. */
  readonly errors: readonly ExpirySubjectError[];
}

export interface ExpiryCapabilities {
  /** The source reports expiring items. */
  readonly items: boolean;
  /** The source reports tunnels. */
  readonly tunnels: boolean;
}

export interface ExpirySourcePort {
  /** The instance name from configuration. */
  readonly name: string;
  /** "tls" | "rdap" | "tailscale" | "fake" | later others. */
  readonly kind: string;
  capabilities(): ExpiryCapabilities;
  /** A `deadline` already past throws Unreachable. */
  read(deadline: Date): Promise<ExpiryRead>;
}
