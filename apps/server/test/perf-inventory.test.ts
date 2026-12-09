// SC-001: a signed-in operator sees 100 VMs across 5 nodes in under 3 seconds,
// over the UI API and over the MCP list_vms tool.
import { createFakeHypervisor, type FakeSeed } from "@infra-plane/hypervisor-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const NODES = 5;
const VMS = 100;
const BUDGET_MS = 3000;

const seed = (): FakeSeed => ({
  nodes: Array.from({ length: NODES }, (_, i) => ({ name: `node-${i + 1}`, status: "online" })),
  vms: Array.from({ length: VMS }, (_, i) => ({
    vmid: 1000 + i,
    name: `demo-vm-${String(i + 1).padStart(3, "0")}`,
    node: `node-${(i % NODES) + 1}`,
    status: i % 4 === 0 ? ("stopped" as const) : ("running" as const),
    cpuCount: 2,
    memoryMax: 2 * 1024 ** 3,
    diskMax: 20 * 1024 ** 3,
  })),
});

let h: Harness;
beforeAll(async () => {
  h = await startHarness({ hypervisor: createFakeHypervisor({ seed: seed() }) });
});
afterAll(async () => {
  await h.close();
});

interface InventoryBody {
  nodes: { name: string }[];
  vms: { vmid: number }[];
}

describe("SC-001: inventory at 100 VMs on 5 nodes", () => {
  it("serves the inventory API in under 3 seconds", async () => {
    const r = await signIn(h, "operator@example.internal");
    if (!r.cookie) throw new Error("no session cookie");
    const started = performance.now();
    const res = await h.app.request("/api/inventory", {
      headers: { cookie: `ip_session=${r.cookie}`, origin: ORIGIN },
    });
    const body = (await res.json()) as InventoryBody;
    const elapsed = performance.now() - started;
    expect(res.status).toBe(200);
    expect(body.nodes).toHaveLength(NODES);
    expect(body.vms).toHaveLength(VMS);
    expect(elapsed).toBeLessThan(BUDGET_MS);
  });

  it("serves the MCP list_vms tool in under 3 seconds", async () => {
    const r = await signIn(h, "operator@example.internal");
    if (!r.cookie) throw new Error("no session cookie");
    const ctx = await h.app.request("/__test/web-context", {
      headers: { cookie: `ip_session=${r.cookie}` },
    });
    const csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
    const created = await h.app.request("/api/agent-keys", {
      method: "POST",
      headers: {
        cookie: `ip_session=${r.cookie}`,
        origin: ORIGIN,
        "x-csrf-token": csrf,
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "perf-agent" }),
    });
    const { secret } = (await created.json()) as { secret: string };

    const started = performance.now();
    const res = await h.app.request("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "list_vms", arguments: {} },
      }),
    });
    const out = (await res.json()) as { result?: { structuredContent?: InventoryBody } };
    const elapsed = performance.now() - started;
    expect(out.result?.structuredContent?.vms).toHaveLength(VMS);
    expect(elapsed).toBeLessThan(BUDGET_MS);
  });
});
