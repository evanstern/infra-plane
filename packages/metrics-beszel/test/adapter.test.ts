import { PortError } from "@infra-plane/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createBeszelMetricsSource } from "../src/index.js";
import {
  type BeszelFixture,
  FIXTURE_IDENTITY,
  FIXTURE_PASSWORD,
  startBeszelFixture,
} from "./fixtures/beszel-fixture-server.js";

let fx: BeszelFixture;
beforeEach(async () => {
  fx = await startBeszelFixture();
});
afterEach(async () => {
  await fx.close();
});

const deadline = () => new Date(Date.now() + 5000);
const make = (over: Partial<Parameters<typeof createBeszelMetricsSource>[0]> = {}) =>
  createBeszelMetricsSource({
    name: "beszel-example",
    baseUrl: fx.url,
    identity: FIXTURE_IDENTITY,
    password: FIXTURE_PASSWORD,
    ...over,
  });
const codeOf = async (p: Promise<unknown>): Promise<PortError> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PortError);
  return err as PortError;
};

describe("hosts", () => {
  it("maps name, status, percentages and the updated time", async () => {
    const hosts = await make().listHosts(deadline());
    const by = Object.fromEntries(hosts.map((h) => [h.name, h]));
    expect(by["docker-example-01"]).toMatchObject({
      id: "sys000000000001",
      status: "up",
      cpuPct: 14.2,
      memPct: 41.5,
      diskPct: 55.3,
    });
    expect(by["docker-example-01"]?.at.toISOString()).toBe("2026-12-11T10:00:00.123Z");
    expect(by["docker-example-02"]?.status).toBe("down");
    expect(by["demo-web"]).toMatchObject({
      status: "paused",
      cpuPct: null,
      memPct: null,
      diskPct: null,
    });
    expect(by["demo-db"]?.status).toBe("unknown");
  });

  it("walks every page", async () => {
    const hosts = await make({ pageSize: 1 }).listHosts(deadline());
    expect(hosts).toHaveLength(4);
    const pages = fx.requests
      .filter((r) => r.path === "/api/collections/systems/records")
      .map((r) => new URLSearchParams(r.query).get("page"));
    expect(pages).toEqual(["1", "2", "3", "4"]);
  });
});

describe("containers", () => {
  it("maps the latest per-host stats to container samples", async () => {
    const list = await make().listContainers(deadline());
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ host: "docker-example-01", name: "shop-web-1", cpuPct: 3.2 });
    expect(list[0]?.memBytes).toBe(180 * 1024 * 1024);
  });

  it("throws Unsupported when the collection is missing, and then stops declaring it", async () => {
    fx.removeContainers();
    const src = make();
    expect(src.capabilities().containers).toBe(true);
    expect((await codeOf(src.listContainers(deadline()))).code).toBe("Unsupported");
    expect(src.capabilities().containers).toBe(false);
  });

  it("can be switched off by configuration without a request", async () => {
    const src = make({ containers: false });
    expect(src.capabilities().containers).toBe(false);
    expect((await codeOf(src.listContainers(deadline()))).code).toBe("Unsupported");
    expect(fx.requests).toHaveLength(0);
  });
});

describe("auth", () => {
  it("signs in once and reuses the token", async () => {
    const src = make();
    await src.listHosts(deadline());
    await src.listHosts(deadline());
    expect(fx.requests.filter((r) => r.method === "POST")).toHaveLength(1);
  });

  it("re-authenticates once after a 401, then succeeds", async () => {
    const src = make();
    await src.listHosts(deadline());
    fx.expireTokens();
    expect(await src.listHosts(deadline())).toHaveLength(4);
    expect(fx.requests.filter((r) => r.method === "POST")).toHaveLength(2);
  });

  it("maps bad credentials to Forbidden without echoing them", async () => {
    const err = await codeOf(make({ password: "wrong-password-value" }).listHosts(deadline()));
    expect(err.code).toBe("Forbidden");
    expect(err.message).not.toContain("wrong-password-value");
    expect(err.message).not.toContain(FIXTURE_IDENTITY);
  });

  it("never sends credentials anywhere but the auth route", async () => {
    await make().listHosts(deadline());
    const bodies = fx.requests.filter(
      (r) => r.path !== "/api/collections/users/auth-with-password",
    );
    expect(bodies.every((r) => !r.query.includes(FIXTURE_PASSWORD))).toBe(true);
  });

  it("calls only auth and the two read collections", async () => {
    const src = make();
    await src.listHosts(deadline());
    await src.listContainers(deadline());
    expect(new Set(fx.requests.map((r) => `${r.method} ${r.path}`))).toEqual(
      new Set([
        "POST /api/collections/users/auth-with-password",
        "GET /api/collections/systems/records",
        "GET /api/collections/container_stats/records",
      ]),
    );
  });
});

describe("errors", () => {
  it("maps 5xx to Unreachable and 404 or 400 on the data route to Invalid", async () => {
    fx.failAll(503);
    expect((await codeOf(make().listHosts(deadline()))).code).toBe("Unreachable");
    fx.failAll(404);
    expect((await codeOf(make().listHosts(deadline()))).code).toBe("Invalid");
  });

  it("times out at the deadline as Unreachable", async () => {
    fx.stall(true);
    const t0 = Date.now();
    const err = await codeOf(make().listHosts(new Date(Date.now() + 200)));
    expect(err.code).toBe("Unreachable");
    expect(Date.now() - t0).toBeLessThan(3000);
  });
});
