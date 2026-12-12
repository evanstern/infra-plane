// Spec 056 T006: the drift service joins the desired-state sources with the runtime inventory per
// stack (research R3, R4), produces findings and a state per column, and never stores anything.
import type { DriftReport, StackDrift } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  type CatalogEntry,
  createDriftService,
  createRuntimeInventoryService,
  type DriftService,
  normalizeImageRef,
  type RuntimeInventoryService,
} from "../src/index.js";
import { createStubDesired, declared, type StubDesired } from "./support/stub-desired.js";
import { createStubRuntime, type StubRuntime, workload } from "./support/stub-runtime.js";

const H1 = "docker-example-01";
const H2 = "docker-example-02";
const IMG = "registry.example.internal";

let nowMs = Date.parse("2026-12-12T12:00:00.000Z");
const clock = () => new Date(nowMs);

const wl = (
  host: string,
  stack: string,
  unit: string | null,
  ref: string | null,
  over: Record<string, unknown> = {},
) =>
  workload(host, `${host}-${stack}-${unit ?? "x"}`, {
    stack,
    name: `${stack}-${unit ?? "x"}-1`,
    unit,
    image: ref === null ? null : { ref, digest: null },
    ...over,
  });

interface World {
  runtimes: Record<string, StubRuntime>;
  inventory: RuntimeInventoryService;
}
const world = async (hosts: Record<string, ReturnType<typeof wl>[]>): Promise<World> => {
  const runtimes = Object.fromEntries(
    Object.entries(hosts).map(([name, ws]) => [name, createStubRuntime(name, ws)]),
  );
  const inventory = createRuntimeInventoryService(
    Object.values(runtimes).map((port) => ({ port })),
    { clock },
  );
  await inventory.refreshNow();
  return { runtimes, inventory };
};

const rt = (w: World, host: string): StubRuntime => {
  const r = w.runtimes[host];
  if (!r) throw new Error(`no runtime ${host}`);
  return r;
};

const rowOf = (r: DriftReport, host: string, stack: string): StackDrift => {
  const row = r.stacks.find((s) => s.host === host && s.stack === stack);
  if (!row)
    throw new Error(`no row ${host}/${stack}: ${r.stacks.map((s) => `${s.host}/${s.stack}`)}`);
  return row;
};
const kinds = (row: StackDrift) => row.findings.map((f) => f.kind);

const svc = (sources: StubDesired[], w: World | null): DriftService =>
  createDriftService({ sources, ...(w ? { runtime: w.inventory } : {}), clock });

