// A scripted plugin over loopback HTTP for failure cases: it answers whatever a test says, with no
// contract validation of its own (the kit would refuse to send an off-schema reply).
import { createServer, type Server } from "node:http";
import {
  type CallToolResult,
  McpServer,
  WebStandardStreamableHTTPServerTransport,
} from "@modelcontextprotocol/server";
import { z } from "zod";

export type ToolReply = CallToolResult | (() => Promise<CallToolResult>);

export interface Scripted {
  readonly url: string;
  /** Tool name to reply; a tool absent here is not registered. */
  readonly tools: Record<string, ToolReply>;
  /** When set, every request is answered with this status before MCP sees it. */
  status: number | null;
  /** Requests seen, with the authorization header. */
  readonly seen: { authorization: string | undefined }[];
  close(): Promise<void>;
}

export const ok = (value: unknown): CallToolResult => ({
  content: [{ type: "text", text: "ok" }],
  structuredContent: value as Record<string, unknown>,
});

export const describeReply = (over: Record<string, unknown> = {}): CallToolResult =>
  ok({
    protocol: 1,
    name: "scripted",
    version: "1.0.0",
    ports: [
      { port: "checks", capabilities: { conditions: true, interval: true, history: true } },
      { port: "metrics", capabilities: { containers: false } },
    ],
    ...over,
  });

export const startScripted = (tools: Record<string, ToolReply>): Promise<Scripted> =>
  new Promise((resolve) => {
    const state = { status: null as number | null };
    const seen: Scripted["seen"] = [];
    const build = (): McpServer => {
      const mcp = new McpServer({ name: "scripted", version: "0.0.0" });
      for (const [name, reply] of Object.entries(script.tools)) {
        mcp.registerTool(name, { inputSchema: z.looseObject({}) as never }, (async () =>
          typeof reply === "function" ? reply() : reply) as never);
      }
      return mcp;
    };
    const server: Server = createServer((req, res) => {
      void (async () => {
        seen.push({ authorization: req.headers.authorization });
        if (state.status !== null) return void res.writeHead(state.status).end();
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c as Buffer);
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers))
          if (typeof v === "string") headers.set(k, v);
        const method = req.method ?? "GET";
        const body = method === "GET" ? undefined : Buffer.concat(chunks);
        const request = new Request(`http://localhost${req.url}`, {
          method,
          headers,
          ...(body ? { body } : {}),
        });
        const mcp = build();
        const transport = new WebStandardStreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
          enableJsonResponse: true,
        });
        await mcp.connect(transport);
        const response = await transport.handleRequest(request);
        const out: Record<string, string> = {};
        response.headers.forEach((v, k) => {
          out[k] = v;
        });
        res.writeHead(response.status, out);
        res.end(Buffer.from(await response.arrayBuffer()));
      })();
    });
    const script: Scripted = {
      url: "",
      tools,
      get status() {
        return state.status;
      },
      set status(v) {
        state.status = v;
      },
      seen,
      close: () =>
        new Promise<void>((done) => {
          server.closeAllConnections();
          server.close(() => done());
        }),
    };
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      resolve(Object.assign(script, { url: `http://127.0.0.1:${port}/mcp` }));
    });
  });
