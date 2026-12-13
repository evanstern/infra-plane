// Audit span exporter port (ADR-0111, spec 123): sends a batch of spans projected from audit rows
// to a tracing backend. `otlp-http` is the first adapter; `fake` serves tests and the demo. The
// port never throws for a collector's answer: it returns an outcome, so the export job decides
// whether the cursor moves. A header value is named by reference and read by the adapter; no
// credential appears in an outcome, a message or a log.

/** The pinned OpenTelemetry GenAI semantic conventions version (ADR-0111). */
export const AUDIT_SEMCONV_VERSION = "1.37.0";

export type AuditSpanStatusCode = "unset" | "ok" | "error";

export type AuditSpanAttributeValue = string | number | boolean;

/** One span as projected from an audit row, before any wire format. */
export interface AuditSpan {
  /** 32 lower-case hex characters. */
  readonly traceId: string;
  /** 16 lower-case hex characters. */
  readonly spanId: string;
  readonly parentSpanId: string | null;
  readonly name: string;
  readonly start: Date;
  readonly end: Date;
  readonly status: { readonly code: AuditSpanStatusCode; readonly message?: string };
  readonly attributes: Readonly<Record<string, AuditSpanAttributeValue>>;
}

/** What the collector did with a batch. A failure says whether trying again can help. */
export type AuditExportOutcome =
  | { readonly ok: true; readonly accepted: number }
  | { readonly ok: false; readonly error: string; readonly retryable: boolean };

export interface AuditSpanExporterPort {
  /** "otlp-http" | "fake". */
  readonly kind: string;
  /** Sends the batch. A `deadline` already past returns a failure; it never throws for an answer. */
  export(spans: readonly AuditSpan[], deadline: Date): Promise<AuditExportOutcome>;
}
