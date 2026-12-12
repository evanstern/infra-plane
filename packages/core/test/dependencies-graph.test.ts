// T003: dependency sources and the graph builder (spec 055, research R2) on fixture graphs.
import { describe, expect, it } from "vitest";
import {
  type CatalogSnapshot,
  createDependencyService,
  GateError,
  type RuntimeHostSnapshot,
  type RuntimeStackDetail,
} from "../src/index.js";

const NOW = new Date("2026-12-12T10:00:00.000Z");
const wl = (host: string, stack: string, id: string) => ({
  host,
  stack,
  id,
  name: `${id}-1`,
  image: null,
  state: "running" as const,
  health: null,
  startedAt: null,
  restartCount: null,
  observedAt: NOW,
});

const inventory = {
  snapshot: () => ({
    nodes: [{ id: "n1", name: "pve-example", status: "online" as const }],
    vms: [
      { ref: { node: "pve-example", vmid: 9001 }, name: "web-vm" },
      { ref: { node: "pve-example", vmid: 9002 }, name: "db-vm" },
    ],
    confirmedAt: NOW,
    stale: false,
  }),
};

const host = (over: Partial<RuntimeHostSnapshot> = {}): RuntimeHostSnapshot => ({
  name: "docker-example-01",
  kind: "fake",
  vmid: 9001,
  capabilities: {} as RuntimeHostSnapshot["capabilities"],
  reachable: true,
  readAt: NOW,
  error: null,
  stacks: [
    { name: "shop", workloads: 2, running: 2, notRunning: 0, unhealthy: 0 },
    { name: "proxy", workloads: 1, running: 1, notRunning: 0, unhealthy: 0 },
  ],
  ...over,
});

const detail = (stack: string): RuntimeStackDetail | null => {
  const base = { host: "docker-example-01", vmid: 9001, reachable: true, readAt: NOW, error: null };
  if (stack === "shop") {
    return {
      ...base,
      name: "shop",
      workloads: [wl("docker-example-01", "shop", "web"), wl("docker-example-01", "shop", "db")],
      volumes: [
        {
          host: "docker-example-01",
          name: "shared-assets",
          driver: null,
          mounts: [{ workloadId: "web", path: "/assets" }],
        },
        {
          host: "docker-example-01",
          name: "shop-private",
          driver: null,
          mounts: [{ workloadId: "db", path: "/db" }],
        },
      ],
      networks: [
        {
          host: "docker-example-01",
          name: "edge-net",
          driver: null,
          workloadIds: ["web"],
        },
      ],
    };
  }
  if (stack === "proxy") {
    return {
      ...base,
      name: "proxy",
      workloads: [wl("docker-example-01", "proxy", "edge")],
      volumes: [
        {
          host: "docker-example-01",
          name: "shared-assets",
          driver: null,
          mounts: [{ workloadId: "edge", path: "/srv" }],
        },
      ],
      networks: [
        { host: "docker-example-01", name: "edge-net", driver: null, workloadIds: ["edge"] },
      ],
    };
  }
  return null;
};

const runtime = (hosts: RuntimeHostSnapshot[] = [host()]) => ({
  hosts: () => hosts,
  stack: (_h: string, s: string) => detail(s),
});

const entry = (
  name: string,
  placement: unknown,
  dependsOn: { service: string; label: string }[] = [],
) => ({
  name,
  displayName: null,
  purpose: "",
  placement,
  docs: [],
  backup: null,
  notes: "",
  dependsOn,
  version: 1,
  updatedAt: NOW,
  updatedBy: null,
  sourceId: null,
});

const catalogOf = (entries: unknown[], unreachable: string | null = null) => ({
  list: async (): Promise<CatalogSnapshot> =>
    ({ entries, unreadable: [], readAt: NOW, unreachable }) as unknown as CatalogSnapshot,
});

const make = (over: Record<string, unknown> = {}) =>
  createDependencyService({
    inventory,
    runtime: runtime(),
    catalog: catalogOf([
      entry("shop", { stack: "docker-example-01/shop" }),
      entry("proxy", { stack: "docker-example-01/proxy" }, [
        { service: "shop", label: "routes to" },
        { service: "not-yet", label: "calls" },
      ]),
    ]),
    clock: () => NOW,
    ...over,
  } as never);

