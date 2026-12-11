import { createServer, type Server } from "node:http";
import type { FakeHypervisor } from "./fake.js";

export interface FakeControl {
  readonly port: number;
  close(): Promise<void>;
}

/**
 * Demo hooks: POST /vms/:name/stop and /vms/:name/start change VM state out of band.
 * POST /backups/unreachable makes the backup listing fail; DELETE restores it.
 */
export const startFakeControl = (fake: FakeHypervisor, port: number): Promise<FakeControl> =>
  new Promise((resolve, reject) => {
    const server: Server = createServer((req, res) => {
      if (req.url === "/backups/unreachable") {
        if (req.method !== "POST" && req.method !== "DELETE") {
          res.writeHead(405, { allow: "POST, DELETE" }).end("method not allowed\n");
          return;
        }
        fake.setBackupsUnreachable(req.method === "POST");
        res.writeHead(204).end();
        return;
      }
      const match = /^\/vms\/([^/]+)\/(stop|start)$/.exec(req.url ?? "");
      if (!match) {
        res.writeHead(404).end("not found\n");
        return;
      }
      if (req.method !== "POST") {
        res.writeHead(405, { allow: "POST" }).end("method not allowed\n");
        return;
      }
      try {
        fake.setStatus(
          decodeURIComponent(match[1] ?? ""),
          match[2] === "start" ? "running" : "stopped",
        );
        res.writeHead(204).end();
      } catch {
        res.writeHead(404).end("unknown vm\n");
      }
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
