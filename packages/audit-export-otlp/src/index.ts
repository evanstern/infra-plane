// OTLP/HTTP JSON audit span exporter (ADR-0111, spec 123): POSTs a trace export request to
// `<endpoint>/v1/traces`. The body is the core's `toOtlpJson`, so a download and a push carry the
// same spans. Header values come by reference: the caller passes a resolver per header that reads
// an environment variable or a file at send time, so a rotated secret is picked up and no value
// is ever stored, logged or put in an outcome. A failure is an outcome, never a throw; transient
// failures (a network error, 408, 429, 5xx) are retried with backoff inside the deadline.
import {
  type AuditExportOutcome,
  type AuditSpan,
  type AuditSpanExporterPort,
  type OtlpResource,
  toOtlpJson,
} from "@infra-plane/core";

export interface OtlpHeader {
  readonly name: string;
  /** The value now, or null when the secret reference is not available. Called on every send. */
  resolve(): string | null;
  /** The reference's name for messages ("env:NAME" or "file:/path"); never the value. */
  readonly reference: string;
}

export interface OtlpHttpOptions {
  /** Base URL of the collector, for example "https://collector.example.internal:4318". */
  readonly endpoint: string;
  readonly headers?: readonly OtlpHeader[];
  readonly resource?: OtlpResource;
  /** Attempts per batch, first included. Default 3. */
  readonly attempts?: number;
  /** Delay before the second attempt; doubles each time. Default 500 ms. */
  readonly backoffMs?: number;
  /** Injected for tests. */
  readonly fetch?: typeof fetch;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly now?: () => Date;
}

const RETRY_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

/** `<endpoint>/v1/traces`, whatever slashes the endpoint ends with. */
export const tracesUrl = (endpoint: string): string =>
  `${endpoint.replace(/\/+$/, "").replace(/\/v1\/traces$/, "")}/v1/traces`;

export const createOtlpHttpExporter = (opts: OtlpHttpOptions): AuditSpanExporterPort => {
  const doFetch = opts.fetch ?? fetch;
  const sleep = opts.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = opts.now ?? (() => new Date());
  const attempts = Math.max(1, opts.attempts ?? 3);
  const url = tracesUrl(opts.endpoint);

  return {
    kind: "otlp-http",
    async export(spans: readonly AuditSpan[], deadline: Date): Promise<AuditExportOutcome> {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      for (const h of opts.headers ?? []) {
        const value = h.resolve();
        if (value === null || value === "") {
          return {
            ok: false,
            error: `header ${h.name}: the secret reference ${h.reference} is not available`,
            retryable: false,
          };
        }
        headers[h.name] = value;
      }
      const body = JSON.stringify(toOtlpJson(spans, opts.resource));
      let last = "not sent";
      let delay = opts.backoffMs ?? 500;
      for (let attempt = 1; attempt <= attempts; attempt++) {
        const remaining = deadline.getTime() - now().getTime();
        if (remaining <= 0) {
          return { ok: false, error: `${last}; past the deadline`, retryable: true };
        }
        try {
          const res = await doFetch(url, {
            method: "POST",
            headers,
            body,
            signal: AbortSignal.timeout(remaining),
          });
          if (res.status >= 200 && res.status < 300) return { ok: true, accepted: spans.length };
          last = `the collector answered ${res.status}`;
          if (!RETRY_STATUS.has(res.status)) return { ok: false, error: last, retryable: false };
        } catch (err) {
          const timedOut =
            err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
          last = timedOut ? "the collector timed out" : "the collector could not be reached";
        }
        if (attempt < attempts) {
          await sleep(delay);
          delay *= 2;
        }
      }
      return { ok: false, error: last, retryable: true };
    },
  };
};
