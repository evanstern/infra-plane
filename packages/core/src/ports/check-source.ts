// Check-source port (ADR-0027, spec 045): which checks a monitor runs and what their recent results
// were, in neutral nouns. Gatus is the first adapter; Uptime Kuma and others are later ones.
// Read-only. Adapters throw only PortError with codes Unreachable | Forbidden | Invalid |
// Unsupported, and never put a credential in a message.

export type SourceCheckKind =
  | "http"
  | "tcp"
  | "dns"
  | "container"
  | "share"
  | "volume"
  | "detector"
  | "other";

export interface CheckSourceCapabilities {
  /** Results carry the texts of the conditions that failed. */
  readonly conditions: boolean;
  /** The check's interval is known (otherwise `intervalSec` is null on every check). */
  readonly interval: boolean;
  /** More than the latest result is returned. */
  readonly history: boolean;
}

export interface CheckResult {
  readonly at: Date;
  readonly success: boolean;
  readonly durationMs: number | null;
  /** Texts of the conditions that failed; empty when the monitor does not say. */
  readonly failedConditions: readonly string[];
  /** The monitor's own error text for this run, or null. */
  readonly error: string | null;
}

export interface SourceCheck {
  /** The monitor's own id for the check; stable across reads. */
  readonly id: string;
  readonly group: string | null;
  readonly name: string;
  readonly kind: SourceCheckKind;
  /** Null when the monitor does not expose it or it cannot be estimated. */
  readonly intervalSec: number | null;
  /** Newest first, at most `MAX_CHECK_RESULTS`. */
  readonly results: readonly CheckResult[];
  /**
   * The entity key the source itself places the check on (spec 060: the storage service knows
   * which share a mount belongs to). Absent: placement by `group` and `name`. Null: unplaced.
   */
  readonly entity?: string | null;
  /** Further entities whose health views and roll-up include the check; the check lists once. */
  readonly alsoEntities?: readonly string[];
}

export const MAX_CHECK_RESULTS = 50;

export interface CheckSourcePort {
  /** The source name from configuration. */
  readonly name: string;
  /** "gatus" | "fake" | later others. */
  readonly kind: string;
  capabilities(): CheckSourceCapabilities;
  /** Every check the monitor runs. A `deadline` already past throws Unreachable. */
  listChecks(deadline: Date): Promise<SourceCheck[]>;
}
