import { PortError } from "@infra-plane/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createGatusCheckSource } from "../src/index.js";
import {
  FIXTURE_TOKEN,
  type GatusFixture,
  startGatusFixture,
} from "./fixtures/gatus-fixture-server.js";

let fx: GatusFixture;
beforeEach(async () => {
  fx = await startGatusFixture({ token: FIXTURE_TOKEN });
});
afterEach(async () => {
  await fx.close();
});

const deadline = () => new Date(Date.now() + 5000);
const make = (over: Partial<Parameters<typeof createGatusCheckSource>[0]> = {}) =>
  createGatusCheckSource({
    name: "gatus-example",
    baseUrl: fx.url,
    token: FIXTURE_TOKEN,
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
  it("maps key, group, name, durations, conditions and errors", async () => {
    const checks = await make().listChecks(deadline());
    const by = Object.fromEntries(checks.map((c) => [c.name, c]));
    expect(by.shop?.id).toBe("docker-example-01_shop");
    expect(by.shop?.group).toBe("docker-example-01");
    expect(by.shop?.results[0]?.durationMs).toBeGreaterThan(0);
    expect(by.cache?.results[0]?.success).toBe(false);
    expect(by.cache?.results[0]?.failedConditions).toEqual(["[CONNECTED] == true"]);
    expect(by.names?.results[0]?.error).toContain("no such host");
    expect(by.ungrouped?.group).toBeNull();
  });

  it("derives the kind from the first condition's shape", async () => {
    const by = Object.fromEntries(
      (await make().listChecks(deadline())).map((c) => [c.name, c.kind]),
    );
    expect(by).toEqual({
      shop: "http",
      cache: "tcp",
      daily: "http",
      names: "dns",
      ungrouped: "other",
    });
  });

  it("orders results newest first and caps them at 50", async () => {
    const daily = (await make().listChecks(deadline())).find((c) => c.name === "daily");
    expect(daily?.results).toHaveLength(50);
    const t = daily?.results.map((r) => r.at.getTime()) ?? [];
    expect([...t].sort((a, b) => b - a)).toEqual(t);
  });

  it("estimates the interval as the median gap, and gives null under three results", async () => {
    const by = Object.fromEntries((await make().listChecks(deadline())).map((c) => [c.name, c]));
    expect(by.shop?.intervalSec).toBe(60);
    expect(by.names?.intervalSec).toBe(300);
    expect(by.daily?.intervalSec).toBe(86_400);
    expect(by.ungrouped?.intervalSec).toBeNull();
  });

  it("walks pages until one comes back short, and sends the bearer token", async () => {
    const checks = await make({ pageSize: 2 }).listChecks(deadline());
    expect(checks).toHaveLength(5);
    const statusCalls = fx.requests.filter((r) => r.path === "/api/v1/endpoints/statuses");
    expect(statusCalls.map((r) => new URLSearchParams(r.query).get("page"))).toEqual([
      "1",
      "2",
      "3",
    ]);
    expect(statusCalls.every((r) => r.auth === `Bearer ${FIXTURE_TOKEN}`)).toBe(true);
  });

  it("sends no Authorization header without a token", async () => {
    const open = await startGatusFixture();
    try {
      await createGatusCheckSource({ name: "g", baseUrl: open.url }).listChecks(deadline());
      expect(open.requests.every((r) => r.auth === undefined)).toBe(true);
    } finally {
      await open.close();
    }
  });

  it("makes one request when the first page is short", async () => {
    const checks = await make({ pageSize: 1000 }).listChecks(deadline());
    expect(checks).toHaveLength(5);
  });

  it("calls only the statuses route, read-only", async () => {
    await make().listChecks(deadline());
    expect(new Set(fx.requests.map((r) => r.path))).toEqual(
      new Set(["/api/v1/endpoints/statuses"]),
    );
  });
});

describe("errors", () => {
  it("maps 401 and 403 to Forbidden without echoing the token", async () => {
    const err = await make({ token: "wrong-token-value" })
      .listChecks(deadline())
      .then(
        () => null,
        (e: unknown) => e as PortError,
      );
    expect(err?.code).toBe("Forbidden");
    expect(err?.message).not.toContain("wrong-token-value");
    fx.failAll(403);
    expect(await codeOf(make().listChecks(deadline()))).toBe("Forbidden");
  });

  it("maps 5xx to Unreachable, 404 and other 4xx to Invalid", async () => {
    fx.failAll(503);
    expect(await codeOf(make().listChecks(deadline()))).toBe("Unreachable");
    fx.failAll(404);
    expect(await codeOf(make().listChecks(deadline()))).toBe("Invalid");
    fx.failAll(400);
    expect(await codeOf(make().listChecks(deadline()))).toBe("Invalid");
  });

  it("maps an unreadable or wrongly shaped body to Invalid", async () => {
    fx.garble("<html>not json</html>");
    expect(await codeOf(make().listChecks(deadline()))).toBe("Invalid");
    fx.garble(JSON.stringify({ not: "an array" }));
    expect(await codeOf(make().listChecks(deadline()))).toBe("Invalid");
  });

  it("times out at the deadline as Unreachable", async () => {
    const slow = await startGatusFixture();
    slow.stall(true);
    try {
      const t0 = Date.now();
      const code = await codeOf(
        createGatusCheckSource({ name: "g", baseUrl: slow.url }).listChecks(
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