describe("in sync and per-kind findings", () => {
  it("is in sync when units and images match, ignoring an implicit :latest and docker.io/library/", async () => {
    const w = await world({
      [H1]: [
        wl(H1, "shop", "web", `${IMG}/shop/web:4.2.0`),
        wl(H1, "shop", "db", "postgres:latest"),
        wl(H1, "shop", "cache", "docker.io/library/redis:7"),
      ],
    });
    const repo = createStubDesired("repo", [
      declared("repo", H1, "shop", [
        ["web", `${IMG}/shop/web:4.2.0`],
        ["db", "postgres"],
        ["cache", "redis:7"],
      ]),
    ]);
    const report = await svc([repo], w).report();
    const row = rowOf(report, H1, "shop");
    expect(row).toMatchObject({
      declared: "in-sync",
      onHost: null,
      running: "in-sync",
      findings: [],
    });
    expect(row.units.map((u) => u.unit)).toEqual(["cache", "db", "web"]);
    expect(row.units.find((u) => u.unit === "web")).toEqual({
      unit: "web",
      declared: `${IMG}/shop/web:4.2.0`,
      onHost: null,
      running: `${IMG}/shop/web:4.2.0`,
    });
  });

  it("flags a running stack no source declares as undeclared", async () => {
    const w = await world({ [H1]: [wl(H1, "metrics", "prom", "prom:2")] });
    const report = await svc([createStubDesired("repo", [])], w).report();
    const row = rowOf(report, H1, "metrics");
    expect(row).toMatchObject({ declared: "missing", running: "drifted" });
    expect(kinds(row)).toEqual(["undeclared"]);
  });

  it("does not list the ungrouped stack unless a source declares it", async () => {
    const w = await world({ [H1]: [wl(H1, "ungrouped", null, "tool:1")] });
    expect((await svc([createStubDesired("repo", [])], w).report()).stacks).toEqual([]);
    const withCatalog = createStubDesired("catalog", [declared("catalog", H1, "ungrouped")], {
      units: false,
    });
    const row = rowOf(await svc([withCatalog], w).report(), H1, "ungrouped");
    expect(row).toMatchObject({ declared: "in-sync", running: "in-sync", findings: [] });
  });

  it("flags a declared stack that is not running, and one whose workloads all stopped", async () => {
    const w = await world({
      [H1]: [wl(H1, "old", "app", "app:1", { state: "exited" })],
    });
    const repo = createStubDesired("repo", [
      declared("repo", H1, "gone", [["app", "app:1"]]),
      declared("repo", H1, "old", [["app", "app:1"]]),
    ]);
    const report = await svc([repo], w).report();
    for (const stack of ["gone", "old"]) {
      const row = rowOf(report, H1, stack);
      expect(row).toMatchObject({ declared: "in-sync", running: "missing" });
      expect(row.findings).toEqual([
        { kind: "not-running", unit: null, declared: stack, actual: null, sourceId: null },
      ]);
    }
  });

  it("names both images when the declared and running ones differ", async () => {
    const w = await world({ [H1]: [wl(H1, "shop", "web", "app:1.5")] });
    const repo = createStubDesired("repo", [declared("repo", H1, "shop", [["web", "app:1.4"]])]);
    const row = rowOf(await svc([repo], w).report(), H1, "shop");
    expect(row.running).toBe("drifted");
    expect(row.findings).toEqual([
      {
        kind: "image-differs",
        unit: "web",
        declared: "app:1.4",
        actual: "app:1.5",
        sourceId: "repo",
      },
    ]);
  });

  it("compares a digest pin by digest when the runtime reports one", async () => {
    const pin = `${IMG}/app@sha256:aaa`;
    const w = await world({
      [H1]: [
        wl(H1, "same", "app", `${IMG}/app:1`, {
          image: { ref: `${IMG}/app:1`, digest: "sha256:aaa" },
        }),
        wl(H1, "diff", "app", `${IMG}/app:1`, {
          image: { ref: `${IMG}/app:1`, digest: "sha256:bbb" },
        }),
        wl(H1, "blind", "app", `${IMG}/app:1`),
      ],
    });
    const repo = createStubDesired("repo", [
      declared("repo", H1, "same", [["app", pin]]),
      declared("repo", H1, "diff", [["app", pin]]),
      declared("repo", H1, "blind", [["app", pin]]),
    ]);
    const report = await svc([repo], w).report();
    expect(kinds(rowOf(report, H1, "same"))).toEqual([]);
    expect(rowOf(report, H1, "diff").findings[0]).toMatchObject({
      kind: "image-differs",
      declared: pin,
      actual: `${IMG}/app:1@sha256:bbb`,
    });
    // The runtime says no digest: the references decide, and they agree.
    expect(kinds(rowOf(report, H1, "blind"))).toEqual([]);
  });

  it("reports a declared unit with no workload, and a running unit nobody declared", async () => {
    const w = await world({
      [H1]: [wl(H1, "shop", "web", "web:1"), wl(H1, "shop", "cache", "redis:7")],
    });
    const repo = createStubDesired("repo", [
      declared("repo", H1, "shop", [
        ["web", "web:1"],
        ["worker", "worker:1"],
      ]),
    ]);
    const row = rowOf(await svc([repo], w).report(), H1, "shop");
    expect(row.findings).toEqual([
      {
        kind: "unit-missing",
        unit: "worker",
        declared: "worker:1",
        actual: null,
        sourceId: "repo",
      },
      { kind: "unit-extra", unit: "cache", declared: null, actual: "redis:7", sourceId: "repo" },
    ]);
    expect(row.running).toBe("drifted");
  });

  it("says declared on one host, running on another", async () => {
    const w = await world({ [H1]: [], [H2]: [wl(H2, "shop", "web", "web:1")] });
    const repo = createStubDesired("repo", [declared("repo", H1, "shop", [["web", "web:1"]])]);
    const report = await svc([repo], w).report();
    const there = rowOf(report, H1, "shop");
    expect(there.running).toBe("missing");
    expect(there.findings).toEqual([
      { kind: "host-differs", unit: null, declared: H1, actual: H2, sourceId: "repo" },
    ]);
    const here = rowOf(report, H2, "shop");
    expect(kinds(here)).toEqual(["host-differs"]);
    expect(kinds(here)).not.toContain("undeclared");
  });

  it("compares an unresolved variable by its literal text and says so", async () => {
    const w = await world({ [H1]: [wl(H1, "shop", "web", "web:1.4")] });
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the variable stays unresolved on purpose
    const literal = "web:${TAG}";
    const repo = createStubDesired("repo", [declared("repo", H1, "shop", [["web", literal]])]);
    const row = rowOf(await svc([repo], w).report(), H1, "shop");
    expect(row.findings).toEqual([
      {
        kind: "unresolved-variable",
        unit: "web",
        declared: literal,
        actual: "web:1.4",
        sourceId: "repo",
      },
    ]);
    // Nothing is proven wrong, so the column is unknown, not drifted.
    expect(row.running).toBe("unknown");
  });

  it("matches nothing by unit when the runtime cannot name units", async () => {
    const w = await world({ [H1]: [wl(H1, "shop", null, "web:9")] });
    const repo = createStubDesired("repo", [declared("repo", H1, "shop", [["web", "web:1"]])]);
    const row = rowOf(await svc([repo], w).report(), H1, "shop");
    expect(row.findings).toEqual([]);
    expect(row.running).toBe("unknown");
  });

  it("compares stacks only for a source that holds no units", async () => {
    const w = await world({ [H1]: [wl(H1, "shop", "web", "web:1")] });
    const cat = createStubDesired("catalog", [declared("catalog", H1, "shop")], { units: false });
    const row = rowOf(await svc([cat], w).report(), H1, "shop");
    expect(row).toMatchObject({ declared: "in-sync", running: "in-sync", findings: [] });
  });
});

