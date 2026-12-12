// Log-query port (ADR-0033, spec 061): searches a central log store in neutral terms. The port
// speaks labels, not entities; the core maps entity keys to label selectors (research R3). Selectors
// are grouped: labels inside a group are AND-ed (host and container for a workload), groups are
// OR-ed (several entities). Loki is the first adapter, VictoriaLogs the second. Read-only. Adapters throw only PortError with codes Unreachable | Forbidden |
// Invalid | Unsupported, put the store's message through redaction, and never put a credential in
// a message.

export type LogLevel = "error" | "warn" | "info" | "debug";

export interface LabelSelector {
  readonly label: string;
  readonly value: string;
}

export interface LogQuery {
  /**
   * Groups OR-ed with each other; the selectors inside a group are AND-ed. Empty groups are
   * ignored; no non-empty group means every stream.
   */
  readonly selectors: readonly (readonly LabelSelector[])[];
  /** Every term must match. */
  readonly terms: readonly string[];
  /** No excluded term may match. */
  readonly excludeTerms: readonly string[];
  readonly level: LogLevel | null;
  readonly from: Date;
  readonly to: Date;
  readonly limit: number;
}

export interface StoreLogLine {
  readonly at: Date;
  readonly labels: Readonly<Record<string, string>>;
  readonly level: LogLevel | null;
  /** Raw as the store holds it; the core redacts and cuts it. */
  readonly text: string;
}

export interface LogStoreCapabilities {
  /** `queryNative` is served. */
  readonly nativeQuery: boolean;
  /** The native language's name, for example "LogsQL"; null without native queries. */
  readonly language: string | null;
  /** The store's retention in days, when known. */
  readonly retentionDays: number | null;
  /** Lines carry labels the core can place on entities. */
  readonly labels: boolean;
}

export interface LogLinesResult {
  /** Newest first, at most `limit`. */
  readonly lines: StoreLogLine[];
  /** More lines exist than were returned. */
  readonly more: boolean;
}

export interface LogCountBucket {
  readonly at: Date;
  readonly count: number;
}

export interface LogQueryPort {
  /** The store name from configuration. */
  readonly name: string;
  /** "victorialogs" | "fake" | later others. */
  readonly kind: string;
  capabilities(): LogStoreCapabilities;
  /** The native text a query compiles to; shown beside the neutral fields. Pure. */
  compile(q: LogQuery): string;
  /** A `deadline` already past throws Unreachable. */
  query(q: LogQuery, deadline: Date): Promise<LogLinesResult>;
  /** Buckets ascending by time, `stepSec` wide, over `q.from` to `q.to`; `limit` is ignored. */
  countOverTime(q: LogQuery, stepSec: number, deadline: Date): Promise<LogCountBucket[]>;
  /** Throws Unsupported unless `capabilities().nativeQuery`; a refused text throws Invalid. */
  queryNative(
    text: string,
    from: Date,
    to: Date,
    limit: number,
    deadline: Date,
  ): Promise<LogLinesResult>;
}
