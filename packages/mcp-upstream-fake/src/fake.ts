// The in-process MCP upstream for tests and the demo (ADR-0070, spec 077 D11). It speaks the
// methods the gateway relays and nothing more, answers in the shape a Streamable HTTP server would,
// and can be made slow or down. A server is found by the URL's host: `demo.example.internal` is the
// demo server; any other host is unreachable, as a real unknown host would be. No network is used.
import {
  type JsonRpcMessage,
  type McpSendOptions,
  type McpSendResult,
  McpUpstreamError,
  type McpUpstreamPort,
  type McpUpstreamTarget,
} from "@infra-plane/gateway";

export const DEMO_HOST = "demo.example.internal";
export const DEMO_URL = `http://${DEMO_HOST}/mcp`;

export interface FakeTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
  /** Left out of the listing when undefined, as many real servers do. */
  readonly annotations?: Record<string, unknown>;
  call(args: Record<string, unknown>): string;
}

export interface FakeResource {
  readonly uri: string;
  readonly name: string;
  readonly mimeType: string;
  readonly text: string;
}

export interface FakeMcpServer {
  readonly name: string;
  readonly tools: readonly FakeTool[];
  readonly resources: readonly FakeResource[];
  /** When set, a call without this header value is refused (HTTP 401 in a real server). */
  readonly requireHeader?: { readonly name: string; readonly value: string };
  /** This server alone answers this slowly (added to `setDelayMs`). */
  readonly delayMs?: number;
  /**
   * The protocol era the server speaks (spec 175 D9). `2025` (the default) has the `initialize`
   * handshake and answers `server/discover` method-not-found; `2026` answers `server/discover`,
   * stamps `resultType` on results, and has no `initialize` or `ping`.
   */
  readonly era?: "2025" | "2026";
  /** A 2026 server advertises the Tasks extension in `server/discover`. */
  readonly tasks?: boolean;
}

/** One message the fake saw, for tests that assert what reached the upstream. */
export interface FakeCall {
  readonly method: string;
  readonly tool: string | null;
  readonly headers: Readonly<Record<string, string>>;
  readonly sessionId: string | null;
}

/** The observable state of the fake, as JSON (spec 170 D4). */
export interface FakeMcpUpstreamSnapshot {
  /** The tools called, in order, by name (`tools/call` messages only). */
  toolCalls: string[];
  /** Every message the fake saw, by method. */
  messages: number;
}

export interface FakeMcpUpstream extends McpUpstreamPort {
  /** Marks the adapter as a fake, so a task world accepts it (spec 170 D3). */
  readonly fake: true;
  /** What a task case grades: the tools called and how many messages arrived. */
  snapshot(): FakeMcpUpstreamSnapshot;
  readonly calls: readonly FakeCall[];
  /** Every message fails as unreachable while true. */
  setDown(down: boolean): void;
  /** Every answer takes this long (and a call whose timeout is shorter fails as a timeout). */
  setDelayMs(ms: number): void;
  /** Forgets the recorded calls only. */
  clearCalls(): void;
  /** Forgets the calls and restores speed and reachability. */
  reset(): void;
}

const echo: FakeTool = {
  name: "echo",
  description: "Returns its text unchanged.",
  inputSchema: { type: "object", properties: { text: { type: "string" } } },
  annotations: { readOnlyHint: true },
  call: (a) => String(a.text ?? ""),
};

const stats: FakeTool = {
  name: "stats",
  description: "Returns demo counters.",
  inputSchema: { type: "object", properties: {} },
  annotations: { readOnlyHint: true },
  // A JSON array of flat rows, so a pass-through result renders as a table (spec 078 D6).
  call: () =>
    JSON.stringify([
      { counter: "widgets", value: 3 },
      { counter: "uptimeDays", value: 12 },
    ]),
};

const restartThing: FakeTool = {
  name: "restart_thing",
  description: "Restarts a demo thing. Changes state, so it is not read-only.",
  inputSchema: { type: "object", properties: { name: { type: "string" } } },
  annotations: { readOnlyHint: false, destructiveHint: true },
  call: (a) => `restarted ${String(a.name ?? "thing")}`,
};

/** The demo server: three tools (two read-only) and one resource (D11). */
export const demoMcpServer = (): FakeMcpServer => ({
  name: "demo-upstream",
  tools: [echo, stats, restartThing],
  resources: [
    {
      uri: "demo://notes",
      name: "notes",
      mimeType: "text/plain",
      text: "Demo notes for the gateway.",
    },
  ],
});

