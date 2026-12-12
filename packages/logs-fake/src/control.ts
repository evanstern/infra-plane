import { createServer, type IncomingMessage, type Server } from "node:http";
import type { LogLevel } from "@infra-plane/core";
import type { FakeLogStore } from "./store.js";

export interface LogsControl {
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

const LEVELS: readonly string[] = ["error", "warn", "info", "debug"];

/**
 * Demo hooks, all under /logs/:store: POST /lines {labels, level?, text} adds a line stamped now,
 * POST /unreachable makes the store fail every call, DELETE restores it.
 */
export const startLogsControl = (
  stores: readonly FakeLogStore[],
  port: number,
): Promise<LogsControl> =>
  new Promise((resolve, reject) => {
    const server: Server = createServer((req, res) => {
      void (async () => {
        const url = new URL(req.url ?? "/", "http://localhost");
        const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
        if (parts[0] !== "logs") return void res.writeHead(404).end("not found\n");
        const store = stores.find((s) => s.name === parts[1]);
        if (!store) return void res.writeHead(404).end("unknown store\n");
        const method = req.method ?? "GET";
        if (parts[2] === "unreachable" && (method === "POST" || method === "DELETE")) {
          store.setUnreachable(method === "POST");
          return void res.writeHead(204).end();
        }
        if (parts[2] === "lines" && method === "POST") {
          const body = await readJson(req);
          const labels = body.labels;
          const ok =
            labels !== null &&
            typeof labels === "object" &&
            !Array.isArray(labels) &&
            Object.values(labels).every((v) => typeof v === "string") &&
            typeof body.text === "string" &&
            (body.level === undefined ||
              body.level === null ||
              LEVELS.includes(String(body.level)));
          if (!ok) return void res.writeHead(400).end("bad request\n");
          store.add({
            labels: labels as Record<string, string>,
            level: (body.level ?? null) as LogLevel | null,
            text: body.text as string,
          });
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
