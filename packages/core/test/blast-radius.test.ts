// T004: blast radius per FR-003, FR-004 and research R4 on fixture graphs.
import type { DependencyEdge, DependencyEntity, DependencyGraphView } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { blastEffectOf, blastRadiusOf, relationSentence } from "../src/index.js";

const NOW = new Date("2026-12-12T10:00:00.000Z");

const ent = (key: string, name?: string): DependencyEntity =>
  ({
    key,
    kind: key.slice(0, key.indexOf(":")),
    name: name ?? key.slice(key.indexOf(":") + 1),
  }) as DependencyEntity;
const edge = (
  from: string,
  to: string,
  relation: DependencyEdge["relation"],
  via: string | null = null,
  origin: DependencyEdge["origin"] = "discovered",
): DependencyEdge => ({ from, to, relation, origin, via }) as DependencyEdge;

const VM = "vm:9001";
const HOST = "host:docker-example-01";
const SHOP = "stack:docker-example-01/shop";
const PROXY = "stack:docker-example-01/proxy";
const OTHER = "stack:docker-example-01/other";
const W = "workload:docker-example-01/web";

const graph = (over: Partial<DependencyGraphView> = {}): DependencyGraphView => ({
  entities: [
    ent("node:pve-example"),
    ent(VM, "web-vm"),
    ent(HOST, "docker-example-01"),
    ent(SHOP, "shop"),
    ent(PROXY, "proxy"),
    ent(OTHER, "other"),
    ent(W, "web-1"),
    ent("service:shop", "The shop"),
    ent("service:proxy"),
    ent("service:blog"),
    ent("vm:9002", "db-vm"),
  ],
  edges: [
    edge(VM, "node:pve-example", "runs-on"),
    edge("vm:9002", "node:pve-example", "runs-on"),
    edge(HOST, VM, "runs-on"),
    edge(SHOP, HOST, "runs-on"),
    edge(PROXY, HOST, "runs-on"),
    edge(OTHER, HOST, "runs-on"),
    edge(W, SHOP, "runs-on"),
    edge("service:shop", SHOP, "placed-on", null, "declared"),
    edge("service:proxy", PROXY, "placed-on", null, "declared"),
    edge("service:proxy", "service:shop", "depends-on", "routes to", "declared"),
    edge("service:blog", "service:proxy", "depends-on", "calls", "declared"),
    edge(SHOP, PROXY, "mounts-volume", "shared-assets"),
    edge(PROXY, SHOP, "mounts-volume", "shared-assets"),
  ],
  missing: [],
  readAt: NOW.toISOString(),
  ...over,
});

describe("blast effect of a plan action (R4)", () => {
  it.each([
    ["vm.reboot", "unavailable"],
    ["snapshot.rollback", "unavailable"],
    ["workload.restart", "unavailable"],
    ["vm.shutdown", "stopped"],
    ["workload.stop", "stopped"],
    ["snapshot.create", "none"],
    ["vm.backup", "none"],
    ["vm.start", "none"],
    ["drill.run", "none"],
    ["drill.cleanup", "none"],
  ] as const)("%s is %s", (action, effect) => {
    expect(blastEffectOf(action)).toBe(effect);
  });
  it("defaults to unavailable", () => {
    expect(blastEffectOf(undefined)).toBe("unavailable");
  });
});

describe("blast radius of a VM", () => {
  const r = blastRadiusOf(graph(), VM, "unavailable", NOW);

  it("lists what needs it, breadth first, with hop and relation", () => {
    const by = (key: string) => r.entries.find((e) => e.key === key);
    expect(by(HOST)).toMatchObject({ hop: 1, relation: "runs-on", via: null });
    expect(by(SHOP)).toMatchObject({ hop: 2, relation: "runs-on" });
    expect(by(PROXY)).toMatchObject({ hop: 2 });
    expect(by(W)).toMatchObject({ hop: 3 });
    expect(by("service:shop")).toMatchObject({ hop: 3, relation: "placed-on" });
    expect(by("service:proxy")).toMatchObject({ hop: 3, relation: "placed-on" });
    expect(by("service:blog")).toMatchObject({ hop: 4, relation: "depends-on", via: "calls" });
    expect(r.entries.map((e) => e.hop)).toEqual(
      [...r.entries.map((e) => e.hop)].sort((a, b) => a - b),
    );
  });

  it("visits each entity once, never lists the target, and counts the rest as untouched", () => {
    const keys = r.entries.map((e) => e.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).not.toContain(VM);
    expect(keys).toContain(OTHER);
    // node, the other VM
    expect(r.untouched).toBe(2);
    expect(r.entries.length + r.untouched + 1).toBe(graph().entities.length);
    expect(r).toMatchObject({
      target: VM,
      effect: "unavailable",
      truncated: false,
      complete: true,
    });
    expect(r.computedAt).toBe(NOW.toISOString());
  });

  it("words each entry from the fixed table", () => {
    const host = r.entries.find((e) => e.key === HOST);
    expect(host?.sentence).toBe("Unavailable while web-vm restarts.");
    const blog = r.entries.find((e) => e.key === "service:blog");
    expect(blog?.sentence).toBe("Calls proxy; loses it while it restarts.");
  });
});

