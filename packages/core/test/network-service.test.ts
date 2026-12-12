// Spec 074 T007: the network service: row states, the plan basis, the hashes, the managed set,
// the apply with read-back and the stored sync record.
import { describe, expect, it } from "vitest";
import { createNetworkService, type NetworkService } from "../src/app/network/service.js";
import { isGateError } from "../src/domain/plan.js";
import type { StoredRecord } from "../src/ports/record-store.js";
import { createMiniStore, type MiniStore } from "./support/mini-store.js";
import { type StubDns, type StubProxy, stubDns, stubProxy } from "./support/stub-network.js";

const DECL = `
routes:
  - { name: shop, proxy: edge, hosts: [shop.example.internal], target: "http://192.0.2.20:8080" }
  - { name: wiki, proxy: edge, hosts: [wiki.example.internal], target: "service:wiki", port: 3000 }
  - { name: lost, proxy: edge, hosts: [lost.example.internal], target: "service:ghost", port: 1 }
records:
  - { name: shop.example.internal, dns: lan, type: A, value: 192.0.2.30 }
  - { name: wiki.example.internal, dns: lan, type: A, value: 192.0.2.30 }
  - { name: web.example.internal, dns: lan, type: CNAME, value: shop.example.internal }
`;

const NOW = new Date("2026-01-01T00:00:00.000Z");

interface Rig {
  svc: NetworkService;
  proxy: StubProxy;
  dns: StubDns;
  store: MiniStore;
  decl: { text: string };
}

const rig = (
  over: { live?: Record<string, string>; records?: Parameters<typeof stubDns>[1] } = {},
): Rig => {
  const store = createMiniStore();
  const proxy = stubProxy("edge", over.live ?? {});
  const dns = stubDns("lan", over.records ?? []);
  const decl = { text: DECL };
  const svc = createNetworkService({
    store,
    clock: () => NOW,
    proxies: [{ port: proxy, service: "traefik" }],
    dns: [{ port: dns, service: "pihole" }],
    declarations: async () => ({ text: decl.text, file: "network.yml", revision: "r1" }),
    resolver: {
      placementHost: async (s) => (s === "wiki" ? "docker-example-01" : null),
      addressOf: () => "192.0.2.21",
    },
  });
  return { svc, proxy, dns, store, decl };
};

const states = (rows: readonly { name: string; state: string }[]) =>
  Object.fromEntries(rows.map((r) => [r.name, r.state]));

describe("routes rows", () => {
  it("shows in-sync, changed, missing, unresolved and extra", async () => {
    const r0 = rig();
    const wanted = r0.proxy.render([
      {
        name: "shop",
        hosts: ["shop.example.internal"],
        path: null,
        target: "http://192.0.2.20:8080",
        entryPoints: [],
        middlewares: [],
        tls: false,
      },
    ])[0];
    const r = rig({ live: { shop: `${wanted?.content}x`, legacy: "old\n" } });
    const out = await r.svc.routes();
    expect(states(out.rows)).toEqual({
      legacy: "extra",
      lost: "unresolved",
      shop: "changed",
      wiki: "missing",
    });
    expect(out.rows.find((x) => x.name === "lost")?.detail).toMatch(/no host placement/);
    expect(out.sources[0]).toMatchObject({
      instance: "edge",
      ok: true,
      errorWord: null,
      revision: "r1",
      service: "traefik",
    });
    const same = rig({ live: { shop: wanted?.content ?? "" } });
    expect(states((await same.svc.routes()).rows).shop).toBe("in-sync");
  });

  it("names a failing source with its word and shows rows unknown", async () => {
    const r = rig();
    r.proxy.failList = "unreachable";
    const out = await r.svc.routes();
    expect(out.sources[0]).toMatchObject({ ok: false, errorWord: "unreachable" });
    expect(states(out.rows)).toEqual({ lost: "unknown", shop: "unknown", wiki: "unknown" });
  });

  it("names a bad declarations file as unparseable", async () => {
    const r = rig();
    r.decl.text = "routes: [";
    expect((await r.svc.routes()).sources[0]).toMatchObject({
      ok: false,
      errorWord: "unparseable",
    });
  });

  it("refuses an unknown instance", async () => {
    await expect(rig().svc.routes("nope")).rejects.toMatchObject({
      code: "network.unknown_instance",
    });
  });
});

