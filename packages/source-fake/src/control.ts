import { createServer, type Server } from "node:http";
import type { FakeSource } from "./fake.js";

export interface FakeSourceControl {
  readonly port: number;
  close(): Promise<void>;
}

/**
 * Demo hook, like the hypervisor fake's control port:
 * POST /items/:id/bump changes an item's version; POST /slow and /down degrade the source;
 * POST /up restores it.
 */
export const startFakeSourceControl = (
  fake: FakeSource,
  port: number,
): Promise<FakeSourceControl> =>
  new Promise((resolve, reject) => {
    const server: Server = createServer((req, res) => {
      const url = req.url ?? "";
      const bump = /^\/items\/([^/]+)\/bump$/.exec(url);
      const simple = /^\/(slow|down|up)$/.exec(url);
      if (!bump && !simple) {
        res.writeHead(404).end("not found\n");
        return;
      }
      if (req.method !== "POST") {
        res.writeHead(405, { allow: "POST" }).end("method not allowed\n");
        return;
      }
      try {
        if (bump) {
          fake.bumpVersion(decodeURIComponent(bump[1] ?? ""));
        } else if (simple?.[1] === "slow") {
          fake.setSlow(true);
        } else if (simple?.[1] === "down") {
          fake.setDown(true);
        } else {
          fake.setSlow(false);
          fake.setDown(false);
        }
        res.writeHead(204).end();
      } catch {
        res.writeHead(404).end("unknown item\n");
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
