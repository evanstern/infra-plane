// A fixture Gatus status API, written from research R3 and recalled field names; see
// specs/045-unified-health/deviations.md for every assumption. No real monitor data: hosts, names
// and the token are invented. Listens on 127.0.0.1 on an ephemeral port.
import { createServer, type Server } from "node:http";

export const FIXTURE_TOKEN = "fixture-gatus-token-do-not-leak";
export const FIXTURE_USER = "fixture-user";
export const FIXTURE_PASSWORD = "fixture-gatus-password-do-not-leak";
export const basicHeader = (user: string, pass: string): string =>
  `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`;
export const T0 = Date.parse("2026-12-11T10:00:00.000Z");

export interface FxResult {
  success: boolean;
  /** Milliseconds ago from T0, so results are spaced by the check's interval. */
  at: number;
  durationNs?: number;
  conditions?: { condition: string; success: boolean }[];
  errors?: string[];
}

export interface FxEndpoint {
  key: string;
  group: string;
  name: string;
  /** Oldest first, as Gatus serves them. */
  results: FxResult[];
}

const series = (
  count: number,
  intervalSec: number,
  ok: (i: number) => boolean,
  conditions: (success: boolean) => { condition: string; success: boolean }[],
): FxResult[] =>
  Array.from({ length: count }, (_, k) => {
    const i = count - 1 - k; // 0 = newest
    const success = ok(i);
    return {
      success,
      at: T0 - i * intervalSec * 1000,
      durationNs: success ? (12 + (i % 5)) * 1_000_000 : 0,
      conditions: conditions(success),
      errors: [],
    };
  });

export const seedEndpoints = (): FxEndpoint[] => [
  {
    key: "docker-example-01_shop",
    group: "docker-example-01",
    name: "shop",
    results: series(
      8,
      60,
      () => true,
      (s) => [
        { condition: "[STATUS] == 200", success: s },
        { condition: "[RESPONSE_TIME] < 500", success: s },
      ],
    ),
  },
  {
    key: "docker-example-01_cache",
    group: "docker-example-01",
    name: "cache",
    results: series(
      8,
      60,
      (i) => i > 1,
      (s) => [{ condition: "[CONNECTED] == true", success: s }],
    ),
  },
  {
    key: "docker-example-02_daily",
    group: "docker-example-02",
    name: "daily",
    results: series(
      120,
      86_400,
      () => true,
      (s) => [{ condition: "[STATUS] == 200", success: s }],
    ),
  },
  {
    key: "docker-example-02_names",
    group: "docker-example-02",
    name: "names",
    results: series(
      5,
      300,
      () => false,
      () => [],
    ).map((r) => ({
      ...r,
      errors: ["lookup resolver.example.internal: no such host"],
      conditions: [{ condition: "[DNS_RCODE] == NOERROR", success: false }],
    })),
  },
  {
    key: "_ungrouped",
    group: "",
    name: "ungrouped",
    results: series(
      2,
      60,
      () => true,
      (s) => [{ condition: "[BODY].ok == true", success: s }],
    ),
  },
];

export interface GatusFixture {
  readonly url: string;
  readonly requests: { path: string; query: string; auth: string | undefined }[];
  /** Every request answers this status; null restores normal service. */
  failAll(status: number | null): void;
  /** Answers 200 with this raw body for the statuses route; null restores. */
  garble(body: string | null): void;
  /** Requests hang without an answer while on. */
  stall(on: boolean): void;
  close(): Promise<void>;
}

export const startGatusFixture = (
  opts: { token?: string; basic?: { user: string; pass: string }; endpoints?: FxEndpoint[] } = {},
): Promise<GatusFixture> =>
  new Promise((resolve, reject) => {
    const endpoints = opts.endpoints ?? seedEndpoints();
    const requests: GatusFixture["requests"] = [];
    let failing: number | null = null;
    let garbled: string | null = null;
    let stalled = false;
    const server: Server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      requests.push({
        path: url.pathname,
        query: url.search,
        auth: req.headers.authorization,
      });
      const send = (status: number, body: unknown) =>
        res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
      if (stalled) return;
      if (failing !== null) return send(failing, { message: "fixture failure" });
      const accepted = [
        ...(opts.token ? [`Bearer ${opts.token}`] : []),
        ...(opts.basic ? [basicHeader(opts.basic.user, opts.basic.pass)] : []),
      ];
      if (accepted.length > 0 && !accepted.includes(req.headers.authorization ?? ""))
        return send(401, { message: "authentication required" });
      if (req.method !== "GET" || url.pathname !== "/api/v1/endpoints/statuses")
        return send(404, { message: "not found" });
      if (garbled !== null) return void res.writeHead(200).end(garbled);
      const page = Math.max(1, Number(url.searchParams.get("page") ?? "1"));
      const size = Math.max(1, Number(url.searchParams.get("pageSize") ?? "20"));
      // As Gatus does: page and pageSize window each endpoint's RESULTS (page 1 = the newest
      // `size`, still oldest first); every call returns every endpoint.
      const window = <T>(all: T[]): T[] =>
        all.slice(
          Math.max(0, all.length - page * size),
          Math.max(0, all.length - (page - 1) * size),
        );
      send(
        200,
        endpoints.map((e) => ({
          name: e.name,
          group: e.group,
          key: e.key,
          results: window(e.results).map((r) => ({
            status: r.success ? 200 : 0,
            hostname: "service.example.internal",
            duration: r.durationNs ?? 0,
            errors: r.errors ?? [],
            conditionResults: r.conditions ?? [],
            success: r.success,
            timestamp: new Date(r.at).toISOString(),
          })),
          events: [],
        })),
      );
    });
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      resolve({
        url: `http://127.0.0.1:${port}`,
        requests,
        failAll: (s) => {
          failing = s;
        },
        stall: (on) => {
          stalled = on;
        },
        garble: (b) => {
          garbled = b;
        },
        close: () =>
          new Promise<void>((r) => {
            server.closeAllConnections();
            server.close(() => r());
          }),
      });
    });
  });
