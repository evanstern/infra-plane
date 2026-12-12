// Every OpenClaw gateway wire name this adapter reads or sends, in one place (spec 079 D3,
// ADR-0072).
//
// SOURCES (the docs the `openclaw` npm package ships under docs/gateway, release 2026.12.10, read
// 2026-12-12 from the registry tarball; nothing was run against a real gateway):
//   docs/gateway/protocol.md, protocol/transport.md
//     WebSocket, text JSON frames; the first client frame must be a `connect` request. Frames:
//     request  { type: "req", id, method, params }
//     response { type: "res", id, ok, payload | error }
//     event    { type: "event", event, payload, seq? }
//   protocol/handshake.md
//     the gateway sends event `connect.challenge` first; the client answers `connect` with
//     { minProtocol, maxProtocol (4), client { id, version, platform, mode }, role "operator",
//       scopes ["operator.read", "operator.write"], auth { token } }; the reply is a
//     `hello-ok` payload.
//   protocol/rpc-session-control.md
//     sessions.create (key, agentId?, idempotencyKey?), chat.send (sessionKey, message,
//     idempotencyKey; a duplicate returns the cached ack, or { runId, status: "in_flight" }),
//     chat.abort (sessionKey, runId?), chat.history (its sessionInfo carries hasActiveRun),
//     sessions.abort.
//   protocol/rpc-bootstrap-and-events.md
//     sessions.messages.subscribe (key) for a session's live `chat` and `agent` events; `chat`
//     events end in state final | aborted | error (error has errorMessage); `agent` events carry
//     a `stream` (assistant text uses data.delta / data.text; tools, lifecycle and others are
//     other streams); the `health` method returns the gateway health snapshot.
//
// ASSUMED (not stated in those pages; a live run, with the operator's go-ahead, confirms them):
//   - that a client id of "infra-plane" and mode "operator" are accepted, and that a shared token
//     alone is enough (no device identity or pairing, which a non-loopback gateway may demand);
//   - the payload of a tool `agent` event: stream "tool", data { phase "start" | "result" | "end",
//     name, toolCallId, args, result };
//   - the payload of a lifecycle `agent` event: stream "lifecycle", data { phase "start" | "end" };
//   - that a `chat` event carries sessionKey and runId, and its message as `message` with
//     `content` (a string or blocks with `text`) or `text`;
//   - the shape of a chat.history reply: { messages: [{ role, content | text }], sessionInfo };
//   - that an unknown session key makes chat.history fail with a code naming not-found;
//   - that sessions.create accepts a caller-chosen `key` and adopts an existing one.
// Each field below is a list of candidate names tried in order; a payload with none of them yields
// an empty value, never an error.
import type { AgentRunState } from "@infra-plane/core";

export const PROTOCOL = { min: 4, max: 4 } as const;

/** What the connect frame says about this client. */
export const CLIENT = {
  id: "infra-plane",
  mode: "operator",
  platform: "linux",
  role: "operator",
  scopes: ["operator.read", "operator.write"],
} as const;

export const METHOD = {
  connect: "connect",
  health: "health",
  createSession: "sessions.create",
  subscribe: "sessions.messages.subscribe",
  send: "chat.send",
  abort: "chat.abort",
  history: "chat.history",
} as const;

export const EVENT = {
  challenge: "connect.challenge",
  chat: "chat",
  agent: "agent",
} as const;

/** `chat` event states. */
export const CHAT_STATE: Readonly<Record<string, AgentRunState | "delta">> = {
  delta: "delta",
  final: "completed",
  aborted: "canceled",
  error: "failed",
};

/** `agent` event streams the adapter acts on; others are ignored. */
export const STREAM = { tool: "tool", lifecycle: "lifecycle" } as const;
export const PHASE = {
  toolStart: ["start", "started"],
  toolEnd: ["result", "end", "completed", "done"],
  runStart: ["start", "started"],
} as const;

export const FIELD = {
  id: ["id"],
  sessionKey: ["sessionKey", "key"],
  runId: ["runId", "run_id"],
  state: ["state"],
  stream: ["stream"],
  data: ["data"],
  phase: ["phase"],
  message: ["message"],
  text: ["text", "content"],
  errorMessage: ["errorMessage", "error", "message"],
  toolName: ["name", "tool", "toolName"],
  toolCallId: ["toolCallId", "callId", "id"],
  toolArgs: ["args", "arguments", "input", "params"],
  toolResult: ["result", "output", "content", "summary"],
  messages: ["messages", "history"],
  role: ["role"],
  sessionInfo: ["sessionInfo"],
  hasActiveRun: ["hasActiveRun"],
  ts: ["ts", "timestamp", "at"],
} as const;

/** Error codes on a failed response, by meaning. Assumed, matched case-insensitively. */
export const ERROR_CODE = {
  notFound: /not.?found|unknown.?session|no.?such/i,
  forbidden: /unauthori[sz]ed|forbidden|auth|scope|denied/i,
  conflict: /conflict|in.?flight|busy/i,
  unavailable: /unavailable|timeout|rate/i,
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

export const pickRecord = (
  o: Record<string, unknown>,
  keys: readonly string[],
): Record<string, unknown> => {
  const v = pick(o, keys);
  return isRecord(v) ? v : {};
};

/** The text of a message: a string, `{ text }`, or `content` as a string or blocks with text. */
export const textOf = (m: unknown): string => {
  if (typeof m === "string") return m;
  if (!isRecord(m)) return "";
  const c = pick(m, FIELD.text);
  if (typeof c === "string") return c;
  if (Array.isArray(c)) {
    return c
      .map((b) => (typeof b === "string" ? b : isRecord(b) ? (pickString(b, ["text"]) ?? "") : ""))
      .filter((t) => t !== "")
      .join("\n");
  }
  return "";
};

/** Arguments of a tool call as an object: an object as is, a JSON string parsed, else empty. */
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
