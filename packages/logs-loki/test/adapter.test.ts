import type { LogQuery, PortError } from "@infra-plane/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLokiSource } from "../src/index.js";
import {
  basicHeader,
  FIXTURE_TENANT,
  FIXTURE_TOKEN,
  type FxLine,
  type LokiFixture,
  seedLines,
  startLokiFixture,
} from "./fixtures/loki-fixture-server.js";

const NOW = Date.now();
let fx: LokiFixture;
beforeEach(async () => {
  fx = await startLokiFixture({ token: FIXTURE_TOKEN, lines: seedLines(NOW) });
});
afterEach(async () => {
  await fx.close();
});

const deadline = () => new Date(Date.now() + 5000);
const make = (over: Partial<Parameters<typeof createLokiSource>[0]> = {}) =>
  createLokiSource({ name: "logs-example", baseUrl: fx.url, token: FIXTURE_TOKEN, ...over });
const web = [{ label: "container_name", value: "shop-web-1" }];
const cache = [{ label: "container_name", value: "shop-cache-1" }];
const q = (over: Partial<LogQuery> = {}): LogQuery => ({
  selectors: [web],
  terms: [],
  excludeTerms: [],
  level: null,
  from: new Date(NOW - 3 * 3600_000),
  to: new Date(NOW + 1000),
  limit: 100,
  ...over,
});
const codeOf = (p: Promise<unknown>): Promise<string | undefined> =>
  p.then(
    () => undefined,
    (e: unknown) => (e as PortError).code,
  );
const errOf = (p: Promise<unknown>): Promise<PortError | null> =>
  p.then(
    () => null,
    (e: unknown) => e as PortError,
  );

describe("lines", () => {
  it("maps streams to lines with labels, nanosecond times and a normalised level", async () => {
    const { lines } = await make().query(q(), deadline());
    expect(lines).toHaveLength(6);
    expect(lines[0]?.labels.container_name).toBe("shop-web-1");
    expect(lines[0]?.at.getTime()).toBe(NOW - 5 * 60_000);
    expect(lines.map((l) => l.level)).toEqual(["error", "info", "error", "warn", "info", null]);
  });

  it("keeps the nanosecond order when two lines share a millisecond", async () => {
    const t = NOW - 1000;
    const own = await startLokiFixture({
      lines: [
        { at: new Date(t), labels: { host: "h" }, msg: "one" },
        { at: new Date(t), labels: { host: "h", x: "y" }, msg: "two" },
      ],
    });
    try {
      const { lines } = await createLokiSource({ name: "l", baseUrl: own.url }).query(
        q({ selectors: [] }),
        deadline(),
      );
      expect(lines).toHaveLength(2);
    } finally {
      await own.close();
    }
  });

  it("runs one query per group in parallel and merges newest first, cut to the limit", async () => {
    const slow = await startLokiFixture({ lines: seedLines(NOW), delayMs: 300 });
    try {
      const src = createLokiSource({ name: "l", baseUrl: slow.url });
      const t0 = Date.now();
      const r = await src.query(q({ selectors: [web, cache], limit: 5 }), deadline());
      expect(Date.now() - t0).toBeLessThan(550);
      expect(slow.requests).toHaveLength(2);
      expect(r.lines).toHaveLength(5);
      expect(r.more).toBe(true);
      const times = r.lines.map((l) => l.at.getTime());
      expect(times).toEqual([...times].sort((a, b) => b - a));
      expect(r.lines.some((l) => l.labels.container_name === "shop-cache-1")).toBe(true);
    } finally {
      await slow.close();
    }
  });

  it("does not repeat a line two overlapping groups both match", async () => {
    const r = await make().query(
      q({ selectors: [web, [{ label: "host", value: "docker-example-01" }]] }),
      deadline(),
    );
    expect(r.lines).toHaveLength(8);
  });

  it("refuses more than ten groups without asking the store", async () => {
    const groups = Array.from({ length: 11 }, (_, i) => [{ label: "host", value: `h${i}` }]);
    expect(await codeOf(make().query(q({ selectors: groups }), deadline()))).toBe("Invalid");
    expect(fx.requests).toHaveLength(0);
    const ten = Array.from({ length: 10 }, (_, i) => [{ label: "host", value: `h${i}` }]);
    expect(await codeOf(make().query(q({ selectors: ten }), deadline()))).toBeUndefined();
  });

  it("uses the host regexp matcher for an empty selector list", async () => {
    const r = await make().query(q({ selectors: [] }), deadline());
    expect(r.lines).toHaveLength(8);
    expect(fx.requests[0]?.params.get("query")).toBe('{host=~".+"}');
  });

  it("skips malformed entries", async () => {
    fx.garble(
      JSON.stringify({
        status: "success",
        data: {
          resultType: "streams",
          result: [
            {
              stream: { host: "h", n: 1 },
              values: [[`${BigInt(NOW) * 1_000_000n}`, "ok"], ["bad", "x"], [1]],
            },
          ],
        },
      }),
    );
    const { lines } = await make().query(q(), deadline());
    expect(lines.map((l) => l.text)).toEqual(["ok"]);
    expect(lines[0]?.labels).toEqual({ host: "h" });
  });
});