const has = (
  edges: readonly { from: string; to: string; relation: string; via: string | null }[],
  from: string,
  to: string,
  relation: string,
  via: string | null = null,
) => edges.some((e) => e.from === from && e.to === to && e.relation === relation && e.via === via);

describe("dependency graph", () => {
  it("derives the infrastructure tree from the hypervisor and the runtime", async () => {
    const g = await make().graph();
    expect(g.missing).toEqual([]);
    expect(g.readAt).toBe(NOW.toISOString());
    expect(has(g.edges, "vm:9001", "node:pve-example", "runs-on")).toBe(true);
    expect(has(g.edges, "host:docker-example-01", "vm:9001", "runs-on")).toBe(true);
    expect(has(g.edges, "stack:docker-example-01/shop", "host:docker-example-01", "runs-on")).toBe(
      true,
    );
    expect(
      has(g.edges, "workload:docker-example-01/web", "stack:docker-example-01/shop", "runs-on"),
    ).toBe(true);
    expect(
      g.edges.filter((e) => e.relation === "runs-on").every((e) => e.origin === "discovered"),
    ).toBe(true);
    const vm = g.entities.find((e) => e.key === "vm:9001");
    expect(vm).toEqual({ key: "vm:9001", kind: "vm", name: "web-vm" });
    expect(g.entities.find((e) => e.key === "workload:docker-example-01/web")?.name).toBe("web-1");
  });

  it("links two stacks that share a volume or a network, both ways, with the resource name", async () => {
    const g = await make().graph();
    const shop = "stack:docker-example-01/shop";
    const proxy = "stack:docker-example-01/proxy";
    for (const [a, b] of [
      [shop, proxy],
      [proxy, shop],
    ] as const) {
      expect(has(g.edges, a, b, "mounts-volume", "shared-assets")).toBe(true);
      expect(has(g.edges, a, b, "joins-network", "edge-net")).toBe(true);
    }
    // A volume only one stack mounts makes no edge.
    expect(g.edges.some((e) => e.via === "shop-private")).toBe(false);
    expect(
      g.edges.filter((e) => e.relation === "mounts-volume").every((e) => e.origin === "discovered"),
    ).toBe(true);
  });

  it("reads placement and declared links from the catalog, keeping unknown services", async () => {
    const g = await make().graph();
    expect(has(g.edges, "service:shop", "stack:docker-example-01/shop", "placed-on")).toBe(true);
    expect(g.edges.find((e) => e.relation === "placed-on")?.origin).toBe("declared");
    const declared = g.edges.filter((e) => e.relation === "depends-on");
    expect(declared).toEqual([
      {
        from: "service:proxy",
        to: "service:shop",
        relation: "depends-on",
        origin: "declared",
        via: "routes to",
      },
      {
        from: "service:proxy",
        to: "service:not-yet",
        relation: "depends-on",
        origin: "declared",
        via: "calls",
      },
    ]);
    expect(g.entities.some((e) => e.key === "service:not-yet")).toBe(true);
  });

  it("places a service on a host or a VM", async () => {
    const g = await make({
      catalog: catalogOf([
        entry("a", { host: "docker-example-01" }),
        entry("b", { vmid: 9002 }),
        entry("c", null),
      ]),
    }).graph();
    expect(has(g.edges, "service:a", "host:docker-example-01", "placed-on")).toBe(true);
    expect(has(g.edges, "service:b", "vm:9002", "placed-on")).toBe(true);
    expect(g.edges.some((e) => e.from === "service:c")).toBe(false);
  });

  it("without a runtime: no volume or network edges, and the runtime is reported missing", async () => {
    const g = await make({ runtime: undefined }).graph();
    expect(g.missing).toEqual([
      { source: "runtime", reason: "The workload runtime is not configured." },
    ]);
    expect(
      g.edges.some((e) => e.relation === "mounts-volume" || e.relation === "joins-network"),
    ).toBe(false);
    expect(has(g.edges, "vm:9001", "node:pve-example", "runs-on")).toBe(true);
  });

  it("without a catalog: no services and no missing entry", async () => {
    const g = await make({ catalog: undefined }).graph();
    expect(g.missing).toEqual([]);
    expect(g.entities.some((e) => e.kind === "service")).toBe(false);
  });

  it("reports an unreachable runtime host and a failed or unreachable catalog, keeping the rest", async () => {
    const g = await make({
      runtime: runtime([host({ reachable: false, error: "boom", readAt: null, stacks: [] })]),
      catalog: {
        list: async () => {
          throw new Error("down");
        },
      },
    }).graph();
    expect(g.missing.map((m) => m.source).sort()).toEqual(["catalog", "runtime"]);
    expect(g.missing.find((m) => m.source === "runtime")?.reason).toContain("unreachable");
    expect(has(g.edges, "vm:9001", "node:pve-example", "runs-on")).toBe(true);
    const g2 = await make({ catalog: catalogOf([], "cannot reach") }).graph();
    expect(g2.missing).toEqual([{ source: "catalog", reason: "cannot reach" }]);
  });

  it("reports a hypervisor that was never read", async () => {
    const g = await make({
      inventory: { snapshot: () => ({ nodes: [], vms: [], confirmedAt: null, stale: true }) },
    }).graph();
    expect(g.missing.map((m) => m.source)).toContain("hypervisor");
  });

  it("lists needs and neededBy for an entity; a cycle of declared links is fine", async () => {
    const svc = make({
      catalog: catalogOf([
        entry("a", null, [{ service: "b", label: "reads" }]),
        entry("b", null, [{ service: "a", label: "calls" }]),
      ]),
    });
    const a = await svc.dependencies("service:a");
    expect(a.needs.map((e) => e.to)).toEqual(["service:b"]);
    expect(a.neededBy.map((e) => e.from)).toEqual(["service:b"]);
    expect(a.entity).toBe("service:a");
  });

  it("refuses an unparseable key and an unknown entity with registry codes", async () => {
    const svc = make();
    await expect(svc.dependencies("nope")).rejects.toMatchObject({
      code: "dependencies.bad_entity",
    });
    await expect(svc.dependencies("vm:424242")).rejects.toMatchObject({
      code: "dependencies.not_found",
    });
    await expect(svc.dependencies("nope")).rejects.toBeInstanceOf(GateError);
  });
});

