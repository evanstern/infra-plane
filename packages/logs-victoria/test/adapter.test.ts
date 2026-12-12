import { type LogQuery, PortError } from "@infra-plane/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createVictoriaLogsSource } from "../src/index.js";
import {
  basicHeader,
  FIXTURE_TOKEN,
  seedLines,
  startVictoriaFixture,
  type VictoriaFixture,
} from "./fixtures/victoria-fixture-server.js";

const NOW = Date.now();
let fx: VictoriaFixture;
beforeEach(async () => {
  fx = await startVictoriaFixture({ token: FIXTURE_TOKEN, lines: seedLines(NOW) });
});
afterEach(async () => {
  await fx.close();
});

const deadline = () => new Date(Date.now() + 5000);
const make = (over: Partial<Parameters<typeof createVictoriaLogsSource>[0]> = {}) =>
  createVictoriaLogsSource({
    name: "logs-example",
    baseUrl: fx.url,
    token: FIXTURE_TOKEN,
    ...over,
  });
const q = (over: Partial<LogQuery> = {}): LogQuery => ({
  selectors: [[{ label: "container_name", value: "shop-web-1" }]],
  terms: [],
  excludeTerms: [],
  level: null,
  from: new Date(NOW - 3 * 3600_000),
  to: new Date(NOW + 1000),
  limit: 100,
  ...over,
});
const codeOf = async (p: Promise<unknown>): Promise<string> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PortError);
  return (err as PortError).code;
};

describe("mapping", () => {
  it("maps time, message and labels, and drops the store's own underscore fields", async () => {
    const { lines } = await make().query(q({ limit: 1 }), deadline());
    const l = lines[0];
    expect(l?.at.getTime()).toBe(NOW - 5 * 60_000);
    expect(l?.text).toBe("error: payment gateway timeout after 3000ms");
    expect(l?.labels).toEqual({
      host: "docker-example-01",
      container_name: "shop-web-1",
      level: "error",
    });
    expect(l?.level).toBe("error");
  });

  it("normalises level spellings and leaves an absent level null", async () => {
    const { lines } = await make().query(q(), deadline());
    expect(lines.map((l) => l.level)).toEqual(["error", "info", "error", "warn", "info", null]);
  });

  it("reads the level from a configured field", async () => {
    const own = await startVictoriaFixture({
      lines: [
        {
          at: new Date(NOW - 60_000),
          fields: { host: "h", severity: "warn" },
          msg: "x",
        },
      ],
    });
    try {
      const { lines } = await createVictoriaLogsSource({
        name: "l",
        baseUrl: own.url,
        levelField: "severity",
      }).query(q({ selectors: [[{ label: "host", value: "h" }]], level: "warn" }), deadline());
      expect(lines).toHaveLength(1);
      expect(lines[0]?.level).toBe("warn");
    } finally {
      await own.close();
    }
  });

  it("skips lines without a time or a message", async () => {
    fx.garble(
      [
        JSON.stringify({ _time: new Date(NOW).toISOString(), _msg: "ok", host: "h" }),
        JSON.stringify({ _msg: "no time" }),
        JSON.stringify({ _time: new Date(NOW).toISOString() }),
        "",
      ].join("\n"),
    );
    const { lines } = await make().query(q(), deadline());
    expect(lines.map((l) => l.text)).toEqual(["ok"]);
  });

  it("sums the hits buckets, ascending, whatever the grouping", async () => {
    fx.garble(null);
    const buckets = await make().countOverTime(q({ selectors: [] }), 3600, deadline());
    expect(buckets.reduce((n, b) => n + b.count, 0)).toBe(8);
    for (let i = 1; i < buckets.length; i++)
      expect(buckets[i - 1]?.at.getTime()).toBeLessThan(buckets[i]?.at.getTime() ?? 0);
  });
});