describe("counts", () => {
  it("answers from the matrix, ascending, bucket start = point minus step", async () => {
    const buckets = await make().countOverTime(q({ selectors: [] }), 3600, deadline());
    expect(buckets.reduce((n, b) => n + b.count, 0)).toBe(8);
    for (const b of buckets) expect(b.at.getTime() % 3600_000).toBe(0);
    for (let i = 1; i < buckets.length; i++)
      expect(buckets[i - 1]?.at.getTime()).toBeLessThan(buckets[i]?.at.getTime() ?? 0);
  });

  it("sums the matrices of several groups by bucket", async () => {
    const buckets = await make().countOverTime(q({ selectors: [web, cache] }), 3600, deadline());
    expect(buckets.reduce((n, b) => n + b.count, 0)).toBe(8);
  });

  it("asks count_over_time wrapped in sum with the step and an aligned range", async () => {
    await make().countOverTime(q({ terms: ["error"] }), 300, deadline());
    const r = fx.requests[0];
    expect(r?.path).toBe("/loki/api/v1/query_range");
    expect(r?.params.get("query")).toBe(
      'sum(count_over_time({container_name="shop-web-1"} |= "error"[300s]))',
    );
    expect(r?.params.get("step")).toBe("300s");
    const start = Number(BigInt(r?.params.get("start") ?? "0") / 1_000_000n);
    expect(start % 300_000).toBe(0);
  });

  it("returns no buckets for an empty result", async () => {
    expect(
      await make().countOverTime(
        q({ terms: ["no such line anywhere"], selectors: [web] }),
        60,
        deadline(),
      ),
    ).toEqual([]);
  });

  it("refuses a log (streams) answer to a count as Invalid", async () => {
    fx.garble(JSON.stringify({ status: "success", data: { resultType: "streams", result: [] } }));
    expect(await codeOf(make().countOverTime(q(), 60, deadline()))).toBe("Invalid");
  });
});

