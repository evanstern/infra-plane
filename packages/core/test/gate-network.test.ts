// Spec 074 T008: the `network` action family: plan with a diff or table preview, fingerprint and
// drift, operator-only apply, blast radius, per-item results and the read-back.
import type { BlastRadiusView } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createNetworkService, type NetworkService } from "../src/app/network/service.js";
import { createNetworkEventSource } from "../src/app/timeline-network.js";
import { isGateError, isNetworkTarget } from "../src/domain/plan.js";
import { agentCaller, type Harness, makeHarness, opCaller, operator } from "./support/harness.js";
import { createMiniStore } from "./support/mini-store.js";
import { type StubDns, type StubProxy, stubDns, stubProxy } from "./support/stub-network.js";

const DECL = `
routes:
  - { name: shop, proxy: edge, hosts: [shop.example.internal], target: "service:shop", port: 8080 }
  - { name: wiki, proxy: edge, hosts: [wiki.example.internal], target: "http://192.0.2.21:3000" }
records:
  - { name: shop.example.internal, dns: lan, type: A, value: 192.0.2.30 }
  - { name: wiki.example.internal, dns: lan, type: A, value: 192.0.2.30 }
`;

const radius = (target: string): BlastRadiusView => ({
  target: target as BlastRadiusView["target"],
  effect: "unavailable",
  entries: [
    {
      key: `service:needs-${target.slice("service:".length)}` as never,
      name: `needs-${target}`,
      kind: "service",
      hop: 1,
      relation: "depends-on",
      sentence: "Affected.",
    } as never,
  ],
  untouched: 3,
  truncated: false,
  complete: true,
  missing: [],
  computedAt: "2026-01-01T00:00:00.000Z",
});

interface Rig {
  h: Harness;
  proxy: StubProxy;
  dns: StubDns;
  net: NetworkService;
  decl: { text: string };
}

const setup = (over: { withNetwork?: boolean; live?: Record<string, string> } = {}): Rig => {
  const proxy = stubProxy("edge", over.live ?? {});
  const dns = stubDns("lan");
  const decl = { text: DECL };
  const net = createNetworkService({
    store: createMiniStore(),
    clock: () => new Date("2026-01-01T00:00:00.000Z"),
    proxies: [{ port: proxy, service: "traefik" }],
    dns: [{ port: dns, service: "pihole" }],
    declarations: async () => ({ text: decl.text, file: "network.yml", revision: "r1" }),
    resolver: { placementHost: async () => "docker-example-01", addressOf: () => "192.0.2.20" },
  });
  const h = makeHarness({
    ...(over.withNetwork === false ? {} : { network: { network: net } }),
    blastRadius: async (entity) => radius(entity),
  });
  return { h, proxy, dns, net, decl };
};

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    if (isGateError(e)) return e.code;
    throw e;
  }
  return "no error";
};

const planRoutes = (h: Harness, caller = opCaller) =>
  h.gate.planChange(caller, { action: "route.sync", params: { proxy: "edge" } });
const planDns = (h: Harness, caller = opCaller) =>
  h.gate.planChange(caller, { action: "dns.sync", params: { dns: "lan" } });
const approve = async (h: Harness, p: { id: string; version: number }) =>
  h.gate.approve(operator, "Op", p.id, p.version);

