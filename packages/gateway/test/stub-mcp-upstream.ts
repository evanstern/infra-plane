// A scripted MCP upstream for core tests (the real fake lives in packages/mcp-upstream-fake, which
// the core never imports). It serves a mutable tool list, records every message it receives and
// can be made to fail.
import {
  type JsonRpcMessage,
  type McpSendOptions,
  type McpSendResult,
  McpUpstreamError,
  type McpUpstreamErrorCode,
  type McpUpstreamPort,
  type McpUpstreamTarget,
} from "../src/index.js";

export interface StubTool {
  name: string;
  readOnlyHint?: boolean;
}

export interface StubMcpUpstream extends McpUpstreamPort {
  tools: StubTool[];
  failWith: McpUpstreamErrorCode | null;
  /** Reply to every request with this JSON-RPC error. */
  rpcError: { code: number; message: string } | null;
  /** The `result` of every `tools/call` reply; default one text block, "ok". */
  callResult: unknown;
  sessionId: string | null;
  readonly received: {
    target: McpUpstreamTarget;
    message: JsonRpcMessage;
    options: McpSendOptions;
  }[];
  methods(): string[];
}

export const createStubMcpUpstream = (tools: StubTool[] = []): StubMcpUpstream => {
  const received: StubMcpUpstream["received"] = [];
  const stub: StubMcpUpstream = {
    transport: "http",
    tools,
    failWith: null,
    rpcError: null,
    callResult: { content: [{ type: "text", text: "ok" }] },
    sessionId: null,
    received,
    methods: () => received.map((r) => r.message.method ?? ""),
    async send(target, message, options = {}): Promise<McpSendResult> {
      received.push({ target, message, options });
      if (stub.failWith) throw new McpUpstreamError(stub.failWith, `stub ${stub.failWith}`);
      if (message.id === undefined) return { kind: "accepted" };
      const id = message.id;
      const reply = (result: unknown): McpSendResult => ({
        kind: "response",
        message: { jsonrpc: "2.0", id, result },
        ...(stub.sessionId ? { sessionId: stub.sessionId } : {}),
      });
      if (stub.rpcError) {
        return { kind: "response", message: { jsonrpc: "2.0", id, error: stub.rpcError } };
      }
      switch (message.method) {
        case "tools/list":
          return reply({
            tools: stub.tools.map((t) => ({
              name: t.name,
              description: `${t.name} tool`,
              inputSchema: { type: "object" },
              ...(t.readOnlyHint === undefined
                ? {}
                : { annotations: { readOnlyHint: t.readOnlyHint } }),
            })),
          });
        case "tools/call":
          return reply(stub.callResult);
        default:
          return reply({});
      }
    },
  };
  return stub;
};