describe("route basis and sync", () => {
  it("plans add, change and remove with a unified diff and stable hashes", async () => {
    const r = rig({ live: { shop: "stale\n", legacy: "old\n" } });
    const b = await r.svc.routeBasis("edge");
    expect(b.planned.map((p) => `${p.item}:${p.op}`)).toEqual([
      "legacy:remove",
      "shop:change",
      "wiki:add",
    ]);
    expect(b.previewText).toContain("ip-shop.yml");
    expect(b.previewText).toContain("-stale");
    expect(b.affectedServices).toEqual(["wiki"]);
    expect(b.revision).toBe("r1");
    const again = await r.svc.routeBasis("edge");
    expect([again.liveHash, again.desiredHash]).toEqual([b.liveHash, b.desiredHash]);
    r.proxy.files.set("extra2", "z\n");
    expect((await r.svc.routeBasis("edge")).liveHash).not.toBe(b.liveHash);
  });

  it("refuses routes.up_to_date when nothing differs", async () => {
    const r = rig();
    r.decl.text = "routes: []";
    const err = await r.svc.routeBasis("edge").catch((e: unknown) => e);
    expect(isGateError(err) && err.code).toBe("routes.up_to_date");
    expect((await r.svc.routeBasis("edge", true)).planned).toEqual([]);
  });

  it("applies the previewed items, reads back and stores a sync record", async () => {
    const r = rig({ live: { shop: "stale\n", legacy: "old\n" } });
    const b = await r.svc.routeBasis("edge");
    const out = await r.svc.runSync({
      planId: "p1",
      role: "proxy",
      instance: "edge",
      planned: b.planned,
      deadline: new Date(Date.now() + 5000),
    });
    expect(out.outcome).toBe("succeeded");
    expect([...r.proxy.files.keys()].sort()).toEqual(["shop", "wiki"]);
    const hist = await r.svc.history();
    expect(hist[0]).toMatchObject({
      planId: "p1",
      action: "route.sync",
      instance: "edge",
      outcome: "succeeded",
      revision: "r1",
    });
    expect(hist[0]?.changes.every((c) => c.ok)).toBe(true);
    expect(
      (await r.svc.routes()).rows
        .filter((x) => x.state !== "unresolved")
        .every((x) => x.state === "in-sync"),
    ).toBe(true);
  });

  it("reports a partial failure per item and a mismatch after a silent drop", async () => {
    const r = rig({ live: { shop: "stale\n" } });
    const b = await r.svc.routeBasis("edge");
    r.proxy.failItems.set("wiki", "refused");
    const out = await r.svc.runSync({
      planId: "p1",
      role: "proxy",
      instance: "edge",
      planned: b.planned,
      deadline: new Date(Date.now() + 5000),
    });
    expect(out.outcome).toBe("failed");
    expect(out.changes.find((c) => c.item === "wiki")).toMatchObject({
      ok: false,
      errorWord: "refused",
    });
    expect(out.changes.find((c) => c.item === "shop")?.ok).toBe(true);
    expect(out.message).toContain("wiki (refused)");

    const r2 = rig({ live: { shop: "stale\n" } });
    const b2 = await r2.svc.routeBasis("edge");
    r2.proxy.dropWrites = true;
    const out2 = await r2.svc.runSync({
      planId: "p2",
      role: "proxy",
      instance: "edge",
      planned: b2.planned,
      deadline: new Date(Date.now() + 5000),
    });
    expect(out2.outcome).toBe("failed");
    expect(out2.message).toMatch(/still differ/);
  });

  it("writes nothing when the changes no longer match the preview", async () => {
    const r = rig({ live: { shop: "stale\n" } });
    const b = await r.svc.routeBasis("edge");
    r.decl.text = DECL.replace("192.0.2.20", "192.0.2.99");
    const out = await r.svc.runSync({
      planId: "p1",
      role: "proxy",
      instance: "edge",
      planned: b.planned,
      deadline: new Date(Date.now() + 5000),
    });
    expect(out.outcome).toBe("failed");
    expect(r.proxy.applied).toEqual([]);
    expect(out.changes.every((c) => c.errorWord === "conflict")).toBe(true);
  });
});

