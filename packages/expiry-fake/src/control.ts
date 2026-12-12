import { createServer, type IncomingMessage, type Server } from "node:http";
import { isPortError } from "@infra-plane/core";
import type { FakeExpiry } from "./fake.js";

export interface ExpiryControl {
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

const DAY = 86_400_000;

/**
 * Demo hooks, all under /expiry/:source (so e2e can move time):
 * POST /advance {days} moves every expiry date and every last-seen time back by that many days
 * (fractions allowed), which is the same as time passing for the source;
 * POST /items/:id {notAfter} sets one item's date (a renewal), id URL-encoded;
 * POST /tunnels/:id {online, lastSeen} sets one tunnel (lastSeen an ISO time or null);
 * POST /unreachable makes the source fail every read, DELETE restores it.
 */
export const startExpiryControl = (
  sources: readonly FakeExpiry[],
  port: number,
  now: () => Date = () => new Date(),
): Promise<ExpiryControl> =>
  new Promise((resolve, reject) => {
    const server: Server = createServer((req, res) => {
      void (async () => {
        const url = new URL(req.url ?? "/", "http://localhost");
        const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
        if (parts[0] !== "expiry") return void res.writeHead(404).end("not found\n");
        const src = sources.find((s) => s.name === parts[1]);
        if (!src) return void res.writeHead(404).end("unknown source\n");
        const method = req.method ?? "GET";
        const [, , scope, id] = parts;
        try {
          if (scope === "unreachable" && (method === "POST" || method === "DELETE")) {
            src.setUnreachable(method === "POST");
            return void res.writeHead(204).end();
          }
          if (scope === "advance" && method === "POST") {
            const body = await readJson(req);
            if (typeof body.days !== "number" || !Number.isFinite(body.days))
              return void res.writeHead(400).end("days must be a number\n");
            src.shift(-body.days * DAY);
            return void res.writeHead(204).end();
          }
          if (scope === "items" && id && method === "POST") {
            const body = await readJson(req);
            const at = typeof body.notAfter === "string" ? new Date(body.notAfter) : null;
            if (!at || Number.isNaN(at.getTime()))
              return void res.writeHead(400).end("notAfter must be an ISO time\n");
            src.setNotAfter(id, at);
            return void res.writeHead(204).end();
          }
          if (scope === "tunnels" && id && method === "POST") {
            const body = await readJson(req);
            const patch: { online?: boolean; lastSeen?: Date | null } = {};
            if (typeof body.online === "boolean") patch.online = body.online;
            if (body.lastSeen === null) patch.lastSeen = null;
            else if (body.lastSeen === "now") patch.lastSeen = now();
            else if (typeof body.lastSeen === "string") {
              const seen = new Date(body.lastSeen);
              if (Number.isNaN(seen.getTime()))
                return void res.writeHead(400).end("lastSeen must be an ISO time, now or null\n");
              patch.lastSeen = seen;
            }
            src.setTunnel(id, patch);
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