const rpcError = (id: JsonRpcMessage["id"], code: number, message: string): JsonRpcMessage => ({
  jsonrpc: "2.0",
  id: id ?? null,
  error: { code, message },
});

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const answer = (server: FakeMcpServer, msg: JsonRpcMessage): JsonRpcMessage => {
  const id = msg.id ?? null;
  const params = isObject(msg.params) ? msg.params : {};
  const modern = server.era === "2026";
  const ok = (result: unknown): JsonRpcMessage => ({
    jsonrpc: "2.0",
    id,
    result: modern && isObject(result) ? { resultType: "complete", ...result } : result,
  });
  if (modern && (msg.method === "initialize" || msg.method === "ping")) {
    return rpcError(id, -32601, `Method not found: ${String(msg.method)}`);
  }
  switch (msg.method) {
    case "server/discover":
      if (!modern) return rpcError(id, -32601, "Method not found: server/discover");
      return ok({
        supportedVersions: ["2026-07-28"],
        capabilities: {
          tools: {},
          resources: {},
          ...(server.tasks ? { extensions: { "io.modelcontextprotocol/tasks": {} } } : {}),
        },
        _meta: { "io.modelcontextprotocol/serverInfo": { name: server.name, version: "0.0.0" } },
        ttlMs: 0,
        cacheScope: "public",
      });
    case "initialize":
      return ok({
        protocolVersion:
          typeof params.protocolVersion === "string" ? params.protocolVersion : "2025-06-18",
        capabilities: { tools: {}, resources: {}, prompts: {} },
        serverInfo: { name: server.name, version: "0.0.0" },
      });
    case "ping":
      return ok({});
    case "tools/list":
      return ok({
        ...(modern ? { ttlMs: 0, cacheScope: "public" } : {}),
        tools: server.tools.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
          ...(t.annotations ? { annotations: t.annotations } : {}),
        })),
      });
    case "tools/call": {
      const tool = server.tools.find((t) => t.name === params.name);
      if (!tool) return rpcError(id, -32602, `Unknown tool: ${String(params.name)}`);
      const args = isObject(params.arguments) ? params.arguments : {};
      return ok({ content: [{ type: "text", text: tool.call(args) }], isError: false });
    }
    case "resources/list":
      return ok({
        resources: server.resources.map((r) => ({
          uri: r.uri,
          name: r.name,
          mimeType: r.mimeType,
        })),
      });
    case "resources/read": {
      const r = server.resources.find((x) => x.uri === params.uri);
      if (!r) return rpcError(id, -32002, `Unknown resource: ${String(params.uri)}`);
      return ok({ contents: [{ uri: r.uri, mimeType: r.mimeType, text: r.text }] });
    }
    case "prompts/list":
      return ok({ prompts: [] });
    case "prompts/get":
      return rpcError(id, -32602, `Unknown prompt: ${String(params.name)}`);
    default:
      return rpcError(id, -32601, `Method not found: ${String(msg.method)}`);
  }
};

export interface FakeMcpUpstreamOptions {
  /** Servers by URL host. Default: the demo server at `demo.example.internal`. */
  readonly servers?: Readonly<Record<string, FakeMcpServer>>;
}

export const createFakeMcpUpstream = (options: FakeMcpUpstreamOptions = {}): FakeMcpUpstream => {
  const servers = options.servers ?? { [DEMO_HOST]: demoMcpServer() };
  const calls: FakeCall[] = [];
  let down = false;
  let delayMs = 0;

  return {
    transport: "fake",
    fake: true as const,
    snapshot: () => ({
      toolCalls: calls.flatMap((c) => (c.tool === null ? [] : [c.tool])),
      messages: calls.length,
    }),
    get calls() {
      return calls;
    },
    setDown(v) {
      down = v;
    },
    setDelayMs(ms) {
      delayMs = ms;
    },
    clearCalls() {
      calls.length = 0;
    },
    reset() {
      calls.length = 0;
      down = false;
      delayMs = 0;
    },
    async send(
      target: McpUpstreamTarget,
      message: JsonRpcMessage,
      opts: McpSendOptions = {},
    ): Promise<McpSendResult> {
      let host: string;
      try {
        host = new URL(target.url).hostname;
      } catch {
        throw new McpUpstreamError("error", "the URL is not valid");
      }
      const server = servers[host];
      if (down || !server)
        throw new McpUpstreamError("unreachable", "the MCP server is unreachable");
      const wait = delayMs + (server.delayMs ?? 0);
      if (wait > 0) {
        if (wait > target.timeoutMs) {
          await sleep(target.timeoutMs);
          throw new McpUpstreamError("timeout", "the MCP server did not answer in time");
        }
        await sleep(wait);
      }
      const need = server.requireHeader;
      if (need && target.headers[need.name] !== need.value) {
        throw new McpUpstreamError("error", "the MCP server refused the request (401)");
      }
      const params = isObject(message.params) ? message.params : {};
      calls.push({
        method: message.method ?? "",
        tool:
          message.method === "tools/call" && typeof params.name === "string" ? params.name : null,
        headers: { ...target.headers },
        sessionId: opts.sessionId ?? null,
      });
      if (message.id === undefined) return { kind: "accepted" };
      return { kind: "response", message: answer(server, message) };
    },
  };
};
