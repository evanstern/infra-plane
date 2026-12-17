// The projection of audit rows to OpenTelemetry spans (ADR-0111, spec 123). Pure: the audit table
// stays the record of truth, spans are computed from rows on demand and never stored. Ids are
// deterministic (a hash of the grouping key, and of the row's own hash), so an export can be
// repeated and checked, and every span names its row's seq and hash.
//
// Grouping, in order of precedence: an assistant turn (conversationId + turnId) is one trace; a
// plan lifecycle (planId) is one trace; any other row is a trace of one span, keyed by its seq.
// Naming follows the OpenTelemetry GenAI semantic conventions at AUDIT_SEMCONV_VERSION.
import { createHash } from "node:crypto";
import { parseTraceparent } from "@infra-plane/contracts";
import { type AuditEntry, canonicalJson } from "../domain/audit.js";
import {
  AUDIT_SEMCONV_VERSION,
  type AuditSpan,
  type AuditSpanAttributeValue,
  type AuditSpanStatusCode,
} from "../ports/audit-span-exporter.js";

/** The agent name on a turn's root span. */
export const AUDIT_SPAN_AGENT_NAME = "infra-plane";
/** The instrumentation scope the spans are exported under. */
export const AUDIT_SPAN_SCOPE = "infra-plane.audit";

export interface ProjectOptions {
  /** True (IP_AUDIT_EXPORT_CONTENT=args) adds each row's own `args` as `infra_plane.args`. */
  readonly includeArgs?: boolean;
}

const sha = (text: string): string => createHash("sha256").update(text).digest("hex");

/** The trace a row belongs to, and how that trace is named. */
export type TraceKey =
  | { readonly kind: "turn"; readonly key: string }
  | { readonly kind: "plan"; readonly key: string }
  | { readonly kind: "row"; readonly key: string }
  /** A caller's own trace (a W3C `traceparent` on the row's target, spec 175 D8): `remote:<trace id>`. */
  | { readonly kind: "remote"; readonly key: string };

const REMOTE_PREFIX = "remote:";

/** The caller's trace context a row carries in its target, when it is a valid `traceparent`. */
const remoteContextOf = (e: AuditEntry) => parseTraceparent(asRecord(e.target).traceparent);

export const traceKeyOf = (e: AuditEntry): TraceKey => {
  if (e.conversationId !== undefined && e.turnId !== undefined) {
    return { kind: "turn", key: `turn:${e.conversationId}:${e.turnId}` };
  }
  if (e.planId !== null) return { kind: "plan", key: `plan:${e.planId}` };
  const remote = remoteContextOf(e);
  if (remote !== null) return { kind: "remote", key: `${REMOTE_PREFIX}${remote.traceId}` };
  return { kind: "row", key: `row:${e.seq}` };
};

export const traceIdOf = (key: string): string =>
  key.startsWith(REMOTE_PREFIX) ? key.slice(REMOTE_PREFIX.length) : sha(key).slice(0, 32);
const rootSpanIdOf = (key: string): string => sha(`root:${key}`).slice(0, 16);
const rowSpanIdOf = (e: AuditEntry): string => e.hash.slice(0, 16);

const statusOf = (outcome: AuditEntry["outcome"]): { code: AuditSpanStatusCode } => {
  if (outcome === "allowed" || outcome === "succeeded" || outcome === "input_required")
    return { code: "ok" };
  if (outcome === "refused" || outcome === "failed") return { code: "error" };
  return { code: "unset" };
};

const asRecord = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

/** The audit tool name of a log-only policy's would-deny row (ADR-0133 decision 7). */
export const WOULD_DENY_TOOL = "authz.would_deny";

const MAX_TARGET_KEYS = 12;
const MAX_VALUE = 200;

const clip = (s: string): string => (s.length <= MAX_VALUE ? s : `${s.slice(0, MAX_VALUE - 1)}…`);

/** The attributes every span has from its row. */
const rowAttributes = (
  e: AuditEntry,
  opts: ProjectOptions,
): Record<string, AuditSpanAttributeValue> => {
  const a: Record<string, AuditSpanAttributeValue> = {
    "infra_plane.audit.seq": e.seq,
    "infra_plane.audit.hash": e.hash,
    "infra_plane.actor": e.actorKey ?? (e.actor.kind === "system" ? "system" : e.actor.kind),
    "infra_plane.surface": e.surface,
    "infra_plane.tool": e.tool,
    "infra_plane.outcome": e.outcome,
  };
  if (e.kind !== undefined) a["infra_plane.kind"] = e.kind;
  if (e.via !== undefined) a["infra_plane.via"] = e.via;
  if (e.reason !== null) a["infra_plane.reason"] = clip(e.reason);
  if (e.planId !== null) a["infra_plane.plan_id"] = e.planId;
  // ADR-0133 decision 8 (names follow ADR-0111): the decision and the policies behind it.
  if (e.authz !== undefined) {
    a["authz.decision"] = e.authz.decision;
    a["authz.policy_ids"] = e.authz.policyIds.join(",");
  }
  if (e.tool === WOULD_DENY_TOOL) a["authz.would_deny"] = true;
  if (typeof e.vmid === "number") a["infra_plane.vmid"] = e.vmid;
  let n = 0;
  for (const [k, v] of Object.entries(e.target ?? {}).sort(([x], [y]) => x.localeCompare(y))) {
    if (n >= MAX_TARGET_KEYS) break;
    if (typeof v === "string") a[`infra_plane.target.${k}`] = clip(v);
    else if (typeof v === "number" || typeof v === "boolean") a[`infra_plane.target.${k}`] = v;
    else continue;
    n += 1;
  }
  if (opts.includeArgs === true && e.args !== null && e.args !== undefined) {
    const json = canonicalJson(e.args);
    if (json !== "{}") a["infra_plane.args"] = json;
  }
  return a;
};

