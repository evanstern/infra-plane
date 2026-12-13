// Fake audit span exporter (ADR-0111, spec 123): keeps what it was sent, in memory, for tests and
// the demo. `failNext(n)` makes the next n exports fail, so a test can check that the cursor stays
// put and that a repeat is accepted.
import type { AuditExportOutcome, AuditSpan, AuditSpanExporterPort } from "@infra-plane/core";

export interface FakeAuditExporter extends AuditSpanExporterPort {
  /** Every accepted batch, in order. */
  readonly batches: readonly (readonly AuditSpan[])[];
  /** Every accepted span, in order. */
  spans(): AuditSpan[];
  /** Makes the next `n` exports fail with `error` (retryable by default). */
  failNext(n: number, error?: string, retryable?: boolean): void;
  /** The number of export calls, failed ones included. */
  readonly calls: number;
}

export const createFakeAuditExporter = (): FakeAuditExporter => {
  const batches: (readonly AuditSpan[])[] = [];
  let failures = 0;
  let failure = { error: "the fake collector refused the batch", retryable: true };
  let calls = 0;
  return {
    kind: "fake",
    batches,
    get calls() {
      return calls;
    },
    spans: () => batches.flatMap((b) => [...b]),
    failNext(n, error, retryable = true) {
      failures = n;
      failure = { error: error ?? failure.error, retryable };
    },
    async export(spans): Promise<AuditExportOutcome> {
      calls += 1;
      if (failures > 0) {
        failures -= 1;
        return { ok: false, ...failure };
      }
      batches.push([...spans]);
      return { ok: true, accepted: spans.length };
    },
  };
};