describe("blast radius per action effect", () => {
  it("stopped words the same entities as stopped", () => {
    const r = blastRadiusOf(graph(), VM, "stopped", NOW);
    expect(r.entries.find((e) => e.key === HOST)?.sentence).toBe("Stops with web-vm.");
    expect(r.entries.length).toBeGreaterThan(0);
  });
  it("none is an empty list that still counts the untouched", () => {
    const r = blastRadiusOf(graph(), VM, "none", NOW);
    expect(r.entries).toEqual([]);
    expect(r.untouched).toBe(graph().entities.length - 1);
    expect(r.effect).toBe("none");
  });
});

describe("blast radius of a workload (US1 scenario 3)", () => {
  it("holds the services on its stack and their dependents, not other stacks", () => {
    const r = blastRadiusOf(graph(), W, "unavailable", NOW);
    const keys = r.entries.map((e) => e.key);
    expect(keys).toEqual(["service:shop", "service:proxy", "service:blog"]);
    expect(keys).not.toContain(PROXY);
    expect(keys).not.toContain(OTHER);
    expect(r.entries[0]).toMatchObject({ hop: 1, relation: "placed-on" });
  });
});

describe("shared volumes and network pull in the other stack", () => {
  it("lists the partner stack with the volume's name", () => {
    const r = blastRadiusOf(graph(), SHOP, "stopped", NOW);
    const p = r.entries.find((e) => e.key === PROXY);
    expect(p).toMatchObject({ relation: "mounts-volume", via: "shared-assets", hop: 1 });
    expect(p?.sentence).toBe("Shares volume shared-assets with shop; writes from shop stop.");
  });
});

describe("limits and missing sources", () => {
  it("stops listing at 200 and says so", () => {
    const many = Array.from({ length: 250 }, (_, i) => `service:s${i}`);
    const g = graph({
      entities: [ent(VM), ...many.map((k) => ent(k))],
      edges: many.map((k) => edge(k, VM, "placed-on", null, "declared")),
    });
    const r = blastRadiusOf(g, VM, "unavailable", NOW);
    expect(r.entries).toHaveLength(200);
    expect(r.truncated).toBe(true);
    expect(r.untouched).toBe(0);
  });

  it("is incomplete and carries the missing sources", () => {
    const missing = [
      { source: "runtime" as const, reason: "Runtime host unreachable: stacks may be missing" },
    ];
    const r = blastRadiusOf(graph({ missing }), VM, "unavailable", NOW);
    expect(r.complete).toBe(false);
    expect(r.missing).toEqual(missing);
  });

  it("a declared cycle terminates", () => {
    const g = graph({
      entities: [ent("service:a"), ent("service:b")],
      edges: [
        edge("service:a", "service:b", "depends-on", "reads", "declared"),
        edge("service:b", "service:a", "depends-on", "calls", "declared"),
      ],
    });
    const r = blastRadiusOf(g, "service:a", "unavailable", NOW);
    expect(r.entries.map((e) => e.key)).toEqual(["service:b"]);
  });

  it("a target the graph does not hold has an empty list", () => {
    const r = blastRadiusOf(graph(), "vm:1", "unavailable", NOW);
    expect(r.entries).toEqual([]);
  });
});

describe("relationSentence", () => {
  it("covers every relation and effect", () => {
    for (const relation of [
      "runs-on",
      "mounts-volume",
      "joins-network",
      "placed-on",
      "depends-on",
    ] as const) {
      for (const effect of ["unavailable", "stopped"] as const) {
        const s = relationSentence(relation, effect, { parent: "p", via: "v" });
        expect(s.length).toBeGreaterThan(5);
        expect(s.endsWith(".")).toBe(true);
      }
    }
  });
});
