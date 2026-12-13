// A fixture Beszel (PocketBase) API, written from research R4 and recalled record shapes; see
// specs/045-unified-health/deviations.md for every assumption. No real monitor data: names, ids and
// credentials are invented. Listens on 127.0.0.1 on an ephemeral port.
import { createServer, type Server } from "node:http";

export const FIXTURE_IDENTITY = "monitor@example.internal";
export const FIXTURE_PASSWORD = "fixture-beszel-password-do-not-leak";

export interface FxSystem {
  id: string;
  name: string;
  status: string;
  info: Record<string, number | string> | null;
  /** PocketBase date format: "YYYY-MM-DD HH:MM:SS.mmmZ". */
  updated: string;
}

export interface FxContainerStats {
  system: string;
  stats: { n: string; c: number; m: number }[];
  updated: string;
}

/** A stats record of any resolution (spec 130): `type` is Beszel's `1m`, `10m`, `20m`, `120m` or `480m`. */
export interface FxStatsRecord {
  collection: "system_stats" | "container_stats";
  system: string;
  type: string;
  /** PocketBase date format. The record is the mean of the period that ends here. */
  created: string;
  stats: unknown;
}

export const seedSystems = (): FxSystem[] => [
  {
    id: "sys000000000001",
    name: "docker-example-01",
    status: "up",
    info: { cpu: 14.2, mp: 41.5, dp: 55.3, h: "docker-example-01", k: "6.1.0" },
    updated: "2026-12-11 10:00:00.123Z",
  },
  {
    id: "sys000000000002",
    name: "docker-example-02",
    status: "down",
    info: { cpu: 0, mp: 0, dp: 83.4 },
    updated: "2026-12-11 09:40:00.000Z",
  },
  {
    id: "sys000000000003",
    name: "demo-web",
    status: "paused",
    info: null,
    updated: "2026-12-11 08:00:00.000Z",
  },
  {
    id: "sys000000000004",
    name: "demo-db",
    status: "pending",
    info: null,
    updated: "2026-12-11 08:00:00.000Z",
  },
];

export const seedContainerStats = (): FxContainerStats[] => [
  {
    system: "sys000000000001",
    updated: "2026-12-11 10:00:00.000Z",
    stats: [
      { n: "shop-web-1", c: 3.2, m: 180 },
      { n: "shop-cache-1", c: 0.4, m: 40.5 },
    ],
  },
];

export interface BeszelFixture {
  readonly url: string;
  readonly requests: { method: string; path: string; query: string; auth: string | undefined }[];
  /** Tokens issued so far become invalid: the next data request answers 401. */
  expireTokens(): void;
  /** Every request answers this status; null restores. */
  failAll(status: number | null): void;
  /** The container_stats collection answers 404 (an older or minimal install). */
  removeContainers(): void;
  /** Requests hang without an answer while on. */
  stall(on: boolean): void;
  close(): Promise<void>;
}

export const startBeszelFixture = (
  opts: {
    systems?: FxSystem[];
    containerStats?: FxContainerStats[];
    history?: FxStatsRecord[];
  } = {},
): Promise<BeszelFixture> =>
  new Promise((resolve, reject) => {
    const systems = opts.systems ?? seedSystems();
    const containerStats = opts.containerStats ?? seedContainerStats();
    const requests: BeszelFixture["requests"] = [];
    let serial = 0;
    let valid = new Set<string>();
    let failing: number | null = null;
    let noContainers = false;
    let stalled = false;
    const server: Server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      requests.push({
        method: req.method ?? "GET",
        path: url.pathname,
        query: url.search,
        auth: req.headers.authorization,
      });
      const send = (status: number, body: unknown) =>
        res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
      if (stalled) return;
      if (failing !== null) return send(failing, { message: "fixture failure" });

      if (req.method === "POST" && url.pathname === "/api/collections/users/auth-with-password") {
        const chunks: Buffer[] = [];
        req.on("data", (c: Buffer) => chunks.push(c));
        req.on("end", () => {
          let body: { identity?: string; password?: string } = {};
          try {
            body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as typeof body;
          } catch {
            return send(400, { message: "bad json" });
          }
          if (body.identity !== FIXTURE_IDENTITY || body.password !== FIXTURE_PASSWORD)
            return send(400, { code: 400, message: "Failed to authenticate.", data: {} });
          const token = `fixture-token-${++serial}`;
          valid.add(token);
          send(200, { token, record: { id: "usr000000000001", email: FIXTURE_IDENTITY } });
        });
        return;
      }

      if (!req.headers.authorization || !valid.has(req.headers.authorization))
        return send(401, {
          code: 401,
          message: "The request requires valid record authorization token.",
        });
      if (req.method !== "GET") return send(404, { message: "not found" });

      const page = Math.max(1, Number(url.searchParams.get("page") ?? "1"));
      const perPage = Math.max(1, Number(url.searchParams.get("perPage") ?? "30"));
      const list = <T>(all: T[]) =>
        send(200, {
          page,
          perPage,
          totalItems: all.length,
          totalPages: Math.max(1, Math.ceil(all.length / perPage)),
          items: all.slice((page - 1) * perPage, page * perPage),
        });

      if (url.pathname === "/api/collections/systems/records")
        return list(systems.map((s) => ({ ...s, collectionName: "systems" })));
      const hist = /^\/api\/collections\/(system_stats|container_stats)\/records$/.exec(
        url.pathname,
      );
      if (hist && opts.history && /created/.test(url.searchParams.get("filter") ?? "")) {
        const filter = url.searchParams.get("filter") ?? "";
        const sys = /system\s*=\s*'([^']+)'/.exec(filter)?.[1];
        const type = /type\s*=\s*'([^']+)'/.exec(filter)?.[1];
        const ge = /created\s*>=\s*'([^']+)'/.exec(filter)?.[1];
        const lt = /created\s*<\s*'([^']+)'/.exec(filter)?.[1];
        const ms = (v: string) => Date.parse(v.replace(" ", "T"));
        const rows = opts.history
          .filter(
            (r) =>
              r.collection === hist[1] &&
              (!sys || r.system === sys) &&
              (!type || r.type === type) &&
              (!ge || ms(r.created) >= ms(ge)) &&
              (!lt || ms(r.created) < ms(lt)),
          )
          .sort((a, b) => ms(a.created) - ms(b.created));
        return list(rows);
      }
      if (url.pathname === "/api/collections/container_stats/records") {
        if (noContainers) return send(404, { code: 404, message: "Missing collection context." });
        const filter = url.searchParams.get("filter") ?? "";
        const m = /system\s*=\s*'([^']+)'/.exec(filter);
        const rows = containerStats.filter((c) => !m || c.system === m[1]);
        return list(rows.map((r) => ({ ...r, type: "1m", collectionName: "container_stats" })));
      }
      send(404, { message: "not found" });
    });
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      resolve({
        url: `http://127.0.0.1:${port}`,
        requests,
        expireTokens: () => {
          valid = new Set();
        },
        failAll: (s) => {
          failing = s;
        },
        removeContainers: () => {
          noContainers = true;
        },
        stall: (on) => {
          stalled = on;
        },
        close: () =>
          new Promise<void>((r) => {
            server.closeAllConnections();
            server.close(() => r());
          }),
      });
    });
  });
