// A fixture MCP server over node:http for the adapter tests. It has the demo shape the contract
// suite expects (tools echo, stats, restart_thing; resource demo://notes) and one path per
// behaviour: /json, /sse, /sse-noise (progress events first), /guarded, /slow, /empty (HTTP 500
// with no body), /rpc-error (HTTP 500 with a JSON-RPC error body), /session.
import { createServer, type IncomingMessage, type Server } from "node:http";

export const SECRET = "fixture-only-secret-value";

type Rpc = {
  jsonrpc: "2.0";
  id?: string | number | null;
  method?: string;
  params?: { arguments?: { text?: unknown } };
};

const read = (req: IncomingMessage): Promise<string> =>
  new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });

const answer = (m: Rpc): unknown => {
  const id = m.id ?? null;
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id, result });
  switch (m.method) {
    case "initialize":
      return ok({
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "fixture-upstream", version: "0.0.0" },
      });
    case "ping":
      return ok({});
    case "tools/list":
      return ok({
        tools: [
          { name: "echo", annotations: { readOnlyHint: true }, inputSchema: { type: "object" } },
          { name: "stats", annotations: { readOnlyHint: true }, inputSchema: { type: "object" } },
          {
            name: "restart_thing",
            annotations: { readOnlyHint: false },
            inputSchema: { type: "object" },
          },
        ],
      });
    case "tools/call":
      return ok({ content: [{ type: "text", text: String(m.params?.arguments?.text ?? "") }] });
    case "resources/read":
      return ok({ contents: [{ uri: "demo://notes", mimeType: "text/plain", text: "notes" }] });
    default:
      return { jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } };
  }
};

export interface McpFixture {
  readonly url: string;
  /** Headers of the last request, lower-cased. */
  lastHeaders(): Record<string, string | string[] | undefined>;
  close(): Promise<void>;
}

export const startMcpFixture = (): Promise<McpFixture> =>
  new Promise((resolve) => {
    let last: Record<string, string | string[] | undefined> = {};
    const server: Server = createServer((req, res) => {
      void (async () => {
        last = { ...req.headers };
        const path = new URL(req.url ?? "/", "http://x").pathname;
        const raw = await read(req);
        const m = JSON.parse(raw || "{}") as Rpc;
        const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
          void res
            .writeHead(status, { "content-type": "application/json", ...headers })
            .end(JSON.stringify(body));
        if (m.id === undefined) return void res.writeHead(202).end();
        switch (path) {
          case "/json":
            return json(200, answer(m));
          case "/session":
            return json(200, answer(m), { "mcp-session-id": "sess-1" });
          case "/sse":
            return void res
              .writeHead(200, { "content-type": "text/event-stream" })
              .end(`event: message\ndata: ${JSON.stringify(answer(m))}\n\n`);
          case "/sse-noise":
            return void res.writeHead(200, { "content-type": "text/event-stream" }).end(
              `event: message\ndata: ${JSON.stringify({
                jsonrpc: "2.0",
                method: "notifications/progress",
                params: { progress: 1 },
              })}\n\n` +
                `: comment\n\n` +
                `event: message\ndata: ${JSON.stringify(answer(m))}\n\n`,
            );
          case "/guarded":
            if (req.headers.authorization !== `Bearer ${SECRET}`) {
              return void res.writeHead(401).end("unauthorized");
            }
            return json(200, answer(m));
          case "/slow":
            await new Promise((r) => setTimeout(r, 600));
            return json(200, answer(m));
          case "/empty":
            return void res.writeHead(500).end();
          case "/rpc-error":
            return json(500, {
              jsonrpc: "2.0",
              id: m.id,
              error: { code: -32603, message: "internal" },
            });
          case "/garbage":
            return void res.writeHead(200, { "content-type": "text/plain" }).end("not json");
          case "/redirect":
            return void res
              .writeHead(302, { location: "http://elsewhere.example.internal/" })
              .end();
          default:
            return void res.writeHead(404).end();
        }
      })();
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      resolve({
        url: `http://127.0.0.1:${port}`,
        lastHeaders: () => last,
        close: () =>
          new Promise<void>((r) => {
            server.closeAllConnections();
            server.close(() => r());
          }),
      });
    });
  });