describe("route.sync plan", () => {
  it("makes a plan with a network target, a diff preview, a fingerprint and a blast radius", async () => {
    const { h, proxy } = setup({ live: { shop: "stale\n" } });
    const p = await planRoutes(h);
    expect(p.status).toBe("pending");
    expect(isNetworkTarget(p.target)).toBe(true);
    expect(p.target).toEqual({
      kind: "network",
      role: "proxy",
      instance: "edge",
      name: "edge",
      revision: "r1",
      vmid: null,
    });
    expect(p.params).toEqual({ proxy: "edge" });
    expect(p.vmid).toBeNull();
    expect(p.destructive).toBe(false);
    expect(p.steps).toHaveLength(1);
    expect(p.steps[0]).toMatchObject({ kind: "route.sync", status: "pending" });
    expect(p.steps[0]?.params).toMatchObject({
      instance: "edge",
      revision: "r1",
      items: [
        { item: "shop", op: "change" },
        { item: "wiki", op: "add" },
      ],
    });
    expect(p.fingerprint).toMatchObject({ instance: "edge", role: "proxy", targetCounter: 0 });
    expect(p.previews).toHaveLength(1);
    expect(p.previews?.[0]).toMatchObject({ kind: "route-diff", ok: true, truncated: false });
    expect(p.previews?.[0]?.text).toContain("--- ");
    expect(p.previews?.[0]?.text).toContain("-stale");
    for (const w of ["edge", "1 to add", "1 to change", "0 to remove"])
      expect(p.expectedResult).toContain(w);
    expect(p.blastRadius?.target).toBe("service:shop");
    expect(p.blastRadius?.entries).toHaveLength(1);
    expect(proxy.applied).toEqual([]);
  });

  it("lets an agent plan, refuses an up-to-date instance and an unknown one", async () => {
    const a = setup({ live: {} });
    expect((await planRoutes(a.h, agentCaller)).status).toBe("pending");
    const b = setup();
    b.decl.text = "routes: []";
    expect(await codeOf(planRoutes(b.h))).toBe("routes.up_to_date");
    expect(
      await codeOf(
        b.h.gate.planChange(opCaller, { action: "route.sync", params: { proxy: "nope" } }),
      ),
    ).toBe("network.unknown_instance");
    expect(await codeOf(b.h.gate.planChange(opCaller, { action: "route.sync" }))).toBe("bad-input");
    expect(
      await codeOf(
        b.h.gate.planChange(opCaller, { action: "route.sync", vmid: 1, params: { proxy: "edge" } }),
      ),
    ).toBe("bad-input");
  });

  it("names an unreadable proxy as unreachable, and an unconfigured network as unsupported", async () => {
    const a = setup();
    a.proxy.failList = "timeout";
    expect(await codeOf(planRoutes(a.h))).toBe("unreachable");
    expect(await codeOf(planRoutes(setup({ withNetwork: false }).h))).toBe("unsupported");
  });
});

describe("route.sync apply", () => {
  it("lets only an operator apply", async () => {
    const { h } = setup();
    const p = await approve(h, await planRoutes(h, agentCaller));
    expect(await codeOf(h.gate.applyChange(agentCaller, p.id))).toBe("not-operator");
  });

  it("writes exactly the previewed items, reads back, bumps the counter and stores a record", async () => {
    const { h, proxy, net } = setup({ live: { shop: "stale\n", legacy: "old\n" } });
    const p = await approve(h, await planRoutes(h));
    const done = await h.gate.applyChange(opCaller, p.id);
    expect(done.status).toBe("applied");
    expect(done.outcome).toBe("succeeded");
    expect(done.steps[0]).toMatchObject({ status: "succeeded", taskRef: "network:proxy:edge" });
    expect([...proxy.files.keys()].sort()).toEqual(["shop", "wiki"]);
    expect(proxy.applied).toHaveLength(1);
    expect(proxy.applied[0]?.map((c) => `${c.name}:${c.op}`)).toEqual([
      "legacy:remove",
      "shop:change",
      "wiki:add",
    ]);
    const log = await h.gate.taskLog(p.id);
    expect(log.lines).toHaveLength(1);
    const audit = await h.auditEntries();
    expect(audit.map((x) => x.tool)).toEqual(["apply_change.intent", "apply_change.outcome"]);
    expect(audit[1]?.target).toMatchObject({ kind: "network", instance: "edge" });
    const hist = await net.history();
    expect(hist).toHaveLength(1);
    expect(hist[0]).toMatchObject({ planId: p.id, outcome: "succeeded" });
    const events = (await createNetworkEventSource(net).list({ limit: 10 })).events;
    expect(events[0]).toMatchObject({
      kind: "network.synced",
      entity: "service:traefik",
      outcome: "ok",
    });
  });

  it("refuses with drift, and marks the plan invalid, when the live state changed since the plan", async () => {
    const { h, proxy } = setup({ live: { shop: "stale\n" } });
    const p = await approve(h, await planRoutes(h));
    proxy.files.set("hand-edited", "x\n");
    expect(await codeOf(h.gate.applyChange(opCaller, p.id))).toBe("drift");
    expect((await h.gate.getPlan(p.id)).status).toBe("invalid");
    expect(proxy.applied).toEqual([]);
  });

  it("refuses with drift when the declarations changed since the plan", async () => {
    const { h, decl } = setup();
    const p = await approve(h, await planRoutes(h));
    decl.text = DECL.replace("192.0.2.21", "192.0.2.99");
    expect(await codeOf(h.gate.applyChange(opCaller, p.id))).toBe("drift");
  });

  it("ends failed and lists the items that were not written; the others stay written", async () => {
    const { h, proxy, net } = setup();
    proxy.failItems.set("wiki", "refused");
    const p = await approve(h, await planRoutes(h));
    const done = await h.gate.applyChange(opCaller, p.id);
    expect(done.outcome).toBe("failed");
    expect(done.steps[0]?.status).toBe("failed");
    expect(done.steps[0]?.message).toContain("wiki (refused)");
    expect([...proxy.files.keys()]).toEqual(["shop"]);
    const hist = await net.history();
    expect(hist[0]?.changes.map((c) => [c.item, c.ok, c.errorWord])).toEqual([
      ["shop", true, null],
      ["wiki", false, "refused"],
    ]);
    const events = (await createNetworkEventSource(net).list({ limit: 10 })).events;
    expect(events[0]).toMatchObject({ kind: "network.sync-failed", outcome: "failed" });
  });

  it("ends failed with the mismatch when the proxy accepts a write but does not hold it", async () => {
    const { h, proxy } = setup();
    proxy.dropWrites = true;
    const p = await approve(h, await planRoutes(h));
    const done = await h.gate.applyChange(opCaller, p.id);
    expect(done.outcome).toBe("failed");
    expect(done.steps[0]?.message).toMatch(/still differ/);
  });
});

