// Spec 045 T017 over HTTP: a down check is an Inbox item under "Cannot wait", a silent one under
// "This week", each with the Check pill and the entity's Health tab or the report as its action.
import { inboxListSchema } from "@infra-plane/contracts";
import {
  createHealthService,
  createInventoryService,
  createRuntimeInventoryService,
} from "@infra-plane/core";
import { createDemoHealth } from "@infra-plane/health-fake";
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { createDemoRuntimes } from "@infra-plane/runtime-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
let cookie = "";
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
  const health = createHealthService(
    { checkSources: [{ port: d.checks }], metricsSources: [{ port: d.metrics }] },
    { clock: () => new Date(), runtime, vms: inventory },
  );
  await health.refreshNow();
  h = await startHarness({ hypervisor: hv, runtime, health });
  cookie = (await signIn(h, "operator@example.internal")).cookie ?? "";
});
afterAll(async () => {
  await h.close();
});

describe("GET /api/inbox with a health service", () => {
  it("lists the down check under Cannot wait and the silent one under This week", async () => {
    const res = await h.app.request("/api/inbox", {
      headers: { cookie: `ip_session=${cookie}`, origin: ORIGIN },
    });
    expect(res.status).toBe(200);
    const list = inboxListSchema.parse(await res.json());
    const items = list.groups.flatMap((g) => g.items.map((i) => ({ ...i, group: g.group })));
    const down = items.find((i) => i.id === "check.down:demo-checks:demo_cache");
    expect(down?.group).toBe("cannot-wait");
    expect(down?.pill).toEqual({ family: "Check", state: "down" });
    // "cache" is not a stack of the demo host, so the check lands on the host, which is VM 9001.
    expect(down?.action.href).toBe("/estate/vms/9001/health");
    const silent = items.find((i) => i.id === "check.silent:demo-checks:demo_scratch");
    expect(silent?.group).toBe("this-week");
    expect(silent?.action.href).toBe("/estate/reports/health#demo-checks%3Ademo_scratch");
    // An up or flapping check is not an item.
    expect(items.some((i) => i.id === "check.down:demo-checks:demo_shop")).toBe(false);
    expect(items.some((i) => i.id === "check.down:demo-checks:demo_metrics")).toBe(false);
  });
});
