import { createServer, type IncomingMessage, type Server } from "node:http";
import type { DemoDiscovery } from "./demo.js";

export interface DiscoveryControl {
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
 * Demo hooks (spec 129, IP_DISCOVERY_CONTROL_PORT):
 * POST /devices/:mac/ports {ports} sets a fake device's open ports (an ignored device's fingerprint
 * changes, so it returns to the Inbox), mac URL-encoded;
 * POST /unreachable and DELETE /unreachable make the fake discovery source fail and recover;
 * POST /sot/unreachable and DELETE /sot/unreachable do the same for the fake source of truth.
 */
export const startDiscoveryControl = (
  demo: DemoDiscovery,
  port: number,
): Promise<DiscoveryControl> =>
  new Promise((resolve, reject) => {
    const server: Server = createServer((req, res) => {
      void (async () => {
        const url = new URL(req.url ?? "/", "http://localhost");
        const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
        const method = req.method ?? "GET";
        if (parts[0] === "devices" && parts[1] && parts[2] === "ports" && method === "POST") {
          const body = await readJson(req);
          const ports = body.ports;
          if (
            !Array.isArray(ports) ||
            !ports.every((p) => Number.isInteger(p) && p > 0 && p < 65536)
          ) {
            return void res.writeHead(400).end("ports must be a list of port numbers\n");
          }
          return void res
            .writeHead(demo.discovery.setPorts(parts[1], ports as number[]) ? 204 : 404)
            .end();
        }
        if (parts[0] === "unreachable" && (method === "POST" || method === "DELETE")) {
          demo.discovery.setUnreachable(method === "POST");
          return void res.writeHead(204).end();
        }
        if (
          parts[0] === "sot" &&
          parts[1] === "unreachable" &&
          (method === "POST" || method === "DELETE")
        ) {
          demo.sourceOfTruth.setUnreachable(method === "POST");
          return void res.writeHead(204).end();
        }
        res.writeHead(404).end("not found\n");
      })().catch(() => {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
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
