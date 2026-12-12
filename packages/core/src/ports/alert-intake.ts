// Alert-intake format port (ADR-0030, spec 059): reads one sender's payload into neutral alerts.
// `generic` and `alertmanager` are the first formats; others are later adapters. A format is pure:
// it reads a body and nothing else. It throws only PortError("Invalid", "<field>: <why>") on a bad
// payload, and never echoes a value that could be a secret.

export type IntakeSeverity = "critical" | "warning" | "info";

export interface IntakeAlert {
  /** Stable for the same alert across posts; the service prefixes the sender name. */
  readonly fingerprint: string;
  readonly name: string;
  readonly status: "firing" | "resolved";
  readonly severity: IntakeSeverity;
  readonly summary: string | null;
  readonly labels: Readonly<Record<string, string>>;
  /** The sender's own start time, kept as evidence; null when absent or unreadable. */
  readonly startedAt: Date | null;
  /** The sender's entity claim (unvalidated), or null. */
  readonly entityHint: string | null;
}

export interface AlertIntakeFormat {
  /** "generic" | "alertmanager" | later others. */
  readonly kind: string;
  /** Throws PortError("Invalid", "<field>: <why>") for a bad payload. */
  parse(body: unknown): IntakeAlert[];
}
