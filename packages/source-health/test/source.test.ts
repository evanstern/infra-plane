import { createHealthService, createRuntimeInventoryService } from "@infra-plane/core";
import { createDemoHealth } from "@infra-plane/health-fake";
import { createDemoRuntimes } from "@infra-plane/runtime-fake";
import { describe, expect, it } from "vitest";
import { createHealthSource } from "../src/index.js";

const soon = () => new Date(Date.now() + 2000);
const fixed = new Date("2026-12-09T10:00:00Z");
const clock = () => fixed;

const vms = {
  snapshot: () => ({
    vms: [
      { ref: { node: "pve-example", vmid: 9001 }, name: "demo-web" },
      { ref: { node: "pve-example", vmid: 9002 }, name: "demo-db" },
    ] as never,
  }),
};

const make = async (opts: { sources?: boolean; runtime?: boolean } = {}) => {
  const demo = createDemoRuntimes({ clock });
  const runtime = createRuntimeInventoryService(
    demo.map((d) => ({ port: d.runtime, vmid: d.vmid })),
    { clock },
  );
  const health = createDemoHealth({ clock });
  const service = createHealthService(
    opts.sources === false
      ? {}
      : { checkSources: [{ port: health.checks }], metricsSources: [{ port: health.metrics }] },
    { clock, vms, ...(opts.runtime === false ? {} : { runtime }) },
  );
  await runtime.refreshNow();
  await service.refreshNow();
  const src = createHealthSource(service, { uiBaseUrl: "https://ui.example.internal/", clock });
  return { health, service, src, runtime };
};

const idOf = (key: string): string => `entity/${encodeURIComponent(key)}`;

describe("source-health", () => {
  it("declares live capabilities", async () => {
    expect((await make()).src.capabilities()).toEqual({
      currentVersion: true,
      versionBasis: "live",
      kind: "live",
    });
    expect((await make()).src.name).toBe("health");
  });

  it("puts the report first for a health word, then nothing unrelated", async () => {
    const { src } = await make();
    expect((await src.search("is anything down right now", soon()))[0]?.id).toBe("report");
    expect((await src.search("which monitors are failing", soon()))[0]?.id).toBe("report");
    expect(await src.search("what is the backup policy", soon())).toEqual([]);
  });

  it("finds an entity by a name in its checks or its key", async () => {
    const { src } = await make();
    const hits = await src.search("is the shop stack healthy", soon());
    expect(hits.map((h) => h.id)).toContain(idOf("stack:docker-example-01/shop"));
    const byCheck = await src.search("what about the cache check", soon());
    expect(byCheck.map((h) => h.id)).toContain(idOf("vm:9001"));
  });

  it("builds the report with sources and their read times, findings and non-up checks", async () => {
    const { src } = await make();
    const item = await src.fetch("report", soon());
    expect(item?.kind).toBe("live");
    expect(item?.title).toBe("Health report");
    const c = item?.content ?? "";
    expect(c).toContain("Health report:");
    expect(c).toContain(
      `source demo-checks | kind fake | reachable | Read: ${fixed.toISOString()}`,
    );
    expect(c).toContain("source runtime:docker-example-01");
    expect(c).toMatch(/check cache \| .*\| down/);
    expect(c).toMatch(/finding disk-pressure \| critical/);
    expect(c).toMatch(/finding logs-uncapped \| warning/);
    expect(c).toMatch(/host demo-web \| .*disk 91\.2%/);
    // Whole lines: every check line is self-contained.
    for (const line of c.split("\n").filter((l) => l.startsWith("check "))) {
      expect(line).toMatch(/ \| (down|flapping|silent|up) \| /);
    }
    expect(item?.ref).toMatchObject({
      locator: "live:report",
      version: fixed.toISOString(),
      url: "https://ui.example.internal/estate/reports/health",
    });
  });

  it("builds an entity item: its checks, findings and host metrics, with the worst state", async () => {
    const { src } = await make();
    const item = await src.fetch(idOf("vm:9001"), soon());
    const c = item?.content ?? "";
    expect(c).toContain("Health of vm:9001");
    expect(c).toContain("Worst state: down");
    expect(c).toMatch(/check cache \| .*\| down/);
    expect(c).toMatch(/finding logs-uncapped/);
    expect(c).toMatch(/host docker-example-01 \| .*cpu 14\.2%/);
    expect(c).not.toContain("demo-db");
  });

  it("says when a source is unreachable and which read the numbers come from", async () => {
    const { src, health, service } = await make();
    health.checks.setUnreachable(true);
    await service.refreshNow();
    const c = (await src.fetch("report", soon()))?.content ?? "";
    expect(c).toContain("source demo-checks | kind fake | unreachable");
    expect(c).toContain(`last good read ${fixed.toISOString()}`);
  });

  it("answers null for unknown, malformed and empty reads", async () => {
    const { src } = await make();
    expect(await src.fetch("nope", soon())).toBeNull();
    expect(await src.fetch("entity/%E0%A4%A", soon())).toBeNull();
    expect(await src.fetch("entity/banana", soon())).toBeNull();
    expect(await src.fetch(idOf("vm:4242"), soon())).toBeNull();
    const none = await make({ sources: false, runtime: false });
    expect(await none.src.fetch("report", soon())).toBeNull();
    expect(await none.src.search("is anything down", soon())).toEqual([]);
  });

  it("a live read is always current; an entity that is gone says so", async () => {
    const { src } = await make();
    const ref = { locator: "live:report", version: "2020-01-01T00:00:00.000Z", url: null };
    expect(await src.currentVersion(ref, soon())).toEqual({ known: true, version: ref.version });
    expect(
      await src.currentVersion({ ...ref, locator: `live:${idOf("vm:9001")}` }, soon()),
    ).toEqual({ known: true, version: ref.version });
    expect(
      await src.currentVersion({ ...ref, locator: `live:${idOf("vm:4242")}` }, soon()),
    ).toEqual({ known: false, reason: "gone" });
    expect(await src.currentVersion({ ...ref, locator: "live:what" }, soon())).toEqual({
      known: false,
      reason: "gone",
    });
  });

  it("without a base URL items carry no link", async () => {
    const { service } = await make();
    const src = createHealthSource(service, { clock });
    expect((await src.fetch("report", soon()))?.ref.url).toBeNull();
  });
});
