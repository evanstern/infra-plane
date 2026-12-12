import { createServer, type IncomingMessage, type Server } from "node:http";
import type { FakeMcpUpstream } from "./fake.js";

export interface McpUpstreamControl {
  readonly port: number;
  close(): Promise<void>;
}

const readJson = (req: IncomingMessage): Promise<Record<string, unknown>> =>
  new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      try {
        const v: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
        resolve(v && typeof v === "object" ? (v as Record<string, unknown>) : {});
      } catch {
        resolve({});
      }
    });
  });

/**
 * Demo hooks (D11), all under /upstream: POST /down makes the upstream unreachable and DELETE
 * /down restores it; POST /slow {ms} delays every answer and DELETE /slow restores it;
 * GET /calls lists what reached the upstream, `{ calls: [{ method, tool }] }`; DELETE /calls
 * clears that list.
 */
export const startMcpUpstreamControl = (
  fake: FakeMcpUpstream,
  port: number,
): Promise<McpUpstreamControl> =>
  new Promise((resolve, reject) => {
    const server: Server = createServer((req, res) => {
      void (async () => {
        const parts = new URL(req.url ?? "/", "http://localhost").pathname
          .split("/")
          .filter(Boolean);
        if (parts[0] !== "upstream") return void res.writeHead(404).end("not found\n");
        const method = req.method ?? "GET";
        const off = method === "DELETE";
        if (parts[1] === "down" && (method === "POST" || off)) {
          fake.setDown(!off);
          return void res.writeHead(204).end();
        }
        if (parts[1] === "slow" && (method === "POST" || off)) {
          const body = off ? {} : await readJson(req);
          const ms = off ? 0 : Number(body.ms);
          if (!Number.isInteger(ms) || ms < 0 || ms > 600_000) {
            return void res.writeHead(400).end("bad request\n");
          }
          fake.setDelayMs(ms);
          return void res.writeHead(204).end();
        }
        if (parts[1] === "calls" && method === "GET") {
          const body = JSON.stringify({
            calls: fake.calls.map((c) => ({ method: c.method, tool: c.tool })),
          });
          return void res.writeHead(200, { "content-type": "application/json" }).end(body);
        }
        if (parts[1] === "calls" && off) {
          fake.clearCalls();
          return void res.writeHead(204).end();
        }
        res.writeHead(404).end("not found\n");
      })();
    });
    server.once("error", reject);
    server.listen(port, () => {
      const addr = server.address();
      resolve({
        port: typeof addr === "object" && addr ? addr.port : port,
        close: () => new Promise<void>((r) => server.close(() => r())),
      });
    });
  });