describe("records", () => {
  it("shows missing, in-sync, conflict, extra and unmanaged, and refuses to plan a conflict", async () => {
    const r = rig({
      records: [
        { name: "shop.example.internal", type: "A", value: "192.0.2.31" },
        { name: "printer.example.internal", type: "A", value: "192.0.2.77" },
      ],
    });
    const out = await r.svc.records();
    expect(Object.fromEntries(out.rows.map((x) => [`${x.name} ${x.type}`, x.state]))).toEqual({
      "printer.example.internal A": "unmanaged",
      "shop.example.internal A": "conflict",
      "web.example.internal CNAME": "missing",
      "wiki.example.internal A": "missing",
    });
    const err = await r.svc.recordBasis("lan").catch((e: unknown) => e);
    expect(isGateError(err) && err.code).toBe("precheck-failed");
    expect((err as Error).message).toContain("adopt: true");
  });

  it("adopts a conflicting record when the declaration says so, then tracks it as managed", async () => {
    const r = rig({ records: [{ name: "shop.example.internal", type: "A", value: "192.0.2.31" }] });
    r.decl.text = DECL.replace(
      "type: A, value: 192.0.2.30 }\n  - { name: wiki",
      "type: A, value: 192.0.2.30, adopt: true }\n  - { name: wiki",
    );
    const b = await r.svc.recordBasis("lan");
    expect(b.planned.map((p) => `${p.item}:${p.op}`)).toEqual([
      "shop.example.internal A:change",
      "web.example.internal CNAME:add",
      "wiki.example.internal A:add",
    ]);
    expect(b.previewText.split("\n")[0]).toBe(
      "change\tshop.example.internal\tA\t192.0.2.31\t192.0.2.30",
    );
    const out = await r.svc.runSync({
      planId: "p1",
      role: "dns",
      instance: "lan",
      planned: b.planned,
      deadline: new Date(Date.now() + 5000),
    });
    expect(out.outcome).toBe("succeeded");
    expect(r.dns.applied[0]?.[0]).toMatchObject({
      op: "change",
      adopt: true,
      previous: "192.0.2.31",
    });
    expect([...r.svc.managedKeys("lan")].sort()).toEqual([
      "shop.example.internal A",
      "web.example.internal CNAME",
      "wiki.example.internal A",
    ]);
    const persisted = await r.store.get<StoredRecord & { names: string[] }>(
      "dns-managed",
      "urn:infra-plane:dns-managed:lan",
    );
    expect(persisted?.names).toHaveLength(3);
  });

  it("removes only managed records that are no longer declared, and never an unmanaged one", async () => {
    const r = rig({
      records: [
        { name: "old.example.internal", type: "A", value: "192.0.2.5" },
        { name: "printer.example.internal", type: "A", value: "192.0.2.77" },
      ],
    });
    const first = await r.svc.recordBasis("lan");
    await r.svc.runSync({
      planId: "p0",
      role: "dns",
      instance: "lan",
      planned: first.planned,
      deadline: new Date(Date.now() + 5000),
    });
    r.decl.text = DECL.replace(
      "  - { name: wiki.example.internal, dns: lan, type: A, value: 192.0.2.30 }\n",
      "",
    );
    const b = await r.svc.recordBasis("lan");
    expect(b.planned.map((p) => `${p.item}:${p.op}`)).toEqual(["wiki.example.internal A:remove"]);
    expect(b.planned.some((p) => p.item.startsWith("printer"))).toBe(false);
    expect(b.previewText).toBe("remove\twiki.example.internal\tA\t192.0.2.30\t");
  });

  it("refuses dns.up_to_date when in sync and names an unreadable server", async () => {
    const r = rig({ records: [] });
    r.decl.text = "records: []";
    const err = await r.svc.recordBasis("lan").catch((e: unknown) => e);
    expect(isGateError(err) && err.code).toBe("dns.up_to_date");
    r.dns.failList = "auth";
    expect((await r.svc.records()).sources[0]).toMatchObject({ ok: false, errorWord: "auth" });
    const e2 = await r.svc.recordBasis("lan").catch((e: unknown) => e);
    expect(isGateError(e2) && e2.code).toBe("unreachable");
  });
});

describe("drift", () => {
  it("lists each instance with a changed, missing or extra row and skips unreadable ones", async () => {
    const r = rig({ live: { legacy: "x\n" } });
    const d = await r.svc.drift();
    expect(d.map((x) => [x.instance, x.kind, x.missing, x.extra])).toEqual([
      ["edge", "proxy", 2, 1],
      ["lan", "dns", 3, 0],
    ]);
    r.proxy.failList = "timeout";
    expect((await r.svc.drift()).map((x) => x.instance)).toEqual(["lan"]);
  });
});
