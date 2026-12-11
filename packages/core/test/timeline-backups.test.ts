import { describe, expect, it } from "vitest";
import { createBackupService } from "../src/app/backups.js";
import type { InventoryService, InventorySnapshot } from "../src/app/inventory.js";
import { createBackupEventSource } from "../src/app/timeline-backups.js";
import { DEFAULT_SUBJECTS_CONFIG } from "../src/domain/backups.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubBackupSource, sourceBackup } from "./support/stub-backup-source.js";

const HOUR = 3_600_000;
const t0 = Date.parse("2026-12-10T12:00:00.000Z");
const ago = (h: number) => new Date(t0 - h * HOUR);

const inventory: InventoryService = {
  start: () => undefined,
  stop: () => undefined,
  snapshot: (): InventorySnapshot => ({
    nodes: [],
    vms: [],
    confirmedAt: new Date(t0),
    stale: false,
  }),
  subscribe: () => () => undefined,
  refreshNow: async () => undefined,
};

const setup = () => {
  const hv = createStubBackupSource("hv");
  const arch = createStubBackupSource("arch", "archive");
  hv.backups = [
    sourceBackup("hv:1", "vm:101", ago(2)),
    sourceBackup("hv:2", "vm:101", ago(30), { outcome: "failed" }),
    sourceBackup("hv:3", "vm:102", ago(1), { outcome: "in-progress" }),
  ];
  arch.backups = [sourceBackup("db/1.tar", "service:db", ago(3))];
  const svc = createBackupService({
    sources: [hv, arch],
    inventory,
    subjectsConfig: DEFAULT_SUBJECTS_CONFIG,
    store: createMiniStore(),
    clock: () => new Date(t0),
  });
  const source = createBackupEventSource(svc);
  return { svc, hv, arch, source };
};

describe("BackupService.runs", () => {
  it("is empty before the first read and reports sources that were never read", () => {
    const { svc } = setup();
    expect(svc.runs()).toEqual({ runs: [], unreachable: ["hv", "arch"] });
  });

  it("lists every cached backup newest first, from the cache, without reading a source", async () => {
    const { svc, hv } = setup();
    await svc.refreshNow();
    const reads = hv.reads;
    const { runs, unreachable } = svc.runs();
    expect(unreachable).toEqual([]);
    expect(runs.map((r) => r.id)).toEqual(["hv:3", "hv:1", "db/1.tar", "hv:2"]);
    expect(runs[0]).toMatchObject({ sourceName: "hv", subject: "vm:102", outcome: "in-progress" });
    expect(hv.reads).toBe(reads);
  });

  it("keeps the last good backups of a source that is now down and names it", async () => {
    const { svc, arch } = setup();
    await svc.refreshNow();
    arch.down = true;
    await svc.refreshNow();
    const { runs, unreachable } = svc.runs();
    expect(unreachable).toEqual(["arch"]);
    expect(runs.map((r) => r.id)).toContain("db/1.tar");
  });
});

describe("backup event source", () => {
  it("maps backups to backup.run events with outcome, system actor, entity and link", async () => {
    const { svc, source } = setup();
    await svc.refreshNow();
    const { events } = await source.list({ limit: 50 });
    expect(events.map((e) => e.id)).toEqual([
      "backup:hv:hv:3",
      "backup:hv:hv:1",
      "backup:arch:db/1.tar",
      "backup:hv:hv:2",
    ]);
    expect(events[1]).toEqual({
      id: "backup:hv:hv:1",
      at: ago(2).toISOString(),
      kind: "backup.run",
      actor: { kind: "system" },
      via: null,
      summary: "Backup of vm:101: ok",
      entity: "vm:101",
      outcome: "ok",
      link: "/backups/vm%3A101",
      source: "hv",
    });
    expect(events[0]).toMatchObject({ outcome: "running", summary: "Backup of vm:102: running" });
    expect(events[3]).toMatchObject({ outcome: "failed", summary: "Backup of vm:101: failed" });
    expect(events[2]).toMatchObject({
      entity: "service:db",
      link: "/backups/service%3Adb",
      source: "arch",
    });
  });

  it("reports an unreachable backup source and still returns the others", async () => {
    const { svc, arch, source } = setup();
    await svc.refreshNow();
    arch.down = true;
    await svc.refreshNow();
    const res = await source.list({ limit: 50 });
    expect(res.unreachable).toEqual(["arch"]);
    expect(res.events.length).toBe(4);
  });

  it("reports sources not yet read rather than showing an empty list as complete", async () => {
    const { source } = setup();
    expect(await source.list({ limit: 10 })).toEqual({ events: [], unreachable: ["hv", "arch"] });
  });

  it("filters by entity, actor, kinds, window, before and limit", async () => {
    const { svc, source } = setup();
    await svc.refreshNow();
    const ids = async (q: Parameters<typeof source.list>[0]) =>
      (await source.list(q)).events.map((e) => e.id);

    expect(await ids({ limit: 50, entity: "vm:101" })).toEqual([
      "backup:hv:hv:1",
      "backup:hv:hv:2",
    ]);
    expect(await ids({ limit: 50, entity: "node:node-a" })).toEqual([]);
    expect(await ids({ limit: 50, actor: "system" })).toHaveLength(4);
    expect(await ids({ limit: 50, actor: "agent:key-example-01" })).toEqual([]);
    expect(await ids({ limit: 50, kinds: ["plan.proposed"] })).toEqual([]);
    expect(await ids({ limit: 50, kinds: ["backup.run", "plan.proposed"] })).toHaveLength(4);
    expect(await ids({ limit: 50, from: ago(3), to: ago(2) })).toEqual([
      "backup:hv:hv:1",
      "backup:arch:db/1.tar",
    ]);
    expect(
      await ids({ limit: 50, before: { at: ago(2).toISOString(), id: "backup:hv:hv:1" } }),
    ).toEqual(["backup:arch:db/1.tar", "backup:hv:hv:2"]);
    expect(await ids({ limit: 2 })).toEqual(["backup:hv:hv:3", "backup:hv:hv:1"]);
  });

  it("declares the one kind it serves", () => {
    expect(setup().source.kinds).toEqual(["backup.run"]);
  });
});
