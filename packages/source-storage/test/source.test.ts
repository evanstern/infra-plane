import { createStorageService } from "@infra-plane/core";
import { createDemoMounts } from "@infra-plane/mount-fake";
import { createDemoStorage, demoCapacityHistory } from "@infra-plane/storage-fake";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { createStorageSource } from "../src/index.js";

const soon = () => new Date(Date.now() + 2000);
const fixed = new Date("2026-12-09T10:00:00Z");
const clock = () => fixed;

const make = async (opts: { configured?: boolean } = {}) => {
  const store = createMemoryStore();
  for (const [i, s] of demoCapacityHistory({ now: fixed }).entries()) {
    await store.put("capacity-sample", {
      id: `urn:infra-plane:capacity-sample:seed-${i}`,
      version: 1,
      createdAt: s.at,
      subject: s.subject,
      usedBytes: s.usedBytes,
      totalBytes: s.totalBytes,
      at: s.at.toISOString(),
    });
  }
  const demo = createDemoStorage({ clock });
  const mounts = createDemoMounts({ clock });
  const service = createStorageService({
    clock,
    store,
    instances: opts.configured === false ? [] : demo.instances,
    probes: opts.configured === false ? [] : [{ port: mounts.probe }],
    mounts: opts.configured === false ? [] : mounts.mounts,
    vms: {
      snapshot: () => ({
        vms: [{ ref: { vmid: 9001 }, name: "demo-web", disk: { max: 100_000_000_000 } }],
      }),
    },
  });
  await service.refreshNow();
  const src = createStorageSource(service, { uiBaseUrl: "https://ui.example.internal/", clock });
  return { demo, mounts, service, src };
};

const shareId = (instance: string, name: string): string =>
  `share/${encodeURIComponent(instance)}/${encodeURIComponent(name)}`;

describe("source-storage", () => {
  it("declares live capabilities and a name", async () => {
    const { src } = await make();
    expect(src.capabilities()).toEqual({
      currentVersion: true,
      versionBasis: "live",
      kind: "live",
    });
    expect(src.name).toBe("storage");
  });

  it("puts the report first for a storage word, then nothing unrelated", async () => {
    const { src } = await make();
    expect((await src.search("which shares are filling up", soon()))[0]?.id).toBe("report");
    expect((await src.search("is the nas reachable", soon()))[0]?.id).toBe("report");
    expect(await src.search("what is the backup policy", soon())).toEqual([]);
  });

  it("finds a share by its name", async () => {
    const { src } = await make();
    const hits = await src.search("when will media fill", soon());
    expect(hits.map((h) => h.id)).toContain(shareId("nas-a", "media"));
    expect(hits[0]?.rank).toBe(1);
  });

  it("builds the report: instances with read times, shares with state and fill date, mounts", async () => {
    const { src } = await make();
    const item = await src.fetch("report", soon());
    expect(item?.kind).toBe("live");
    expect(item?.title).toBe("Storage report");
    const text = item?.content ?? "";
    expect(text).toContain("instance nas-a | kind fake | reachable");
    expect(text).toContain(`Read: ${fixed.toISOString()}`);
    expect(text).toMatch(/share nas-a\/media .*filling/);
    expect(text).toMatch(/fills around \d{4}-\d{2}-\d{2}/);
    expect(text).toContain("web-01.example.internal:/mnt/media ok");
    expect(text).toMatch(/volume nas-a\/Volume 1/);
    expect(item?.ref).toEqual({
      locator: "live:report",
      version: fixed.toISOString(),
      url: "https://ui.example.internal/estate/reports/storage",
    });
  });

  it("builds one share with its forecast and mounts, and a link to its page", async () => {
    const { src } = await make();
    const item = await src.fetch(shareId("nas-a", "media"), soon());
    const text = item?.content ?? "";
    expect(text).toContain("Share nas-a/media");
    expect(text).toMatch(/Capacity: filling/);
    expect(text).toMatch(/Growth: .* a day/);
    expect(text).toContain("Mount web-01.example.internal:/mnt/media (ro): ok");
    expect(item?.ref.url).toBe("https://ui.example.internal/estate/shares/nas-a/media");
    expect(await src.fetch(shareId("nas-a", "nope"), soon())).toBeNull();
    expect(await src.fetch("share/%E0%A4%A", soon())).toBeNull();
  });

  it("says an unreachable instance is unreachable and when it was last read, and a stale mount is stale", async () => {
    const { src, demo, mounts, service } = await make();
    demo.instances[0]?.setUnreachable(true);
    mounts.probe.setState("web-01.example.internal", "/mnt/media", "stale");
    await service.refreshNow();
    const text = (await src.fetch("report", soon()))?.content ?? "";
    expect(text).toMatch(/instance nas-a \| kind fake \| unreachable \| last good read /);
    expect(text).toContain("web-01.example.internal:/mnt/media stale");
  });

  it("has no items when no storage is configured", async () => {
    const { src } = await make({ configured: false });
    expect(await src.fetch("report", soon())).toBeNull();
    expect(await src.search("shares", soon())).toEqual([]);
  });

  it("is always current while the thing exists", async () => {
    const { src } = await make();
    const item = await src.fetch(shareId("nas-a", "media"), soon());
    if (!item) throw new Error("no item");
    expect(await src.currentVersion(item.ref, soon())).toEqual({
      known: true,
      version: item.ref.version,
    });
    expect(
      await src.currentVersion(
        { locator: `live:${shareId("nas-a", "nope")}`, version: "x", url: null },
        soon(),
      ),
    ).toEqual({ known: false, reason: "gone" });
    expect(
      await src.currentVersion({ locator: "live:report", version: "x", url: null }, soon()),
    ).toEqual({ known: true, version: "x" });
  });
});