const callIdOf = (e: AuditEntry): string | null => {
  const args = asRecord(e.args);
  return text(args.toolCallId) ?? text(args.callId);
};

const modelOf = (rows: readonly AuditEntry[]): string | null => {
  for (const e of rows) {
    const m = text(asRecord(e.args).model) ?? text(asRecord(e.target).model);
    if (m !== null) return m;
  }
  return null;
};

const actionOf = (rows: readonly AuditEntry[]): string => {
  for (const e of rows) {
    const action = text(asRecord(e.args).action);
    if (action !== null) return action;
  }
  return "change";
};

const worst = (rows: readonly AuditEntry[]): AuditSpanStatusCode =>
  rows.some((r) => r.outcome === "failed") ? "error" : "unset";

const atOf = (e: AuditEntry): Date => (e.at instanceof Date ? e.at : new Date(e.at));

/** Spans of one trace: a root, and one child per row. */
const traceSpans = (
  trace: TraceKey,
  rows: readonly AuditEntry[],
  opts: ProjectOptions,
): AuditSpan[] => {
  const traceId = traceIdOf(trace.key);
  const first = rows[0] as AuditEntry;
  const last = rows[rows.length - 1] as AuditEntry;
  const rootId = rootSpanIdOf(trace.key);
  const rootBase: Record<string, AuditSpanAttributeValue> = {
    "infra_plane.audit.seq": first.seq,
    "infra_plane.audit.hash": first.hash,
    "infra_plane.audit.first_seq": first.seq,
    "infra_plane.audit.last_seq": last.seq,
    "infra_plane.audit.rows": rows.length,
  };

  if (trace.kind === "turn") {
    const model = modelOf(rows);
    const root: AuditSpan = {
      traceId,
      spanId: rootId,
      parentSpanId: null,
      name: `invoke_agent ${AUDIT_SPAN_AGENT_NAME}`,
      start: atOf(first),
      end: atOf(last),
      status: { code: worst(rows) },
      attributes: {
        "gen_ai.operation.name": "invoke_agent",
        "gen_ai.agent.name": AUDIT_SPAN_AGENT_NAME,
        "gen_ai.conversation.id": first.conversationId as string,
        ...(model === null ? {} : { "gen_ai.request.model": model }),
        "infra_plane.actor": first.actorKey ?? first.actor.kind,
        "infra_plane.surface": first.surface,
        "infra_plane.turn_id": first.turnId as string,
        ...rootBase,
      },
    };
    const children = rows.map((e): AuditSpan => {
      const callId = callIdOf(e);
      return {
        traceId,
        spanId: rowSpanIdOf(e),
        parentSpanId: rootId,
        name: `execute_tool ${e.tool}`,
        start: atOf(e),
        end: atOf(e),
        status: statusOf(e.outcome),
        attributes: {
          "gen_ai.operation.name": "execute_tool",
          "gen_ai.tool.name": e.tool,
          ...(callId === null ? {} : { "gen_ai.tool.call.id": callId }),
          "gen_ai.conversation.id": e.conversationId as string,
          ...rowAttributes(e, opts),
        },
      };
    });
    return [root, ...children];
  }

  if (trace.kind === "plan") {
    const root: AuditSpan = {
      traceId,
      spanId: rootId,
      parentSpanId: null,
      name: `plan ${actionOf(rows)}`,
      start: atOf(first),
      end: atOf(last),
      status: { code: worst(rows) },
      attributes: {
        "infra_plane.plan_id": first.planId as string,
        "infra_plane.plan_action": actionOf(rows),
        ...rootBase,
      },
    };
    const children = rows.map(
      (e): AuditSpan => ({
        traceId,
        spanId: rowSpanIdOf(e),
        parentSpanId: rootId,
        name: e.tool,
        start: atOf(e),
        end: atOf(e),
        status: statusOf(e.outcome),
        attributes: rowAttributes(e, opts),
      }),
    );
    return [root, ...children];
  }

  // A caller's trace: each row is a span of that trace, a child of the caller's own span.
  if (trace.kind === "remote") {
    return rows.map((e): AuditSpan => {
      const remote = remoteContextOf(e);
      return {
        traceId,
        spanId: rowSpanIdOf(e),
        parentSpanId: remote?.parentId ?? null,
        name: e.tool,
        start: atOf(e),
        end: atOf(e),
        status: statusOf(e.outcome),
        attributes: rowAttributes(e, opts),
      };
    });
  }

  // A single row: one span, the trace's root.
  const e = first;
  const assistant = e.via === "assistant";
  const callId = callIdOf(e);
  return [
    {
      traceId,
      spanId: rowSpanIdOf(e),
      parentSpanId: null,
      name: assistant ? `execute_tool ${e.tool}` : e.tool,
      start: atOf(e),
      end: atOf(e),
      status: statusOf(e.outcome),
      attributes: {
        ...(assistant
          ? {
              "gen_ai.operation.name": "execute_tool",
              "gen_ai.tool.name": e.tool,
              ...(callId === null ? {} : { "gen_ai.tool.call.id": callId }),
              ...(e.conversationId === undefined
                ? {}
                : { "gen_ai.conversation.id": e.conversationId }),
            }
          : {}),
        ...rowAttributes(e, opts),
      },
    },
  ];
};

