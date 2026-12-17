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
  /** Which protocol era the stub speaks; a 2025 stub answers `server/discover` method-not-found. */
  era: "2025" | "2026";
  /** A 2026 stub advertises the Tasks extension in `server/discover`. */
  tasks: boolean;
  /** Overrides the reply to a message (`undefined` falls through to the stub's own answer). */
  script:
    | ((
        message: JsonRpcMessage,
      ) => { result: unknown } | { error: NonNullable<JsonRpcMessage["error"]> } | undefined)
    | null;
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
    era: "2025",
    tasks: false,
    script: null,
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
      const scripted = stub.script?.(message);
      if (scripted !== undefined) {
        return "error" in scripted
          ? { kind: "response", message: { jsonrpc: "2.0", id, error: scripted.error } }
          : reply(scripted.result);
      }
      if (message.method === "server/discover") {
        if (stub.era !== "2026") {
          return {
            kind: "response",
            message: { jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } },
          };
        }
        return reply({
          resultType: "complete",
          supportedVersions: ["2026-07-28"],
          capabilities: {
            tools: {},
            ...(stub.tasks ? { extensions: { "io.modelcontextprotocol/tasks": {} } } : {}),
          },
          ttlMs: 0,
          cacheScope: "public",
        });
      }
      if (stub.rpcError) {
        return { kind: "response", message: { jsonrpc: "2.0", id, error: stub.rpcError } };
      }
      switch (message.method) {
        case "tools/list":
          return reply({
            ...(stub.era === "2026"
              ? { resultType: "complete", ttlMs: 300_000, cacheScope: "public" }
              : {}),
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
          return reply(
            stub.era === "2026" && typeof stub.callResult === "object" && stub.callResult !== null
              ? { resultType: "complete", ...stub.callResult }
              : stub.callResult,
          );
        default:
          return reply({});
      }
    },
  };
  return stub;
};
