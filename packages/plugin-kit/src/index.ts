// Plugin kit (spec 126 D6): builds an MCP Streamable HTTP server for an adapter plugin from handler
// functions typed by the plugin protocol contract (packages/contracts, plugin-protocol.ts). An
// author writes the port logic only. Every handler's output is validated against the contract
// before it leaves: a plugin that would answer off-schema answers an `Invalid` error result instead,
// naming the tool and the field, never the payload. `plugin.describe` is built from the handlers.
//
// The server is stateless (one MCP server per request), speaks JSON replies, and checks an optional
// static bearer token before anything else.
import { timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import {
  type ChecksListOutput,
  type ExpiryReadOutput,
  type LogsCountInput,
  type LogsCountOutput,
  type LogsLinesOutput,
  type LogsNativeInput,
  type LogsQueryInput,
  type MetricsContainersOutput,
  type MetricsHostsOutput,
  PLUGIN_PROTOCOL_VERSION,
  PLUGIN_TOOLS,
  type PluginDescribe,
  type PluginErrorCode,
  type PluginPortEntry,
  type PluginToolName,
  pluginErrorSchema,
} from "@infra-plane/contracts";
import {
  type CallToolResult,
  McpServer,
  WebStandardStreamableHTTPServerTransport,
} from "@modelcontextprotocol/server";
import type { z } from "zod";

export type {
  ChecksListOutput,
  ExpiryReadOutput,
  LogsCountInput,
  LogsCountOutput,
  LogsLinesOutput,
  LogsNativeInput,
  LogsQueryInput,
  MetricsContainersOutput,
  MetricsHostsOutput,
  PluginErrorCode,
};

/** Throw from a handler to answer with a port error: `{ code, message }`. */
export class PluginFailure extends Error {
  readonly code: PluginErrorCode;
  constructor(code: PluginErrorCode, message: string) {
    super(message);
    this.name = `PluginFailure(${code})`;
    this.code = code;
  }
}

type Capabilities<P extends PluginPortEntry["port"]> = Extract<
  PluginPortEntry,
  { port: P }
>["capabilities"];

export interface ChecksHandlers {
  readonly capabilities: Capabilities<"checks">;
  list(): Promise<ChecksListOutput>;
}
export interface LogsHandlers {
  readonly capabilities: Capabilities<"logs">;
  query(input: LogsQueryInput): Promise<LogsLinesOutput>;
  count(input: LogsCountInput): Promise<LogsCountOutput>;
  /** Required when `capabilities.nativeQuery`. */
  native?(input: LogsNativeInput): Promise<LogsLinesOutput>;
}
export interface MetricsHandlers {
  readonly capabilities: Capabilities<"metrics">;
  hosts(): Promise<MetricsHostsOutput>;
  /** Required when `capabilities.containers`. */
  containers?(): Promise<MetricsContainersOutput>;
}
export interface ExpiryHandlers {
  readonly capabilities: Capabilities<"expiry">;
  read(): Promise<ExpiryReadOutput>;
}

export interface PluginServerOptions {
  readonly name: string;
  readonly version: string;
  /** When set, a request without `Authorization: Bearer <token>` is answered 401. */
  readonly token?: string | undefined;
  readonly checks?: ChecksHandlers;
  readonly logs?: LogsHandlers;
  readonly metrics?: MetricsHandlers;
  readonly expiry?: ExpiryHandlers;
}

export interface RunningPlugin {
  /** `http://127.0.0.1:<port>/mcp`. */
  readonly url: string;
  readonly port: number;
  close(): Promise<void>;
}

export interface PluginServer {
  /** The Web-standard request handler, for embedding in another HTTP server. */
  handle(request: Request): Promise<Response>;
  /** Listens on `port` (0 picks a free one) at `host` (default loopback), path `/mcp`. */
  listen(port: number, host?: string): Promise<RunningPlugin>;
  describe(): PluginDescribe;
}

export const PLUGIN_PATH = "/mcp";

/** The first issue of a failed parse as `path`, never its value. */
const fieldOf = (error: z.ZodError): string => {
  const issue = error.issues[0];
  const path = issue?.path.map(String).join(".");
  return path ? path : "(root)";
};

const failure = (code: PluginErrorCode, message: string): CallToolResult => ({
  isError: true,
  content: [{ type: "text", text: `${code}: ${message}` }],
  structuredContent: pluginErrorSchema.parse({ code, message: message.slice(0, 1024) }),
});

const success = (value: unknown): CallToolResult => ({
  content: [{ type: "text", text: "ok" }],
  structuredContent: value as Record<string, unknown>,
});

const bearerMatches = (header: string | null, token: string): boolean => {
  const want = Buffer.from(`Bearer ${token}`);
  const got = Buffer.from(header ?? "");
  return got.length === want.length && timingSafeEqual(got, want);
};

export const createPluginServer = (options: PluginServerOptions): PluginServer => {
  const ports: PluginPortEntry[] = [];
  if (options.checks) ports.push({ port: "checks", capabilities: options.checks.capabilities });
  if (options.logs) ports.push({ port: "logs", capabilities: options.logs.capabilities });
  if (options.metrics) ports.push({ port: "metrics", capabilities: options.metrics.capabilities });
  if (options.expiry) ports.push({ port: "expiry", capabilities: options.expiry.capabilities });
  if (options.logs?.capabilities.nativeQuery && !options.logs.native)
    throw new Error("logs capabilities declare nativeQuery but there is no native handler");
  if (options.metrics?.capabilities.containers && !options.metrics.containers)
    throw new Error("metrics capabilities declare containers but there is no containers handler");

  const described: PluginDescribe = pluginDescribeValue(options, ports);

  type Handler = (input: never) => Promise<unknown>;
  const handlers: Partial<Record<PluginToolName, Handler>> = {
    "plugin.describe": async () => described,
  };
  if (options.checks) handlers["checks.list"] = () => options.checks?.list() as Promise<unknown>;
  if (options.logs) {
    const logs = options.logs;
    handlers["logs.query"] = (i) => logs.query(i);
    handlers["logs.count"] = (i) => logs.count(i);
    if (logs.capabilities.nativeQuery && logs.native) {
      const native = logs.native.bind(logs);
      handlers["logs.native"] = (i) => native(i);
    }
  }
  if (options.metrics) {
    const metrics = options.metrics;
    handlers["metrics.hosts"] = () => metrics.hosts();
    if (metrics.capabilities.containers && metrics.containers)
      handlers["metrics.containers"] = () => metrics.containers?.() as Promise<unknown>;
  }
  if (options.expiry) handlers["expiry.read"] = () => options.expiry?.read() as Promise<unknown>;

  const run = async (tool: PluginToolName, handler: Handler, input: unknown) => {
    let out: unknown;
    try {
      out = await handler(input as never);
    } catch (err) {
      if (err instanceof PluginFailure) return failure(err.code, err.message);
      return failure("Unreachable", `${tool} failed inside the plugin`);
    }
    const checked = PLUGIN_TOOLS[tool].output.safeParse(out);
    if (!checked.success)
      return failure(
        "Invalid",
        `${tool} produced a reply off the contract at ${fieldOf(checked.error)}`,
      );
    return success(checked.data);
  };

  const buildServer = (): McpServer => {
    const mcp = new McpServer({ name: options.name, version: options.version });
    for (const [tool, handler] of Object.entries(handlers) as [PluginToolName, Handler][]) {
      const spec = PLUGIN_TOOLS[tool];
      mcp.registerTool(
        tool,
        {
          description: spec.description,
          inputSchema: spec.input as never,
          outputSchema: spec.output as never,
          annotations: { readOnlyHint: true },
        },
        (async (input: unknown) => run(tool, handler, input)) as never,
      );
    }
    return mcp;
  };

  const handle = async (request: Request): Promise<Response> => {
    if (options.token && !bearerMatches(request.headers.get("authorization"), options.token)) {
      return new Response(JSON.stringify({ error: "unauthorized" }), {
        status: 401,
        headers: { "content-type": "application/json", "www-authenticate": "Bearer" },
      });
    }
    const mcp = buildServer();
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await mcp.connect(transport);
    try {
      return await transport.handleRequest(request);
    } finally {
      // The reply is already built (JSON mode); release the per-request server.
      void mcp.close().catch(() => undefined);
    }
  };

  const toRequest = async (req: IncomingMessage): Promise<Request> => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (Array.isArray(v)) for (const x of v) headers.append(k, x);
      else if (v !== undefined) headers.set(k, v);
    }
    const method = req.method ?? "GET";
    const url = `http://${req.headers.host ?? "localhost"}${req.url ?? "/"}`;
    const body = method === "GET" || method === "HEAD" ? undefined : Buffer.concat(chunks);
    return new Request(url, { method, headers, ...(body ? { body } : {}) });
  };

  const send = async (res: ServerResponse, response: Response): Promise<void> => {
    const headers: Record<string, string> = {};
    response.headers.forEach((v, k) => {
      headers[k] = v;
    });
    res.writeHead(response.status, headers);
    res.end(Buffer.from(await response.arrayBuffer()));
  };

  const listen: PluginServer["listen"] = (port, host = "127.0.0.1") =>
    new Promise((resolve, reject) => {
      const server: Server = createServer((req, res) => {
        void (async () => {
          try {
            if (new URL(req.url ?? "/", "http://x").pathname !== PLUGIN_PATH) {
              res.writeHead(404).end();
              return;
            }
            await send(res, await handle(await toRequest(req)));
          } catch {
            if (!res.headersSent) res.writeHead(500);
            res.end();
          }
        })();
      });
      server.once("error", reject);
      server.listen(port, host, () => {
        const addr = server.address();
        const bound = typeof addr === "object" && addr ? addr.port : port;
        resolve({
          url: `http://${host}:${bound}${PLUGIN_PATH}`,
          port: bound,
          close: () =>
            new Promise<void>((done) => {
              server.closeAllConnections();
              server.close(() => done());
            }),
        });
      });
    });

  return { handle, listen, describe: () => described };
};

const pluginDescribeValue = (
  options: PluginServerOptions,
  ports: PluginPortEntry[],
): PluginDescribe => ({
  protocol: PLUGIN_PROTOCOL_VERSION,
  name: options.name,
  version: options.version,
  ports,
});
