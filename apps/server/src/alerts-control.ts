// Demo only (IP_ALERTS=fake, IP_ALERTS_CONTROL_PORT): an HTTP port that moves the demo's alert
// state "out of band", like the fake hypervisor's control (quickstart step 5).
//
//   POST /heartbeats/:name/lapse   the detector's last ping becomes old; the detector is down now
//   POST /heartbeats/:name/ping    a ping arrives now; the detector is up again
//   GET  /notifiers/:name          { sent, attempts } of a fake notifier
import { createServer, type Server } from "node:http";
import type { FakeNotifier } from "@infra-plane/notifier-fake";

export interface AlertsControl {
  readonly port: number;
  close(): Promise<void>;
}

export interface AlertsControlTargets {
  lapse(name: string): Promise<void>;
  ping(name: string): Promise<void>;
  readonly notifiers: readonly FakeNotifier[];
}

export const startAlertsControl = (
  targets: AlertsControlTargets,
  port: number,
): Promise<AlertsControl> =>
  new Promise((resolve, reject) => {
    const server: Server = createServer((req, res) => {
      void (async () => {
        const parts = new URL(req.url ?? "/", "http://localhost").pathname
          .split("/")
          .filter(Boolean)
          .map(decodeURIComponent);
        const method = req.method ?? "GET";
        try {
          if (parts[0] === "heartbeats" && parts[1] && method === "POST") {
            if (parts[2] === "lapse") await targets.lapse(parts[1]);
            else if (parts[2] === "ping") await targets.ping(parts[1]);
            else return void res.writeHead(404).end("not found\n");
            return void res.writeHead(204).end();
          }
          if (parts[0] === "notifiers" && parts[1] && method === "GET") {
            const n = targets.notifiers.find((x) => x.name === parts[1]);
            if (!n) return void res.writeHead(404).end("unknown notifier\n");
            res.writeHead(200, { "content-type": "application/json" });
            return void res.end(JSON.stringify({ sent: n.sent.length, attempts: n.attempts }));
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
