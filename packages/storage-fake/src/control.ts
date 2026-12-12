import { createServer, type IncomingMessage, type Server } from "node:http";
import { isPortError, type StorageAccessMode, type VolumeStatus } from "@infra-plane/core";
import type { FakeStorage } from "./storage.js";

export interface StorageControl {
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

const STATUSES: readonly string[] = ["normal", "degraded", "crashed", "unknown"];

/**
 * Demo hooks, all under /storage/:instance:
 * POST /volumes/:id/status {status}, POST /volumes/:id/use {usedBytes},
 * POST /shares/:name/use {usedBytes}, POST /shares/:name/quota {quotaBytes},
 * POST /shares/:name/hidden {hidden} (a permission change: the read account loses or gains the
 * share), POST /mode {mode: "admin" | "fileStation"},
 * POST /unreachable makes the instance fail every call, DELETE restores it.
 */
export const startStorageControl = (
  instances: readonly FakeStorage[],
  port: number,
): Promise<StorageControl> =>
  new Promise((resolve, reject) => {
    const server: Server = createServer((req, res) => {
      void (async () => {
        const url = new URL(req.url ?? "/", "http://localhost");
        const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
        if (parts[0] !== "storage") return void res.writeHead(404).end("not found\n");
        const inst = instances.find((i) => i.instance === parts[1]);
        if (!inst) return void res.writeHead(404).end("unknown instance\n");
        const method = req.method ?? "GET";
        const [, , scope, id, verb] = parts;
        try {
          if (scope === "unreachable" && (method === "POST" || method === "DELETE")) {
            inst.setUnreachable(method === "POST");
            return void res.writeHead(204).end();
          }
          if (scope === "mode" && method === "POST") {
            const body = await readJson(req);
            if (body.mode !== "admin" && body.mode !== "fileStation")
              return void res.writeHead(400).end("mode is admin or fileStation\n");
            inst.setAccessMode(body.mode as StorageAccessMode);
            return void res.writeHead(204).end();
          }
          if (scope && id && verb && method === "POST") {
            const body = await readJson(req);
            const used = typeof body.usedBytes === "number" ? body.usedBytes : null;
            if (scope === "volumes" && verb === "status" && STATUSES.includes(String(body.status)))
              inst.setVolumeStatus(id, body.status as VolumeStatus);
            else if (scope === "volumes" && verb === "use") inst.setVolumeUse(id, used);
            else if (scope === "shares" && verb === "use") inst.setShareUse(id, used);
            else if (scope === "shares" && verb === "quota")
              inst.setShareQuota(id, typeof body.quotaBytes === "number" ? body.quotaBytes : null);
            else if (scope === "shares" && verb === "hidden")
              inst.setShareHidden(id, body.hidden === true);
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
