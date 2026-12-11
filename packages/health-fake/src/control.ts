import { createServer, type IncomingMessage, type Server } from "node:http";
import { type HostStatus, isPortError } from "@infra-plane/core";
import type { FakeCheckSource } from "./check.js";
import type { FakeMetricsSource } from "./metrics.js";

export interface HealthControl {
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

const STATUSES: readonly string[] = ["up", "down", "paused", "unknown"];

/**
 * Demo hooks, all under /health/:source (a check source or a metrics source by name):
 * POST /checks/:id/results {pattern}, POST|DELETE /checks/:id/silence {minutes?},
 * POST /hosts/:id/disk|cpu|mem {pct}, POST /hosts/:id/status {status},
 * POST /unreachable makes the source fail every call, DELETE restores it.
 */
export const startHealthControl = (
  sources: {
    readonly checks: readonly FakeCheckSource[];
    readonly metrics: readonly FakeMetricsSource[];
  },
  port: number,
): Promise<HealthControl> =>
  new Promise((resolve, reject) => {
    const server: Server = createServer((req, res) => {
      void (async () => {
        const url = new URL(req.url ?? "/", "http://localhost");
        const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
        if (parts[0] !== "health") return void res.writeHead(404).end("not found\n");
        const checks = sources.checks.find((s) => s.name === parts[1]);
        const metrics = sources.metrics.find((s) => s.name === parts[1]);
        const any = checks ?? metrics;
        if (!any) return void res.writeHead(404).end("unknown source\n");
        const method = req.method ?? "GET";
        const [, , scope, id, verb] = parts;
        try {
          if (scope === "unreachable" && (method === "POST" || method === "DELETE")) {
            any.setUnreachable(method === "POST");
            return void res.writeHead(204).end();
          }
          if (checks && scope === "checks" && id && verb) {
            if (verb === "results" && method === "POST") {
              checks.setPattern(id, String((await readJson(req)).pattern ?? ""));
            } else if (verb === "silence" && method === "POST") {
              const m = Number((await readJson(req)).minutes);
              checks.silence(id, Number.isFinite(m) && m > 0 ? { minutes: m } : {});
            } else if (verb === "silence" && method === "DELETE") {
              checks.unsilence(id);
            } else return void res.writeHead(404).end("not found\n");
            return void res.writeHead(204).end();
          }
          if (metrics && scope === "hosts" && id && verb && method === "POST") {
            const body = await readJson(req);
            const pct = typeof body.pct === "number" ? body.pct : null;
            if (verb === "disk") metrics.setDisk(id, pct);
            else if (verb === "cpu") metrics.setCpu(id, pct);
            else if (verb === "mem") metrics.setMem(id, pct);
            else if (verb === "status" && STATUSES.includes(String(body.status)))
              metrics.setStatus(id, body.status as HostStatus);
            else return void res.writeHead(404).end("not found\n");
            return void res.writeHead(204).end();
          }
          res.writeHead(404).end("not found\n");
        } catch (err) {
          if (isPortError(err, "Invalid")) return void res.writeHead(404).end("unknown id\n");
          res.writeHead(400).end("bad request\n");
        }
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