describe("dns.sync", () => {
  it("plans a record table, applies it, and leaves an unmanaged record alone", async () => {
    const { h, dns, net } = setup();
    dns.zone.set("printer.example.internal A", {
      name: "printer.example.internal",
      type: "A",
      value: "192.0.2.77",
    });
    const p = await planDns(h);
    expect(p.target).toMatchObject({ kind: "network", role: "dns", instance: "lan" });
    expect(p.params).toEqual({ dns: "lan" });
    expect(p.previews?.[0]).toMatchObject({ kind: "record-table", ok: true });
    expect(p.previews?.[0]?.text).toBe(
      "add\tshop.example.internal\tA\t\t192.0.2.30\nadd\twiki.example.internal\tA\t\t192.0.2.30",
    );
    const a = await approve(h, p);
    const done = await h.gate.applyChange(opCaller, a.id);
    expect(done.outcome).toBe("succeeded");
    expect(dns.zone.get("printer.example.internal A")?.value).toBe("192.0.2.77");
    expect(dns.zone.size).toBe(3);
    expect(net.managedKeys("lan")).toHaveLength(2);
    expect(await codeOf(planDns(h))).toBe("dns.up_to_date");
  });

  it("refuses a name that exists unmanaged unless the declaration adopts it", async () => {
    const { h, dns, decl } = setup();
    dns.zone.set("shop.example.internal A", {
      name: "shop.example.internal",
      type: "A",
      value: "192.0.2.31",
    });
    expect(await codeOf(planDns(h))).toBe("precheck-failed");
    decl.text = DECL.replace(
      "value: 192.0.2.30 }\n  - { name: wiki",
      "value: 192.0.2.30, adopt: true }\n  - { name: wiki",
    );
    const p = await approve(h, await planDns(h));
    expect((await h.gate.applyChange(opCaller, p.id)).outcome).toBe("succeeded");
    expect(dns.zone.get("shop.example.internal A")?.value).toBe("192.0.2.30");
  });

  it("lets only an operator apply a DNS sync", async () => {
    const { h } = setup();
    const p = await approve(h, await planDns(h, agentCaller));
    expect(await codeOf(h.gate.applyChange(agentCaller, p.id))).toBe("not-operator");
  });
});
