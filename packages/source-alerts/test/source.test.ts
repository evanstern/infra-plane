import { createGenericFormat } from "@infra-plane/alerts-intake";
import { createAlertService, createDetectorService } from "@infra-plane/core";
import { createFakeNotifier } from "@infra-plane/notifier-fake";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { createAlertsSource } from "../src/index.js";

const soon = () => new Date(Date.now() + 2000);
const fixed = new Date("2026-12-11T10:00:00Z");
const clock = () => fixed;

const make = async (withAlerts = true) => {
  const store = createMemoryStore();
  const detectors = createDetectorService({
    store,
    clock,
    detectors: [
      { name: "cron-sync", kind: "heartbeat", entity: "stack:example/sync", every: "1h" },
    ],
  });
  await detectors.evaluateNow();
  const service = createAlertService({
    store,
    clock,
    senders: [{ name: "uptime", format: createGenericFormat(), token: "t", staleAfterMs: null }],
    notifiers: [{ port: createFakeNotifier({ name: "phone" }), linkBase: null }],
    routes: [],
    detectors,
    newId: () => "g1",
  });
  if (withAlerts) {
    await service.ingest("uptime", {
      alerts: [
        {
          id: "disk",
          status: "firing",
          name: "Disk almost full",
          severity: "critical",
          summary: "92% used",
          entity: "stack:example/shop",
        },
      ],
    });
  }
  const src = createAlertsSource(service, {
    uiBaseUrl: "https://ui.example.internal/",
    clock,
    detectors,
  });
  return { src, service };
};

describe("source-alerts", () => {
  it("declares live capabilities and a name", async () => {
    const { src } = await make();
    expect(src.name).toBe("alerts");
    expect(src.capabilities()).toEqual({
      currentVersion: true,
      versionBasis: "live",
      kind: "live",
    });
  });

  it("puts the report first for an alert word, then nothing unrelated", async () => {
    const { src } = await make();
    expect((await src.search("are any alerts firing", soon()))[0]?.id).toBe("report");
    expect(await src.search("what is the backup policy", soon())).toEqual([]);
  });

  it("finds a group by its entity or an alert's name", async () => {
    const { src } = await make();
    expect((await src.search("what is wrong with the shop", soon())).map((h) => h.id)).toEqual([
      "group/g1",
    ]);
    expect((await src.search("disk almost full", soon())).map((h) => h.id)).toContain("group/g1");
  });

  it("reads the report with open groups and detectors, as of the read time", async () => {
    const { src } = await make();
    const report = await src.fetch("report", soon());
    expect(report?.kind).toBe("live");
    expect(report?.ref.version).toBe(fixed.toISOString());
    expect(report?.ref.locator).toBe("live:report");
    expect(report?.content).toContain("1 open groups");
    expect(report?.content).toContain("alert Disk almost full | sender uptime | firing | critical");
    expect(report?.content).toContain("detector cron-sync | heartbeat");
  });

  it("reads one group with a link to its Inbox item", async () => {
    const { src } = await make();
    const g = await src.fetch("group/g1", soon());
    expect(g?.title).toBe("Alert group on stack:example/shop");
    expect(g?.ref.url).toBe("https://ui.example.internal/inbox/alert.group%3Ag1");
    expect(g?.content).toContain("92% used");
    expect(await src.fetch("group/missing", soon())).toBeNull();
    expect(await src.fetch("nonsense", soon())).toBeNull();
  });

  it("says a report with no groups is empty rather than missing, and still offers it", async () => {
    const { src } = await make(false);
    expect((await src.fetch("report", soon()))?.content).toContain("0 open groups");
    expect(await src.search("any alerts", soon())).toHaveLength(1);
  });

  it("is always current for the report; gone for a group that does not exist", async () => {
    const { src } = await make();
    const report = await src.fetch("report", soon());
    const group = await src.fetch("group/g1", soon());
    if (!report || !group) throw new Error("expected items");
    expect(await src.currentVersion(report.ref, soon())).toEqual({
      known: true,
      version: report.ref.version,
    });
    expect(await src.currentVersion(group.ref, soon())).toEqual({
      known: true,
      version: group.ref.version,
    });
    expect(await src.currentVersion({ ...group.ref, locator: "live:group/zzz" }, soon())).toEqual({
      known: false,
      reason: "gone",
    });
  });
});
