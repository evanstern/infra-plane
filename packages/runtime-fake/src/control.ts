import { createServer, type Server } from "node:http";
import type { FakeRuntime } from "./fake.js";

export interface FakeControl {
  readonly port: number;
  close(): Promise<void>;
}

const readJson = (req: import("node:http").IncomingMessage): Promise<Record<string, unknown>> =>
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
 * Demo hooks, all under /runtime/:host:
 * POST /workloads/:id/stop | start | emit {text} | image {ref, digest?};
 * POST /unreachable makes the host fail every call, DELETE restores it;
 * DELETE /capabilities/:name drops a capability.
 */
export const startRuntimeControl = (
  runtimes: readonly FakeRuntime[],
  port: number,
): Promise<FakeControl> =>
  new Promise((resolve, reject) => {
    const server: Server = createServer((req, res) => {
      void (async () => {
        const url = new URL(req.url ?? "/", "http://localhost");
        const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
        const host = parts[0] === "runtime" ? runtimes.find((r) => r.name === parts[1]) : undefined;
        if (!host) return void res.writeHead(404).end("unknown host\n");
        const method = req.method ?? "GET";
        const [, , scope, a, b] = parts;
        try {
          if (scope === "unreachable" && (method === "POST" || method === "DELETE")) {
            host.setUnreachable(method === "POST");
            return void res.writeHead(204).end();
          }
          if (scope === "capabilities" && a && method === "DELETE") {
            host.dropCapability(a as Parameters<FakeRuntime["dropCapability"]>[0]);
            return void res.writeHead(204).end();
          }
          if (scope === "workloads" && a && b && method === "POST") {
            if (!(await host.getWorkload(a)))
              return void res.writeHead(404).end("unknown workload\n");
            if (b === "stop") host.stopWorkload(a);
            else if (b === "start") host.startWorkload(a);
            else if (b === "emit") host.emitLine(a, String((await readJson(req)).text ?? ""));
            else if (b === "image") {
              const body = await readJson(req);
              host.changeImage(
                a,
                String(body.ref ?? ""),
                typeof body.digest === "string" ? body.digest : null,
              );
            } else return void res.writeHead(404).end("not found\n");
            return void res.writeHead(204).end();
          }
          res.writeHead(404).end("not found\n");
        } catch {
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
