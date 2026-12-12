// Spec 074 T009: list_routes and list_dns_records, the network.out-of-sync Inbox kind, the
// network.read job kind, and the plan-pending item of a network plan.
import { describe, expect, it } from "vitest";
import { networkOutOfSync } from "../src/app/inbox/kinds/network-out-of-sync.js";
import { planPending } from "../src/app/inbox/kinds/plan-pending.js";
import { createNetworkReadJob } from "../src/app/network/job.js";
import {
  createNetworkService,
  type InstanceDrift,
  type NetworkService,
} from "../src/app/network/service.js";
import {
  invokeOperation,
  type OperationServices,
  operationRegistry,
} from "../src/app/operations/index.js";
import {
  DEFAULT_AGENT_TOOL_SET,
  INVESTIGATOR_TOOL_SET,
  portFeatures,
  resolveToolSet,
} from "../src/app/operations/tool-sets.js";
import { createJobRegistry, JOB_KINDS, type JobContext } from "../src/app/scheduler/jobs.js";
import { agentCaller, makeHarness } from "./support/harness.js";
import { ctxOf, NOW } from "./support/inbox-fixtures.js";
import { createMiniStore } from "./support/mini-store.js";
import { stubDns, stubProxy } from "./support/stub-network.js";

const DECL = `
routes:
  - { name: shop, proxy: edge, hosts: [shop.example.internal], target: "http://192.0.2.20:8080" }
records:
  - { name: shop.example.internal, dns: lan, type: A, value: 192.0.2.30 }
`;

const net = (): NetworkService =>
  createNetworkService({
    store: createMiniStore(),
    clock: () => NOW,
    proxies: [{ port: stubProxy("edge"), service: "traefik" }],
    dns: [{ port: stubDns("lan"), service: null }],
    declarations: async () => ({ text: DECL, file: "network.yml", revision: "r1" }),
    resolver: { placementHost: async () => null, addressOf: () => null },
  });

const services = (network?: NetworkService) =>
  ({
    audit: { record: async (i: unknown) => i },
    ...(network ? { network } : {}),
  }) as unknown as OperationServices;

const call = (id: string, args: unknown, network?: NetworkService) =>
  invokeOperation(operationRegistry, id, args, {
    services: services(network),
    actor: { kind: "agent", keyId: "k" } as never,
    surface: "mcp",
  });

describe("list_routes and list_dns_records", () => {
  it("are read operations offered to the default agent set only when a network is configured", () => {
    for (const id of ["list_routes", "list_dns_records"]) {
      const op = operationRegistry.get(id);
      expect(op?.effect).toBe("read");
      expect(op?.requires).toEqual({ port: "network", feature: "configured" });
      expect(DEFAULT_AGENT_TOOL_SET.operations).toContain(id);
      expect(INVESTIGATOR_TOOL_SET.operations).toContain(id);
    }
    const hv = { capabilities: () => ({ taskLog: true }) } as never;
    const ids = (f: ReturnType<typeof portFeatures>) =>
      resolveToolSet(operationRegistry, DEFAULT_AGENT_TOOL_SET, f).map((o) => o.id);
    expect(ids(portFeatures({ hypervisor: hv }))).not.toContain("list_routes");
    const on = ids(portFeatures({ hypervisor: hv, network: {} as never }));
    expect(on).toContain("list_routes");
    expect(on).toContain("list_dns_records");
  });

  it("answer rows and sources, and keep one instance", async () => {
    const n = net();
    const r = await call("list_routes", {}, n);
    if (r.kind !== "ok") throw new Error(`expected ok, got ${JSON.stringify(r)}`);
    const v = r.value as {
      rows: { name: string; state: string }[];
      sources: { instance: string; ok: boolean }[];
    };
    expect(v.rows).toMatchObject([{ name: "shop", state: "missing" }]);
    expect(v.sources).toMatchObject([{ instance: "edge", ok: true }]);
    const d = await call("list_dns_records", { dns: "lan" }, n);
    if (d.kind !== "ok") throw new Error(`expected ok, got ${d.kind}`);
    expect((d.value as { rows: { state: string }[] }).rows).toMatchObject([{ state: "missing" }]);
    const bad = await call("list_routes", { proxy: "nope" }, n);
    expect(bad.kind).toBe("refused");
  });

  it("refuses when no network is configured", async () => {
    expect((await call("list_routes", {})).kind).toBe("refused");
  });
});