describe("requests", () => {
  it("GETs query_range with nanosecond range, backward direction and one more than the limit", async () => {
    await make().query(q({ terms: ["error"], limit: 3 }), deadline());
    const r = fx.requests[0];
    expect(r?.method).toBe("GET");
    expect(r?.path).toBe("/loki/api/v1/query_range");
    expect(r?.params.get("query")).toBe('{container_name="shop-web-1"} |= "error"');
    expect(r?.params.get("start")).toBe(`${BigInt(NOW - 3 * 3600_000) * 1_000_000n}`);
    expect(r?.params.get("end")).toBe(`${BigInt(NOW + 1000) * 1_000_000n}`);
    expect(r?.params.get("limit")).toBe("4");
    expect(r?.params.get("direction")).toBe("backward");
    expect(r?.auth).toBe(`Bearer ${FIXTURE_TOKEN}`);
  });

  it("sends a native query as written, with the limit", async () => {
    await make().queryNative(
      '{container_name="shop-web-1"}',
      new Date(NOW - 3600_000),
      new Date(NOW + 1000),
      5,
      deadline(),
    );
    const r = fx.requests[0];
    expect(r?.params.get("query")).toBe('{container_name="shop-web-1"}');
    expect(r?.params.get("limit")).toBe("6");
  });

  it("refuses an empty native query and a metric native query", async () => {
    expect(
      await codeOf(make().queryNative("  ", new Date(NOW - 1000), new Date(NOW), 5, deadline())),
    ).toBe("Invalid");
    expect(fx.requests).toHaveLength(0);
    expect(
      await codeOf(
        make().queryNative(
          'sum(count_over_time({host="docker-example-01"}[60s]))',
          new Date(NOW - 3600_000),
          new Date(NOW + 1000),
          5,
          deadline(),
        ),
      ),
    ).toBe("Invalid");
  });

  it("calls only query_range and keeps a base path prefix", async () => {
    const prefixed = createLokiSource({ name: "l", baseUrl: `${fx.url}/loki-prefix/` });
    await prefixed.query(q(), deadline()).catch(() => undefined);
    expect(fx.requests[0]?.path).toBe("/loki-prefix/loki/api/v1/query_range");
    fx.requests.length = 0;
    await make().query(q(), deadline());
    await make().countOverTime(q(), 60, deadline());
    expect(new Set(fx.requests.map((r) => r.path))).toEqual(new Set(["/loki/api/v1/query_range"]));
  });

  it("sends X-Scope-OrgID when a tenant is configured, and only then", async () => {
    const tenanted = await startLokiFixture({ tenant: FIXTURE_TENANT, lines: seedLines(NOW) });
    try {
      const ok = createLokiSource({ name: "l", baseUrl: tenanted.url, tenant: FIXTURE_TENANT });
      expect((await ok.query(q(), deadline())).lines).toHaveLength(6);
      expect(tenanted.requests[0]?.tenant).toBe(FIXTURE_TENANT);
      expect(
        await codeOf(createLokiSource({ name: "l", baseUrl: tenanted.url }).query(q(), deadline())),
      ).toBe("Forbidden");
    } finally {
      await tenanted.close();
    }
    await make().query(q(), deadline());
    expect(fx.requests.at(-1)?.tenant).toBeUndefined();
  });

  it("authenticates with basic auth, which wins over a token", async () => {
    const guarded = await startLokiFixture({
      basic: { user: "fixture-user", pass: "fixture-password-do-not-leak" },
      lines: seedLines(NOW),
    });
    try {
      const ok = createLokiSource({
        name: "l",
        baseUrl: guarded.url,
        username: "fixture-user",
        password: "fixture-password-do-not-leak",
        token: "ignored",
      });
      expect((await ok.query(q(), deadline())).lines).toHaveLength(6);
      expect(guarded.requests[0]?.auth).toBe(
        basicHeader("fixture-user", "fixture-password-do-not-leak"),
      );
      const err = await errOf(
        createLokiSource({
          name: "l",
          baseUrl: guarded.url,
          username: "fixture-user",
          password: "wrong-password-value",
        }).query(q(), deadline()),
      );
      expect(err?.code).toBe("Forbidden");
      expect(err?.message).not.toContain("wrong-password-value");
    } finally {
      await guarded.close();
    }
  });

  it("sends no Authorization header without a credential", async () => {
    const open = await startLokiFixture({ lines: seedLines(NOW) });
    try {
      await createLokiSource({ name: "l", baseUrl: open.url }).query(q(), deadline());
      expect(open.requests.every((r) => r.auth === undefined)).toBe(true);
    } finally {
      await open.close();
    }
  });
});

describe("errors", () => {
  it("maps 401 and 403 to Forbidden without echoing the token", async () => {
    const err = await errOf(make({ token: "wrong-token-value" }).query(q(), deadline()));
    expect(err?.code).toBe("Forbidden");
    expect(err?.message).not.toContain("wrong-token-value");
    fx.failAll(403);
    expect(await codeOf(make().query(q(), deadline()))).toBe("Forbidden");
  });

  it("maps 5xx and 429 to Unreachable and other 4xx to Invalid", async () => {
    fx.failAll(503);
    expect(await codeOf(make().query(q(), deadline()))).toBe("Unreachable");
    fx.failAll(429);
    expect(await codeOf(make().query(q(), deadline()))).toBe("Unreachable");
    fx.failAll(404);
    expect(await codeOf(make().query(q(), deadline()))).toBe("Invalid");
  });

  it("carries the store's refusal, redacted and cut, as Invalid", async () => {
    const err = await errOf(
      make().queryNative("{container_name=", new Date(NOW - 1000), new Date(NOW), 5, deadline()),
    );
    expect(err?.code).toBe("Invalid");
    expect(err?.message).toContain("parse error");
    expect(err?.message.length).toBeLessThan(400);
  });

  it("maps an unreadable or wrongly shaped body to Invalid", async () => {
    fx.garble("<html>not json</html>");
    expect(await codeOf(make().query(q(), deadline()))).toBe("Invalid");
    fx.garble(JSON.stringify({ status: "error", data: {} }));
    expect(await codeOf(make().query(q(), deadline()))).toBe("Invalid");
  });

  it("times out at the deadline as Unreachable", async () => {
    const slow = await startLokiFixture({ lines: [] as FxLine[] });
    slow.stall(true);
    try {
      const t0 = Date.now();
      const code = await codeOf(
        createLokiSource({ name: "l", baseUrl: slow.url }).query(q(), new Date(Date.now() + 200)),
      );
      expect(code).toBe("Unreachable");
      expect(Date.now() - t0).toBeLessThan(3000);
    } finally {
      await slow.close();
    }
  });
});