describe("several sources", () => {
  it("shows two declared sources that disagree, and compares against the first", async () => {
    const w = await world({ [H1]: [wl(H1, "shop", "web", "web:1")] });
    const a = createStubDesired("repo-a", [declared("repo-a", H1, "shop", [["web", "web:1"]])]);
    const b = createStubDesired("repo-b", [declared("repo-b", H1, "shop", [["web", "web:2"]])]);
    const row = rowOf(await svc([a, b], w).report(), H1, "shop");
    expect(row.declared).toBe("drifted");
    expect(row.findings).toEqual([
      {
        kind: "conflicting-declarations",
        unit: null,
        declared: "repo-a: web=web:1",
        actual: "repo-b: web=web:2",
        sourceId: "repo-b",
      },
    ]);
  });

  it("has no On host column until an on-host source is configured", async () => {
    const repo = createStubDesired("repo", [declared("repo", H1, "shop", [["web", "web:1"]])]);
    expect(rowOf(await svc([repo], null).report(), H1, "shop").onHost).toBeNull();
  });

  it("compares an on-host source with the declaration, per unit", async () => {
    const w = await world({
      [H1]: [wl(H1, "shop", "web", "web:1"), wl(H1, "same", "a", "a:1"), wl(H1, "off", "a", "a:1")],
    });
    const repo = createStubDesired("repo", [
      declared("repo", H1, "shop", [["web", "web:1"]]),
      declared("repo", H1, "same", [["a", "a:1"]]),
      declared("repo", H1, "off", [["a", "a:1"]]),
    ]);
    const disk = createStubDesired(
      "disk",
      [
        declared("disk", H1, "shop", [["web", "web:0.9"]]),
        declared("disk", H1, "same", [["a", "a:1"]]),
      ],
      { role: "on-host" },
    );
    const report = await svc([repo, disk], w).report();
    const shop = rowOf(report, H1, "shop");
    expect(shop.onHost).toBe("drifted");
    expect(shop.findings).toEqual([
      {
        kind: "on-host-differs",
        unit: "web",
        declared: "web:1",
        actual: "web:0.9",
        sourceId: "disk",
      },
    ]);
    expect(shop.units[0]).toEqual({
      unit: "web",
      declared: "web:1",
      onHost: "web:0.9",
      running: "web:1",
    });
    expect(rowOf(report, H1, "same").onHost).toBe("in-sync");
    // Declared but not on the host's disk.
    const off = rowOf(report, H1, "off");
    expect(off.onHost).toBe("missing");
    expect(off.findings).toEqual([
      { kind: "on-host-differs", unit: null, declared: "off", actual: null, sourceId: "disk" },
    ]);
  });
});