describe("plan_change for the network actions", () => {
  it("is described, takes params and nothing else, and an agent can plan one", async () => {
    const op = operationRegistry.get("plan_change");
    expect(op?.description).toMatch(/route\.sync/);
    expect(op?.description).toMatch(/dns\.sync/);
    const proxy = stubProxy("edge");
    const n = createNetworkService({
      store: createMiniStore(),
      clock: () => NOW,
      proxies: [{ port: proxy, service: null }],
      dns: [{ port: stubDns("lan"), service: null }],
      declarations: async () => ({ text: DECL, file: "network.yml", revision: "r1" }),
      resolver: { placementHost: async () => null, addressOf: () => null },
    });
    const h = makeHarness({ network: { network: n } });
    const r = await invokeOperation(
      operationRegistry,
      "plan_change",
      { action: "route.sync", params: { proxy: "edge" } },
      {
        services: { ...services(n), gate: h.gate } as never,
        actor: agentCaller.actor,
        surface: "mcp",
      },
    );
    if (r.kind !== "ok") throw new Error(`expected ok, got ${JSON.stringify(r)}`);
    expect(r.value).toMatchObject({ action: "route.sync", status: "pending" });
    const bad = await invokeOperation(
      operationRegistry,
      "plan_change",
      { action: "route.sync", vmid: 1, params: { proxy: "edge" } },
      {
        services: { ...services(n), gate: h.gate } as never,
        actor: agentCaller.actor,
        surface: "mcp",
      },
    );
    expect(bad.kind).not.toBe("ok");

    const pending = await h.gate.listPlans({ status: "pending" }, { limit: 10 });
    const items = await planPending.collect(
      ctxOf({ pendingPlans: pending.items, now: new Date(pending.items[0]?.createdAt ?? NOW) }),
    );
    expect(items[0]).toMatchObject({ entity: { kind: "network", id: "edge" } });
  });
});

describe("network.out-of-sync", () => {
  it("is a this-week kind that raises one item per instance with the counts as evidence", async () => {
    expect(networkOutOfSync.group).toBe("this-week");
    expect(await networkOutOfSync.collect(ctxOf())).toEqual([]);
    const drift = await net().drift();
    const items = await networkOutOfSync.collect(ctxOf({ networkDrift: drift }));
    expect(items.map((i) => i.id)).toEqual(["network.out-of-sync:edge", "network.out-of-sync:lan"]);
    expect(items[0]).toMatchObject({
      kind: "network.out-of-sync",
      group: "this-week",
      title: "The routes of edge differ from the repository",
      pill: { family: "Drift", state: "drifted" },
      entity: { kind: "service", id: "traefik" },
      action: { href: "/estate/services/traefik/routes" },
    });
    expect(items[0]?.evidence[0]?.fact).toBe("edge: 1 missing");
    expect(items[1]).toMatchObject({
      entity: { kind: "network", id: "lan" },
      action: { href: "/estate/services" },
    });
    // The fingerprint moves when the facts do.
    const again = await networkOutOfSync.collect(
      ctxOf({ networkDrift: [{ ...(drift[0] as InstanceDrift), missing: 2 }] }),
    );
    expect(again[0]?.fingerprint).not.toBe(items[0]?.fingerprint);
  });
});

describe("network.read job kind", () => {
  const ctx = (): JobContext => ({
    now: NOW,
    deadline: new Date(NOW.getTime() + 60_000),
    signal: new AbortController().signal,
    clock: () => NOW,
    sources: [],
  });

  it("is a read job that registers into the registry and reports the out-of-sync instances", async () => {
    const job = createNetworkReadJob(net());
    expect(job.id).toBe("network.read");
    expect(job.effect).toBe("read");
    const reg = createJobRegistry({ kinds: [...JOB_KINDS, job], sources: [] });
    expect(reg.get("network.read")?.title).toBe("Read proxy routes and DNS records");
    expect(JOB_KINDS.map((k) => k.id)).not.toContain("network.read");
    const r = await job.run(ctx(), {});
    expect(r).toMatchObject({ outcome: "succeeded", summary: "2 instances read, 2 out of sync" });
    expect(r.rows).toMatchObject([
      { instance: "edge", kind: "proxy", missing: 1 },
      { instance: "lan", kind: "dns" },
    ]);
    expect(job.input.safeParse({ extra: 1 }).success).toBe(false);
  });
});
