import { createServer, type IncomingMessage, type Server } from "node:http";
import { isPortError, type MountState } from "@infra-plane/core";
import type { FakeMountProbe, RemountOutcome } from "./probe.js";

export interface MountControl {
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

const STATES: readonly string[] = ["ok", "stale", "missing", "read-only", "unreachable"];
const OUTCOMES: readonly string[] = ["heals", "fails", "no-effect"];

/**
 * Demo hooks, all under /mounts/:probe:
 * POST /hosts/:host/mounts/:mountPoint/state {state} (the mount point is URL-encoded),
 * POST /hosts/:host/unreachable makes the host fail every probe, DELETE restores it,
 * POST /remount {outcome: heals | fails | no-effect}.
 */
export const startMountControl = (
  probes: readonly FakeMountProbe[],
  port: number,
): Promise<MountControl> =>
  new Promise((resolve, reject) => {
    const server: Server = createServer((req, res) => {
      void (async () => {
        const url = new URL(req.url ?? "/", "http://localhost");
        const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
        if (parts[0] !== "mounts") return void res.writeHead(404).end("not found\n");
        const probe = probes.find((p) => p.name === parts[1]);
        if (!probe) return void res.writeHead(404).end("unknown probe\n");
        const method = req.method ?? "GET";
        try {
          if (parts[2] === "remount" && parts.length === 3 && method === "POST") {
            const outcome = String((await readJson(req)).outcome);
            if (!OUTCOMES.includes(outcome)) return void res.writeHead(404).end("not found\n");
            probe.setRemountOutcome(outcome as RemountOutcome);
            return void res.writeHead(204).end();
          }
          if (parts[2] === "hosts" && parts[3]) {
            const host = parts[3];
            if (parts[4] === "unreachable" && (method === "POST" || method === "DELETE")) {
              probe.setHostUnreachable(host, method === "POST");
              return void res.writeHead(204).end();
            }
            if (parts[4] === "mounts" && parts[5] && parts[6] === "state" && method === "POST") {
              const state = String((await readJson(req)).state);
              if (!STATES.includes(state)) return void res.writeHead(404).end("not found\n");
              probe.setState(host, parts[5], state as MountState);
              return void res.writeHead(204).end();
            }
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
