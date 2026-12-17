// MCP upstream port (ADR-0070, spec 077 D1): sends one JSON-RPC message to one upstream MCP server
// and returns its reply. Adapters: Streamable HTTP (JSON or SSE replies) and an in-process fake. The
// port judges nothing: a JSON-RPC error in the reply is a reply, not a failure. Transport failures
// throw `McpUpstreamError` with a safe message: never a header value, a URL's credentials or the
// upstream's body.

export type JsonRpcId = string | number | null;

/** One JSON-RPC 2.0 message as the gateway holds it (a request, a notification or a response). */
export interface JsonRpcMessage {
  readonly jsonrpc: "2.0";
  readonly id?: JsonRpcId;
  readonly method?: string;
  readonly params?: unknown;
  readonly result?: unknown;
  readonly error?: { readonly code: number; readonly message: string; readonly data?: unknown };
}

/** Where and how to reach one upstream. Header values are resolved by the caller of the port. */
export interface McpUpstreamTarget {
  readonly name: string;
  readonly url: string;
  /** Resolved header values: the one place a value passes through. Never logged. */
  readonly headers: Readonly<Record<string, string>>;
  readonly timeoutMs: number;
}

export interface McpSendOptions {
  /** The `Mcp-Session-Id` the caller holds, passed through to a stateful upstream. */
  readonly sessionId?: string;
  /** The `MCP-Protocol-Version` the caller sent. */
  readonly protocolVersion?: string;
}

export type McpSendResult =
  /** The reply to a request. `sessionId` is the upstream's `Mcp-Session-Id`, when it set one. */
  | { readonly kind: "response"; readonly message: JsonRpcMessage; readonly sessionId?: string }
  /** A notification was accepted (HTTP 202); there is no reply. */
  | { readonly kind: "accepted" };

export type McpUpstreamErrorCode = "unreachable" | "timeout" | "error";

export class McpUpstreamError extends Error {
  readonly code: McpUpstreamErrorCode;
  constructor(code: McpUpstreamErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = `McpUpstreamError(${code})`;
    this.code = code;
  }
}

export const isMcpUpstreamError = (err: unknown): err is McpUpstreamError =>
  err instanceof McpUpstreamError;

export interface McpUpstreamPort {
  /** The transport this adapter serves: `http`, or `fake` for the demo. */
  readonly transport: string;
  send(
    target: McpUpstreamTarget,
    message: JsonRpcMessage,
    options?: McpSendOptions,
  ): Promise<McpSendResult>;
}
