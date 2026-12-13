// Spec 129 (SC1-SC3 minus the browser): network discovery over HTTP with the demo's fake discovery
// and source of truth. The device list excludes what the VM NICs and the source of truth account for,
// the Inbox raises one item per unknown device, a scan is planned, approved and applied by an
// operator, an adoption writes a catalog entry, and an ignore hides the device until its ports change.
import {
  deviceListViewSchema,
  deviceViewSchema,
  discoveryStatusViewSchema,
  inboxListSchema,
  planSchema,
} from "@infra-plane/contracts";
import {
  type CatalogEntryInput,
  createDiscoveryService,
  createHypervisorDiscovery,
} from "@infra-plane/core";
import { createDemoDiscovery, DEMO_SUBNET } from "@infra-plane/discovery-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

describe("network discovery over HTTP", () => {
  let h: Harness;
  let cookie = "";
  let csrf = "";
  const puts: CatalogEntryInput[] = [];
  const demo = createDemoDiscovery();

  const call = (method: string, path: string, json?: unknown) =>
    h.app.request(path, {
      method,
      headers: {
        cookie: `ip_session=${cookie}`,
        origin: ORIGIN,
        "x-csrf-token": csrf,
        ...(json !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
    });
  const applyPlan = async (action: string, params: Record<string, unknown>) => {
    const created = await call("POST", "/api/plans", { action, params });
    expect(created.status).toBe(201);
    const plan = planSchema.parse(await created.json());
    const id = encodeURIComponent(plan.id);
    expect(
      (await call("POST", `/api/plans/${id}/approve`, { planVersion: plan.version })).status,
    ).toBe(200);
    expect((await call("POST", `/api/plans/${id}/apply`, { waitSec: 5 })).status).toBe(200);
    await h.gate.idle();
    return h.gate.getPlan(plan.id);
  };
  const devices = async (state?: string) =>
    deviceListViewSchema.parse(
      await (await call("GET", `/api/discovery/devices${state ? `?state=${state}` : ""}`)).json(),
    ).devices;

  beforeAll(async () => {
    h = await startHarness({
      discovery: ({ store, clock, hypervisor }) =>
        createDiscoveryService({
          store,
          clock,
          instances: [
            demo.discovery,
            createHypervisorDiscovery({ instance: "demo-vms", hypervisor, clock }),
          ],
          subnets: [{ cidr: DEMO_SUBNET, probes: ["ping", "tcp-top"], instance: "demo-lan" }],
          sourceOfTruth: { port: demo.sourceOfTruth, intervalMs: 60_000 },
          catalog: () => ({
            writable: () => true,
            get: async () => null,
            put: async (_a, input: CatalogEntryInput) => {
              puts.push(input);
              return {} as never;
            },
          }),
        }),
    });
    const r = await signIn(h, "operator@example.internal");
    cookie = r.cookie ?? "";
    const ctx = await h.app.request("/__test/web-context", {
      headers: { cookie: `ip_session=${cookie}` },
    });
    csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
  });
  afterAll(async () => {
    await h.close();
  });

  it("imports the source of truth and lists the unknown devices without the one it knows", async () => {
    const imported = await call("POST", "/api/discovery/import");
    expect(imported.status).toBe(200);
    expect(discoveryStatusViewSchema.parse(await imported.json()).sourceOfTruth?.error).toBeNull();
    expect((await call("POST", "/api/discovery/observe")).status).toBe(200);
    const unknown = await devices("unknown");
    expect(unknown.map((d) => d.hostname).sort()).toEqual([
      "door-camera-example",
      "garage-sensor-example",
      "label-printer-example",
    ]);
    const inbox = inboxListSchema.parse(await (await call("GET", "/api/inbox")).json());
    const ids = inbox.groups.flatMap((g) => g.items).map((i) => i.id);
    expect(ids.filter((i) => i.startsWith("device.unknown:"))).toHaveLength(3);
  });

  it("answers one device, and 404 for an unknown key", async () => {
    const first = (await devices("unknown"))[0];
    const res = await call("GET", `/api/discovery/devices/${first?.key}`);
    expect(res.status).toBe(200);
    expect(deviceViewSchema.parse(await res.json()).key).toBe(first?.key);
    expect((await call("GET", "/api/discovery/devices/02-ff-ff-ff-ff-ff")).status).toBe(404);
  });

  it("plans, approves and applies a scan, which finds the device only a scan sees", async () => {
    const done = await applyPlan("network.scan", {
      subnet: DEMO_SUBNET,
      probes: ["ping", "tcp-top"],
    });
    expect(done.outcome).toBe("succeeded");
    expect((await devices("unknown")).map((d) => d.hostname)).toContain("media-box-example");
    const refused = await call("POST", "/api/plans", {
      action: "network.scan",
      params: { subnet: "203.0.113.0/24" },
    });
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(refused.status).toBeLessThan(500);
  });

  it("adopts a device into the catalog and ignores another", async () => {
    const list = await devices("unknown");
    const printer = list.find((d) => d.hostname === "label-printer-example");
    const camera = list.find((d) => d.hostname === "door-camera-example");
    const adopted = await applyPlan("device.adopt", {
      key: printer?.key,
      name: "label-printer-example",
      purpose: "Prints shipping labels",
    });
    expect(adopted.outcome).toBe("succeeded");
    expect(puts.map((p) => p.name)).toEqual(["label-printer-example"]);
    expect((await devices("adopted")).map((d) => d.key)).toEqual([printer?.key]);
    const ignored = await applyPlan("device.ignore", { key: camera?.key, reason: "a neighbour's" });
    expect(ignored.outcome).toBe("succeeded");
    const inbox = inboxListSchema.parse(await (await call("GET", "/api/inbox")).json());
    const ids = inbox.groups.flatMap((g) => g.items).map((i) => i.id);
    expect(ids).not.toContain(`device.unknown:${camera?.key}`);
    expect(ids).not.toContain(`device.unknown:${printer?.key}`);
  });

  it("returns an ignored device to the Inbox when its ports change", async () => {
    const camera = (await devices("ignored"))[0];
    expect(camera).toBeDefined();
    demo.discovery.setPorts("02:00:00:00:a0:02", [554]);
    await call("POST", "/api/discovery/observe");
    // A passive read does not see ports; a scan does.
    await applyPlan("network.scan", { subnet: DEMO_SUBNET, probes: ["tcp-top"] });
    const back = (await devices("unknown")).find((d) => d.key === camera?.key);
    expect(back).toBeDefined();
  });

  it("reaches no device it was not shown (a bad key is 400)", async () => {
    expect((await call("GET", "/api/discovery/devices/not-a-key")).status).toBe(400);
  });
});