describe("unreadable sources", () => {
  it("names the source and the file, and shows unknown for a stack only that file covered", async () => {
    const w = await world({ [H1]: [wl(H1, "good", "a", "a:1"), wl(H1, "bad", "a", "a:1")] });
    const repo = createStubDesired("repo", [declared("repo", H1, "good", [["a", "a:1"]])]);
    repo.issues = [
      {
        file: "services/h1/bad/compose.yaml",
        message: "line 3: bad indent",
        host: H1,
        stack: "bad",
      },
    ];
    const report = await svc([repo], w).report();
    expect(report.sources).toEqual([
      {
        id: "repo",
        adapter: "stub",
        role: "declared",
        ok: false,
        error: "services/h1/bad/compose.yaml: line 3: bad indent",
        readAt: clock().toISOString(),
      },
    ]);
    expect(rowOf(report, H1, "good")).toMatchObject({ declared: "in-sync", running: "in-sync" });
    const bad = rowOf(report, H1, "bad");
    expect(bad).toMatchObject({ declared: "unknown", running: "unknown", findings: [] });
  });

  it("claims nothing is undeclared when a declared source cannot be read at all", async () => {
    const w = await world({ [H1]: [wl(H1, "shop", "web", "web:1")] });
    const repo = createStubDesired("repo", []);
    repo.fail = "root directory /srv/repo cannot be read token=abc123";
    const report = await svc([repo], w).report();
    expect(report.sources[0]).toMatchObject({ ok: false });
    expect(report.sources[0]?.error).toContain("root directory /srv/repo cannot be read");
    expect(report.sources[0]?.error).not.toContain("abc123");
    expect(rowOf(report, H1, "shop")).toMatchObject({
      declared: "unknown",
      running: "unknown",
      findings: [],
    });
  });

  it("serves the rest when one of two sources fails", async () => {
    const w = await world({ [H1]: [wl(H1, "shop", "web", "web:1")] });
    const dead = createStubDesired("dead", []);
    dead.fail = "gone";
    const live = createStubDesired("live", [declared("live", H1, "shop", [["web", "web:1"]])]);
    const report = await svc([dead, live], w).report();
    expect(report.sources.map((s) => [s.id, s.ok])).toEqual([
      ["dead", false],
      ["live", true],
    ]);
    expect(rowOf(report, H1, "shop")).toMatchObject({ declared: "in-sync", running: "in-sync" });
  });
});

describe("runtime states", () => {
  it("has no Running column without a runtime", async () => {
    const repo = createStubDesired("repo", [declared("repo", H1, "shop", [["web", "web:1"]])]);
    const row = rowOf(await svc([repo], null).report(), H1, "shop");
    expect(row).toMatchObject({ declared: "in-sync", running: null, findings: [] });
  });

  it("shows unknown for a host that cannot be reached, and for one the runtime does not know", async () => {
    const w = await world({ [H1]: [wl(H1, "shop", "web", "web:1")] });
    rt(w, H1).failWith = "Unreachable";
    await w.inventory.refreshNow();
    const repo = createStubDesired("repo", [
      declared("repo", H1, "shop", [["web", "web:1"]]),
      declared("repo", "elsewhere", "far", [["a", "a:1"]]),
    ]);
    const report = await svc([repo], w).report();
    expect(rowOf(report, H1, "shop")).toMatchObject({ running: "unknown", findings: [] });
    expect(rowOf(report, "elsewhere", "far")).toMatchObject({ running: "unknown", findings: [] });
  });
});

