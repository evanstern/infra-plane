// Demo only (IP_ALERTS=fake, IP_HISTORY_CONTROL_PORT, spec 130): an HTTP port that makes the fake
// metrics history drop one subject "out of band", like the alerts control (quickstart step 5).
//
//   POST /history/:subject/drop      the subject's last hours read as a few percent of usual
//   POST /history/:subject/restore   the subject reads as usual again
//   GET  /history                    { dropped: [subject, ...] }
import { createServer, type Server } from "node:http";

export interface HistoryControl {
  readonly port: number;
  close(): Promise<void>;
}

export interface HistoryControlTargets {
  setDropped(subject: string, dropped: boolean): Promise<void>;
  dropped(): readonly string[];
}

export const startHistoryControl = (
  targets: HistoryControlTargets,
  port: number,
): Promise<HistoryControl> =>
  new Promise((resolve, reject) => {
    const server: Server = createServer((req, res) => {
      void (async () => {
        const parts = new URL(req.url ?? "/", "http://localhost").pathname
          .split("/")
          .filter(Boolean)
          .map(decodeURIComponent);
        const method = req.method ?? "GET";
        try {
          if (parts[0] === "history" && parts.length === 1 && method === "GET") {
            res.writeHead(200, { "content-type": "application/json" });
            return void res.end(JSON.stringify({ dropped: targets.dropped() }));
          }
          if (parts[0] === "history" && parts[1] && method === "POST") {
            if (parts[2] !== "drop" && parts[2] !== "restore") {
              return void res.writeHead(404).end("not found\n");
            }
            await targets.setDropped(parts[1], parts[2] === "drop");
            return void res.writeHead(204).end();
          }
          res.writeHead(404).end("not found\n");
        } catch {
          res.writeHead(500).end("control error\n");
        }
      })();
    });
    server.once("error", reject);
    server.listen(port, "0.0.0.0", () => {
      const addr = server.address();
      resolve({
        port: typeof addr === "object" && addr ? addr.port : port,
        close: () => new Promise<void>((r) => server.close(() => r())),
      });
    });
  });
