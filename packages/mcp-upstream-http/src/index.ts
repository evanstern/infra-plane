// Streamable HTTP adapter for the MCP upstream port (ADR-0070, spec 077 D1). One POST per message;
// the reply is JSON or an SSE stream, of which the response matching the request's id is returned
// (progress notifications and other events are dropped in this card). Headers the gateway resolved
// are sent as given and appear in no error message, no URL and no log line.
import {
  type JsonRpcMessage,
  type McpSendOptions,
  type McpSendResult,
  McpUpstreamError,
  type McpUpstreamPort,
  type McpUpstreamTarget,
} from "@infra-plane/gateway";

/** The largest reply the adapter reads (bytes of text). */
export const MAX_REPLY_CHARS = 8 * 1024 * 1024;

export interface HttpMcpUpstreamOptions {
  /** Injected for tests; default: the global `fetch`. */
  readonly fetch?: typeof fetch;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

const asReply = (v: unknown): JsonRpcMessage | null =>
  isObject(v) && v.jsonrpc === "2.0" && ("result" in v || "error" in v)
    ? (v as unknown as JsonRpcMessage)
    : null;

/** The reply to `id` among the messages of a JSON body (a message or a batch). */
const pickReply = (value: unknown, id: JsonRpcMessage["id"]): JsonRpcMessage | null => {
  const items = Array.isArray(value) ? value : [value];
  const replies = items.map(asReply).filter((m): m is JsonRpcMessage => m !== null);
  return replies.find((m) => m.id === id) ?? (replies.length === 1 ? (replies[0] ?? null) : null);
};

/** The events of an SSE body: each event's `data:` lines joined, parsed as JSON when they parse. */
export const parseSse = (text: string): unknown[] => {
  const out: unknown[] = [];
  for (const block of text.split(/\r?\n\r?\n/)) {
    const data = block
      .split(/\r?\n/)
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).replace(/^ /, ""))
      .join("\n");
    if (data === "") continue;
    try {
      out.push(JSON.parse(data));
    } catch {
      // A non-JSON event is not a message; skip it.
    }
  }
  return out;
};

export const createHttpMcpUpstream = (options: HttpMcpUpstreamOptions = {}): McpUpstreamPort => {
  const doFetch = options.fetch ?? fetch;
  return {
    transport: "http",
    async send(
      target: McpUpstreamTarget,
      message: JsonRpcMessage,
      opts: McpSendOptions = {},
    ): Promise<McpSendResult> {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), target.timeoutMs);
      try {
        let res: Response;
        try {
          res = await doFetch(target.url, {
            method: "POST",
            redirect: "error",
            signal: controller.signal,
            headers: {
              ...target.headers,
              "content-type": "application/json",
              accept: "application/json, text/event-stream",
              ...(opts.sessionId ? { "mcp-session-id": opts.sessionId } : {}),
              ...(opts.protocolVersion ? { "mcp-protocol-version": opts.protocolVersion } : {}),
            },
            body: JSON.stringify(message),
          });
        } catch (err) {
          if (controller.signal.aborted) {
            throw new McpUpstreamError("timeout", "the MCP server did not answer in time");
          }
          throw new McpUpstreamError("unreachable", "the MCP server could not be reached", {
            cause: err,
          });
        }

        const sessionId = res.headers.get("mcp-session-id") ?? undefined;
        if (res.status === 202 || res.status === 204) {
          await res.body?.cancel().catch(() => undefined);
          return { kind: "accepted" };
        }
        let text: string;
        try {
          text = await res.text();
        } catch (err) {
          if (controller.signal.aborted) {
            throw new McpUpstreamError("timeout", "the MCP server did not answer in time");
          }
          throw new McpUpstreamError("unreachable", "the MCP server closed the connection", {
            cause: err,
          });
        }
        if (text.length > MAX_REPLY_CHARS) {
          throw new McpUpstreamError("error", "the MCP server's reply is too large");
        }
        const type = (res.headers.get("content-type") ?? "").toLowerCase();
        let parsed: unknown;
        if (type.includes("text/event-stream")) {
          parsed = parseSse(text);
        } else {
          try {
            parsed = JSON.parse(text);
          } catch {
            parsed = null;
          }
        }
        const reply = message.id === undefined ? null : pickReply(parsed, message.id);
        if (reply) return { kind: "response", message: reply, ...(sessionId ? { sessionId } : {}) };
        if (!res.ok) {
          throw new McpUpstreamError("error", `the MCP server answered HTTP ${res.status}`);
        }
        throw new McpUpstreamError("error", "the MCP server's reply is not a JSON-RPC response");
      } finally {
        clearTimeout(timer);
      }
    },
  };
};