describe("blast radius through the service", () => {
  it("answers for an entity, defaulting to unavailable, and for an action", async () => {
    const svc = make();
    const down = await svc.blastRadius("vm:9001");
    expect(down.effect).toBe("unavailable");
    expect(down.entries.map((e) => e.key)).toContain("host:docker-example-01");
    expect((await svc.blastRadius("vm:9001", "vm.shutdown")).effect).toBe("stopped");
    expect((await svc.blastRadius("vm:9001", "snapshot.create")).entries).toEqual([]);
  });

  it("refuses a bad or unknown key; the plan variant never refuses and reports missing sources", async () => {
    const svc = make({ runtime: undefined });
    await expect(svc.blastRadius("nope")).rejects.toMatchObject({
      code: "dependencies.bad_entity",
    });
    await expect(svc.blastRadius("vm:424242")).rejects.toMatchObject({
      code: "dependencies.not_found",
    });
    const r = await svc.blastRadiusForPlan("vm:424242", "vm.reboot");
    expect(r.entries).toEqual([]);
    expect(r.complete).toBe(false);
    expect(r.missing.map((m) => m.source)).toEqual(["runtime"]);
  });
});

describe("enabled sources (FR-014)", () => {
  it("reads only the sources named; a source left out is not read and not reported", async () => {
    const g = await make({ enabled: ["hypervisor", "catalog"] }).graph();
    expect(g.edges.some((e) => e.relation === "runs-on" && e.from.startsWith("stack:"))).toBe(
      false,
    );
    expect(g.edges.some((e) => e.relation === "depends-on")).toBe(true);
    expect(g.missing).toEqual([]);
  });

  it("a named source whose port is absent is reported as missing", async () => {
    const g = await make({ enabled: ["runtime"], runtime: undefined }).graph();
    expect(g.missing.map((m) => m.source)).toEqual(["runtime"]);
  });

  it("an empty list reads nothing", async () => {
    const g = await make({ enabled: [] }).graph();
    expect(g.edges).toEqual([]);
  });
});