describe("requests", () => {
  it("posts the compiled query with the time range, newest first, and one more than the limit", async () => {
    await make().query(q({ terms: ["error"], limit: 3 }), deadline());
    const r = fx.requests[0];
    expect(r?.method).toBe("POST");
    expect(r?.path).toBe("/select/logsql/query");
    expect(r?.params.get("query")).toBe(
      'container_name:="shop-web-1" "error" | sort by (_time desc) | limit 4',
    );
    expect(r?.params.get("start")).toBe(new Date(NOW - 3 * 3600_000).toISOString());
    expect(r?.params.get("end")).toBe(new Date(NOW + 1000).toISOString());
    expect(r?.auth).toBe(`Bearer ${FIXTURE_TOKEN}`);
  });

  it("asks hits for the compiled query, the range and a step in seconds", async () => {
    await make().countOverTime(q(), 300, deadline());
    const r = fx.requests[0];
    expect(r?.path).toBe("/select/logsql/hits");
    expect(r?.params.get("query")).toBe('container_name:="shop-web-1"');
    expect(r?.params.get("step")).toBe("300s");
  });

  it("sends a native query as written, with the limit and no added pipes", async () => {
    await make().queryNative(
      'container_name:="shop-web-1"',
      new Date(NOW - 3600_000),
      new Date(NOW + 1000),
      5,
      deadline(),
    );
    const r = fx.requests[0];
    expect(r?.params.get("query")).toBe('container_name:="shop-web-1"');
    expect(r?.params.get("limit")).toBe("6");
  });

  it("refuses an empty native query without asking the store", async () => {
    expect(
      await codeOf(make().queryNative("  ", new Date(NOW - 1000), new Date(NOW), 5, deadline())),
    ).toBe("Invalid");
    expect(fx.requests).toHaveLength(0);
  });

  it("calls only the two read routes and keeps a base path prefix", async () => {
    const prefixed = createVictoriaLogsSource({
      name: "l",
      baseUrl: `${fx.url}/vl/`,
      token: FIXTURE_TOKEN,
    });
    await prefixed.query(q(), deadline()).catch(() => undefined);
    expect(fx.requests[0]?.path).toBe("/vl/select/logsql/query");
    fx.requests.length = 0;
    await make().query(q(), deadline());
    await make().countOverTime(q(), 60, deadline());
    expect(new Set(fx.requests.map((r) => r.path))).toEqual(
      new Set(["/select/logsql/query", "/select/logsql/hits"]),
    );
  });

  it("authenticates with basic auth when a username and password are given", async () => {
    const guarded = await startVictoriaFixture({
      basic: { user: "fixture-user", pass: "fixture-password-do-not-leak" },
      lines: seedLines(NOW),
    });
    try {
      const ok = createVictoriaLogsSource({
        name: "l",
        baseUrl: guarded.url,
        username: "fixture-user",
        password: "fixture-password-do-not-leak",
      });
      expect((await ok.query(q(), deadline())).lines).toHaveLength(6);
      expect(guarded.requests[0]?.auth).toBe(
        basicHeader("fixture-user", "fixture-password-do-not-leak"),
      );
      const bad = createVictoriaLogsSource({
        name: "l",
        baseUrl: guarded.url,
        username: "fixture-user",
        password: "wrong-password-value",
      });
      const err = await bad.query(q(), deadline()).then(
        () => null,
        (e: unknown) => e as PortError,
      );
      expect(err?.code).toBe("Forbidden");
      expect(err?.message).not.toContain("wrong-password-value");
    } finally {
      await guarded.close();
    }
  });

  it("sends no Authorization header without a credential", async () => {
    const open = await startVictoriaFixture({ lines: seedLines(NOW) });
    try {
      await createVictoriaLogsSource({ name: "l", baseUrl: open.url }).query(q(), deadline());
      expect(open.requests.every((r) => r.auth === undefined)).toBe(true);
    } finally {
      await open.close();
    }
  });
});

describe("errors", () => {
  it("maps 401 and 403 to Forbidden without echoing the token", async () => {
    const err = await make({ token: "wrong-token-value" })
      .query(q(), deadline())
      .then(
        () => null,
        (e: unknown) => e as PortError,
      );
    expect(err?.code).toBe("Forbidden");
    expect(err?.message).not.toContain("wrong-token-value");
    fx.failAll(403);
    expect(await codeOf(make().query(q(), deadline()))).toBe("Forbidden");
  });

  it("maps 5xx to Unreachable and other 4xx to Invalid", async () => {
    fx.failAll(503);
    expect(await codeOf(make().query(q(), deadline()))).toBe("Unreachable");
    fx.failAll(404);
    expect(await codeOf(make().query(q(), deadline()))).toBe("Invalid");
  });

  it("carries the store's own refusal, redacted and cut, as Invalid", async () => {
    const err = await make()
      .queryNative("container_name:=", new Date(NOW - 1000), new Date(NOW), 5, deadline())
      .then(
        () => null,
        (e: unknown) => e as PortError,
      );
    expect(err?.code).toBe("Invalid");
    expect(err?.message).toContain("cannot parse query");
    const leaky = await startVictoriaFixture({});
    leaky.failAll(400);
    try {
      const e2 = await createVictoriaLogsSource({ name: "l", baseUrl: leaky.url })
        .queryNative("x", new Date(NOW - 1000), new Date(NOW), 5, deadline())
        .then(
          () => null,
          (e: unknown) => e as PortError,
        );
      expect(e2?.code).toBe("Invalid");
      expect(e2?.message.length).toBeLessThan(400);
    } finally {
      await leaky.close();
    }
  });

  it("maps an unreadable body to Invalid", async () => {
    fx.garble("<html>not json</html>");
    expect(await codeOf(make().query(q(), deadline()))).toBe("Invalid");
  });

  it("times out at the deadline as Unreachable", async () => {
    const slow = await startVictoriaFixture({ lines: seedLines(NOW) });
    slow.stall(true);
    try {
      const t0 = Date.now();
      const code = await codeOf(
        createVictoriaLogsSource({ name: "l", baseUrl: slow.url }).query(
          q(),
          new Date(Date.now() + 200),
        ),
      );
      expect(code).toBe("Unreachable");
      expect(Date.now() - t0).toBeLessThan(3000);
    } finally {
      await slow.close();
    }
  });
});
