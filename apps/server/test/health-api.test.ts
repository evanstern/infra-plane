// Spec 045 T014: GET /api/health/report and /api/health/entities/:key over HTTP, audited as reads;
// the operations appear over MCP only when the health service exists. Fake sources only.
import {
  createHealthService,
  createInventoryService,
  createRuntimeInventoryService,
  type HealthService,
} from "@infra-plane/core";
import { createDemoHealth } from "@infra-plane/health-fake";
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { createDemoRuntimes } from "@infra-plane/runtime-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const enc = encodeURIComponent;

interface Operator {
  readonly cookie: string;
  readonly csrf: string;
}

const operatorOf = async (h: Harness): Promise<Operator> => {
  const r = await signIn(h, "operator@example.internal");
  const cookie = r.cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  return { cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};

const get = (h: Harness, op: Operator, path: string) =>
  h.app.request(path, {
    headers: { cookie: `ip_session=${op.cookie}`, origin: ORIGIN, "x-csrf-token": op.csrf },
  });

interface Report {
  checks: { entity: string | null; state: string; source: string }[];
  findings: { kind: string }[];
  metrics: unknown[];
  sources: { name: string }[];
}

describe("health routes with sources configured", () => {
  let h: Harness;
  let op: Operator;
  let health: HealthService;
  beforeAll(async () => {
    const hv = createFakeHypervisor();
    const inventory = createInventoryService(hv, { clock: () => new Date() });
    await inventory.refreshNow();
    const demo = createDemoRuntimes();
    const runtime = createRuntimeInventoryService(
      demo.map((d) => ({ port: d.runtime, vmid: d.vmid })),
      { clock: () => new Date() },
    );
    await runtime.refreshNow();
    const d = createDemoHealth();
    health = createHealthService(
      { checkSources: [{ port: d.checks }], metricsSources: [{ port: d.metrics }] },
      { clock: () => new Date(), runtime, vms: inventory },
    );
    await health.refreshNow();
    h = await startHarness({ hypervisor: hv, runtime, health });
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });

  const lastAudit = async (tool: string) =>
    (await h.audits()).filter((a) => a.tool === tool).at(-1);

  it("GET /api/health/report answers the report and audits the read", async () => {
    const res = await get(h, op, "/api/health/report");
    expect(res.status).toBe(200);
    const body = (await res.json()) as Report;
    expect(body.sources.map((s) => s.name)).toEqual(
      expect.arrayContaining(["demo-checks", "demo-metrics"]),
    );
    expect(body.checks.length).toBeGreaterThan(0);
    expect(body.checks[0]?.state).toBe("down");
    expect((await lastAudit("health.report"))?.outcome).toBe("succeeded");
  });

  it("the report takes state and findingsOnly filters", async () => {
    const down = (await (await get(h, op, "/api/health/report?state=down")).json()) as Report;
    expect(down.checks.length).toBeGreaterThan(0);
    expect(down.checks.every((c) => c.state === "down")).toBe(true);
    const only = (await (
      await get(h, op, "/api/health/report?findingsOnly=true")
    ).json()) as Report;
    expect(only.checks).toEqual([]);
    expect(only.findings.length).toBeGreaterThan(0);
    expect((await get(h, op, "/api/health/report?state=bogus")).status).toBe(400);
  });

  it("GET /api/health/entities/:key answers one entity with its worst state, audited", async () => {
    const key = "stack:docker-example-01/shop";
    const res = await get(h, op, `/api/health/entities/${enc(key)}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Report & { worst: string | null };
    expect(body.checks.some((c) => c.entity === key)).toBe(true);
    expect(body.worst).not.toBeNull();
    expect((await lastAudit("health.entity"))?.target).toMatchObject({ entity: key });
  });

  it("a malformed key is 400 health.bad_entity, audited as refused", async () => {
    const res = await get(h, op, `/api/health/entities/${enc("nonsense")}`);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "health.bad_entity",
    );
    expect((await lastAudit("health.entity"))?.outcome).toBe("refused");
  });
});

describe("health routes without a service", () => {
  let h: Harness;
  let op: Operator;
  beforeAll(async () => {
    h = await startHarness();
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });

  it("answers an empty report with no sources", async () => {
    const res = await get(h, op, "/api/health/report");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ checks: [], findings: [], metrics: [], sources: [] });
    expect((await h.audits()).filter((a) => a.tool === "health.report")).toHaveLength(1);
  });

  it("answers an empty view for a well-formed key and 400 for a malformed one", async () => {
    const ok = await get(h, op, `/api/health/entities/${enc("vm:9001")}`);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({
      checks: [],
      findings: [],
      metrics: [],
      sources: [],
      worst: null,
    });
    expect((await get(h, op, "/api/health/entities/zzz")).status).toBe(400);
  });
});