export interface ProjectedTrace {
  readonly trace: TraceKey;
  readonly traceId: string;
  /** The audit rows of the trace, in seq order. */
  readonly rows: readonly AuditEntry[];
  readonly spans: readonly AuditSpan[];
}

/** Groups rows into traces, in order of each trace's first row; rows in seq order. */
export const projectTraces = (
  entries: readonly AuditEntry[],
  opts: ProjectOptions = {},
): ProjectedTrace[] => {
  const groups = new Map<string, { trace: TraceKey; rows: AuditEntry[] }>();
  for (const e of [...entries].sort((a, b) => a.seq - b.seq)) {
    const trace = traceKeyOf(e);
    const g = groups.get(trace.key);
    if (g) g.rows.push(e);
    else groups.set(trace.key, { trace, rows: [e] });
  }
  return [...groups.values()].map((g) => ({
    trace: g.trace,
    traceId: traceIdOf(g.trace.key),
    rows: g.rows,
    spans: traceSpans(g.trace, g.rows, opts),
  }));
};

/** Every span of the entries, trace by trace. */
export const projectAuditSpans = (
  entries: readonly AuditEntry[],
  opts: ProjectOptions = {},
): AuditSpan[] => projectTraces(entries, opts).flatMap((t) => [...t.spans]);

// ---------------------------------------------------------------------------- OTLP JSON

type OtlpValue =
  | { stringValue: string }
  | { intValue: string }
  | { doubleValue: number }
  | { boolValue: boolean };

const otlpValue = (v: AuditSpanAttributeValue): OtlpValue => {
  if (typeof v === "string") return { stringValue: v };
  if (typeof v === "boolean") return { boolValue: v };
  return Number.isInteger(v) ? { intValue: String(v) } : { doubleValue: v };
};

const otlpAttrs = (attrs: Readonly<Record<string, AuditSpanAttributeValue>>) =>
  Object.entries(attrs)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => ({ key, value: otlpValue(value) }));

const nanos = (d: Date): string => (BigInt(d.getTime()) * 1_000_000n).toString();

const STATUS_CODE: Record<AuditSpanStatusCode, number> = { unset: 0, ok: 1, error: 2 };
/** OTLP span kind INTERNAL: the spans describe work inside infra-plane. */
const SPAN_KIND_INTERNAL = 1;

export interface OtlpResource {
  /** `service.name`; default "infra-plane". */
  readonly serviceName?: string;
  readonly serviceVersion?: string;
}

/** An OTLP/HTTP JSON trace export request (the body POSTed to `/v1/traces`). */
export const toOtlpJson = (
  spans: readonly AuditSpan[],
  resource: OtlpResource = {},
): Record<string, unknown> => ({
  resourceSpans: [
    {
      resource: {
        attributes: otlpAttrs({
          "service.name": resource.serviceName ?? AUDIT_SPAN_AGENT_NAME,
          ...(resource.serviceVersion === undefined
            ? {}
            : { "service.version": resource.serviceVersion }),
          "infra_plane.semconv.gen_ai": AUDIT_SEMCONV_VERSION,
        }),
      },
      scopeSpans: [
        {
          scope: { name: AUDIT_SPAN_SCOPE, version: AUDIT_SEMCONV_VERSION },
          spans: spans.map((s) => ({
            traceId: s.traceId,
            spanId: s.spanId,
            ...(s.parentSpanId === null ? {} : { parentSpanId: s.parentSpanId }),
            name: s.name,
            kind: SPAN_KIND_INTERNAL,
            startTimeUnixNano: nanos(s.start),
            endTimeUnixNano: nanos(s.end),
            attributes: otlpAttrs(s.attributes),
            status: {
              code: STATUS_CODE[s.status.code],
              ...(s.status.message === undefined ? {} : { message: s.status.message }),
            },
          })),
          schemaUrl: `https://opentelemetry.io/schemas/${AUDIT_SEMCONV_VERSION}`,
        },
      ],
      schemaUrl: `https://opentelemetry.io/schemas/${AUDIT_SEMCONV_VERSION}`,
    },
  ],
});