describe("order and the single-stack read", () => {
  it("lists the worst first, then by host and stack", async () => {
    const w = await world({
      [H1]: [wl(H1, "fine", "a", "a:1"), wl(H1, "extra", "a", "a:1"), wl(H1, "drift", "a", "a:2")],
    });
    const repo = createStubDesired("repo", [
      declared("repo", H1, "fine", [["a", "a:1"]]),
      declared("repo", H1, "drift", [["a", "a:1"]]),
      declared("repo", H1, "missing", [["a", "a:1"]]),
    ]);
    const report = await svc([repo], w).report();
    expect(report.stacks.map((s) => s.stack)).toEqual(["drift", "extra", "missing", "fine"]);
  });

  it("reads one stack, and null for a stack no source or host knows", async () => {
    const w = await world({ [H1]: [wl(H1, "shop", "web", "web:1")] });
    const d = svc(
      [createStubDesired("repo", [declared("repo", H1, "shop", [["web", "web:1"]])])],
      w,
    );
    expect((await d.stack(H1, "shop"))?.stack).toBe("shop");
    expect(await d.stack(H1, "nothing")).toBeNull();
  });

  it("lists its sources without reading them", () => {
    const d = svc(
      [createStubDesired("a", []), createStubDesired("b", [], { role: "on-host" })],
      null,
    );
    expect(d.sources().map((s) => [s.id, s.role])).toEqual([
      ["a", "declared"],
      ["b", "on-host"],
    ]);
  });

  it("refuses two sources with one id", () => {
    expect(() => svc([createStubDesired("a", []), createStubDesired("a", [])], null)).toThrow(
      /duplicate/,
    );
  });
});

describe("caching", () => {
  it("reads the sources once within the ttl, and again after it", async () => {
    const w = await world({ [H1]: [wl(H1, "shop", "web", "web:1")] });
    const repo = createStubDesired("repo", [declared("repo", H1, "shop", [["web", "web:1"]])]);
    const d = createDriftService({ sources: [repo], runtime: w.inventory, clock, ttlMs: 10_000 });
    await d.report();
    await d.report();
    expect(repo.reads).toBe(1);
    nowMs += 11_000;
    await d.report();
    expect(repo.reads).toBe(2);
  });

  it("joins again, without re-reading the sources, when the runtime has read again", async () => {
    const w = await world({ [H1]: [wl(H1, "shop", "web", "web:1")] });
    const repo = createStubDesired("repo", [declared("repo", H1, "shop", [["web", "web:1"]])]);
    const d = createDriftService({ sources: [repo], runtime: w.inventory, clock, ttlMs: 60_000 });
    expect(rowOf(await d.report(), H1, "shop").running).toBe("in-sync");
    rt(w, H1).workloads = [wl(H1, "shop", "web", "web:2")];
    nowMs += 1000;
    await w.inventory.refreshNow();
    expect(rowOf(await d.report(), H1, "shop").running).toBe("drifted");
    expect(repo.reads).toBe(1);
  });

  it("carries the runtime's read time", async () => {
    const w = await world({ [H1]: [] });
    const readAt = clock().toISOString();
    nowMs += 5000;
    const d = svc([createStubDesired("repo", [])], w);
    expect((await d.report()).readAt).toBe(readAt);
  });
});

describe("normalizeImageRef", () => {
  it.each([
    ["app", "app:latest"],
    ["app:1", "app:1"],
    ["docker.io/library/app", "app:latest"],
    ["docker.io/library/app:2", "app:2"],
    ["docker.io/team/app", "team/app:latest"],
    ["index.docker.io/library/app:3", "app:3"],
    ["registry.example.internal:5000/app", "registry.example.internal:5000/app:latest"],
    ["registry.example.internal:5000/app:1", "registry.example.internal:5000/app:1"],
    ["app@sha256:abc", "app@sha256:abc"],
    ["  app:1  ", "app:1"],
  ])("%s -> %s", (input, expected) => {
    expect(normalizeImageRef(input)).toBe(expected);
  });
});

