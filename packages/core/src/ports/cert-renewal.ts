// Certificate renewal port (ADR-0094, spec 111): renews one declared certificate by running its
// renew steps, and reports each step's exit code and a short redacted tail of its output. The
// first adapter (`command`) runs argv lists over SSH through the host-command port; `fake` serves
// tests and the demo; ACME and proxy-specific adapters can come later. A step that exits non-zero
// is a result: the run stops there and the caller reads the exit code. Adapters throw only
// PortError (Unreachable | NotFound | Forbidden | Invalid | Unsupported) and never put a
// credential, a key or a host string in a message.
import type { CertRenewalEntry, CertRenewalResult, CertRenewalStep } from "@infra-plane/contracts";

export {
  CERT_RENEWAL_OUTPUT_TAIL_MAX,
  CERT_RENEWAL_TIMEOUT_DEFAULT_SEC,
} from "@infra-plane/contracts";
export type { CertRenewalEntry, CertRenewalResult, CertRenewalStep };

/** One declared renewal, as the port lists it. */
export interface CertRenewalTarget {
  /** Unique within the port; the key of `preview` and `renew`. */
  readonly id: string;
  /** The expiry item id this renewal covers. */
  readonly item: string;
  /** The host-access entity the steps run on (`vm:<vmid>` or `node:<name>`). */
  readonly host: string;
  /** The account the steps run as. */
  readonly account: string;
  readonly renew: readonly string[];
  readonly reload: readonly string[] | null;
  readonly timeoutSec: number;
}

export interface CertRenewalPort {
  /** "command" | "fake" | later "acme", "traefik". */
  readonly kind: string;
  /** The configured renewal entries. */
  targets(): readonly CertRenewalTarget[];
  /** The steps `renew` would run, as text. Throws NotFound for an unknown id or a missing host. */
  preview(id: string): Promise<string>;
  /**
   * Runs the renew step, then the reload step only when renew exited 0. Output tails are capped
   * (CERT_RENEWAL_OUTPUT_TAIL_MAX) and redacted. A `deadline` already past throws Unreachable.
   */
  renew(id: string, deadline: Date): Promise<CertRenewalResult>;
}
