// Every Hermes wire name this adapter assumes, in one place. The Hermes docs name the endpoints,
// statuses and event types but not the event payload fields, so each field below is a list of
// candidate names tried in order; a payload that has none of them yields an empty value, never an
// error. When a recorded real run shows the true names, edit this file and the fixtures only.
import type { AgentRunState } from "@infra-plane/core";

/** Documented: run status -> port state (spec 052 D2). Unlisted statuses are treated as working. */
export const STATUS_STATE: Readonly<Record<string, AgentRunState>> = {
  started: "working",
  running: "working",
  stopping: "working",
  unknown: "working",
  waiting_for_approval: "input-required",
  completed: "completed",
  failed: "failed",
  interrupted: "failed",
  cancelled: "canceled",
  canceled: "canceled",
};

/** Documented SSE event types the adapter acts on. Anything else is ignored. */
export const EVENT = {
  delta: "message.delta",
  interim: "message.interim",
  toolStarted: "tool.started",
  toolCompleted: "tool.completed",
  approval: "approval.request",
  completed: "run.completed",
} as const;

/** ASSUMED payload field names, candidates in priority order. */
export const FIELD = {
  /** Event type when the SSE frame has no `event:` line. */
  type: ["type", "event"],
  /** Text of a message.delta / message.interim. */
  text: ["delta", "text", "content"],
  /** The final output of run.completed (and of GET /v1/runs/{id}). */
  output: ["output", "result", "text"],
  toolName: ["tool", "name", "tool_name"],
  toolArgs: ["arguments", "args", "input", "params"],
  toolResult: ["result", "output", "content", "summary"],
  /** Pairs a tool.completed with its tool.started. */
  toolCallId: ["tool_call_id", "call_id", "id"],
  timestamp: ["timestamp", "ts", "created_at", "time"],
  error: ["error", "message"],
  runId: ["run_id"],
  status: ["status"],
  sessionId: ["session_id"],
} as const;

/** infra-plane's plan tool, bare or prefixed by an MCP server name (`infra_plan_change`). */
export const PLAN_TOOL = /(^|[_.:/-])plan_change$/;
/** A plan id is an infra-plane URN (ADR-0020); found anywhere in the tool's result. */
export const PLAN_ID = /urn:infra-plane:plan:[A-Za-z0-9._~-]+/;

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export const pick = (o: Record<string, unknown>, keys: readonly string[]): unknown => {
  for (const k of keys) if (o[k] !== undefined && o[k] !== null) return o[k];
  return undefined;
};

export const pickString = (o: Record<string, unknown>, keys: readonly string[]): string | null => {
  const v = pick(o, keys);
  return typeof v === "string" ? v : null;
};

/** Arguments as an object: an object as is, a JSON string parsed, anything else empty. */
export const asArguments = (v: unknown): Record<string, unknown> => {
  if (isRecord(v)) return v;
  if (typeof v === "string") {
    try {
      const parsed: unknown = JSON.parse(v);
      if (isRecord(parsed)) return parsed;
    } catch {
      // not JSON: no arguments to show
    }
  }
  return {};
};

/** One line for a tool row: a string as is, an object as compact JSON, bounded. */
export const summarize = (v: unknown, max = 200): string => {
  const s = typeof v === "string" ? v : v === undefined ? "" : JSON.stringify(v);
  const flat = (s ?? "").replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

export const asDate = (v: unknown, fallback: Date): Date => {
  if (typeof v === "number" && Number.isFinite(v)) {
    const d = new Date(v < 1e12 ? v * 1000 : v);
    return Number.isNaN(d.getTime()) ? fallback : d;
  }
  if (typeof v === "string" && v.length > 0) {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? fallback : d;
  }
  return fallback;
};