describe("fact disagreements", () => {
  const entry = (name: string, placement: CatalogEntry["placement"]): CatalogEntry => ({
    name,
    displayName: null,
    purpose: "p",
    placement,
    docs: [],
    backup: null,
    notes: "",
    version: 1,
    updatedAt: clock(),
    updatedBy: null,
    sourceId: null,
  });
  const catalogOf = (entries: CatalogEntry[]) => ({
    list: async () => ({ entries, unreadable: [], readAt: clock(), unreachable: null }),
    get: async (name: string) => entries.find((e) => e.name === name) ?? null,
  });

  it("says the placement's stack is not running on that host", async () => {
    const w = await world({ [H1]: [], [H2]: [wl(H2, "shop", "web", "web:1")] });
    const d = createDriftService({
      sources: [createStubDesired("repo", [])],
      runtime: w.inventory,
      clock,
      catalog: () => catalogOf([entry("shop", { stack: `${H1}/shop` })]),
    });
    expect(await d.disagreements("shop")).toEqual([
      { service: "shop", fact: "placement", stated: `${H1}/shop`, live: `running on ${H2}` },
    ]);
  });

  it("says not running when no host runs it", async () => {
    const w = await world({ [H1]: [] });
    const d = createDriftService({
      sources: [createStubDesired("repo", [])],
      runtime: w.inventory,
      clock,
      catalog: () => catalogOf([entry("shop", { stack: `${H1}/shop` })]),
    });
    expect((await d.disagreements("shop"))[0]).toMatchObject({
      fact: "placement",
      live: "not running",
    });
  });

  it("says a declared image pin differs from the running one", async () => {
    const w = await world({ [H1]: [wl(H1, "shop", "web", "web:2")] });
    const d = createDriftService({
      sources: [createStubDesired("repo", [declared("repo", H1, "shop", [["web", "web:1"]])])],
      runtime: w.inventory,
      clock,
      catalog: () => catalogOf([entry("shop", { stack: `${H1}/shop` })]),
    });
    expect(await d.disagreements("shop")).toEqual([
      { service: "shop", fact: "image", stated: "web: web:1", live: "web: web:2" },
    ]);
  });

  it("is empty when nothing disagrees, with no catalog, no runtime, or a service with no stack placement", async () => {
    const w = await world({ [H1]: [wl(H1, "shop", "web", "web:1")] });
    const repo = createStubDesired("repo", [declared("repo", H1, "shop", [["web", "web:1"]])]);
    const ok = createDriftService({
      sources: [repo],
      runtime: w.inventory,
      clock,
      catalog: () =>
        catalogOf([entry("shop", { stack: `${H1}/shop` }), entry("vm", { vmid: 9001 })]),
    });
    expect(await ok.disagreements("shop")).toEqual([]);
    expect(await ok.disagreements("vm")).toEqual([]);
    expect(await ok.disagreements("unknown-service")).toEqual([]);
    expect(await svc([repo], w).disagreements("shop")).toEqual([]);
    const noRuntime = createDriftService({
      sources: [repo],
      clock,
      catalog: () => catalogOf([entry("shop", { stack: `${H1}/shop` })]),
    });
    expect(await noRuntime.disagreements("shop")).toEqual([]);
  });

  it("does not claim a disagreement about a host it cannot see", async () => {
    const w = await world({ [H1]: [] });
    rt(w, H1).failWith = "Unreachable";
    await w.inventory.refreshNow();
    const d = createDriftService({
      sources: [createStubDesired("repo", [])],
      runtime: w.inventory,
      clock,
      catalog: () => catalogOf([entry("shop", { stack: `${H1}/shop` })]),
    });
    expect(await d.disagreements("shop")).toEqual([]);
  });
});
