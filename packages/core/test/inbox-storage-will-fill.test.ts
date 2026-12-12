// T012: the storage.will-fill Inbox kind (spec 060, contracts/surfaces.md): This week, a Capacity
// pill, evidence rows, the chart body and the next action.
import { type ForecastDetail, inboxItemSchema, type StorageSubject } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { INBOX_KINDS } from "../src/app/inbox/kinds.js";
import { createInboxService } from "../src/app/inbox/service.js";
import type { StorageFact } from "../src/app/inbox/types.js";
import { inboxItemJson } from "../src/app/inbox/views.js";
import type { InboxItem } from "../src/domain/inbox.js";
import { ago, backupState, ctxOf, DAY, HOUR, NOW } from "./support/inbox-fixtures.js";
import { createMiniStore } from "./support/mini-store.js";

const GB = 1_000_000_000;

const kind = INBOX_KINDS.find((k) => k.id === "storage.will-fill");

const points = (n: number, perDay: number, total: number) =>
  Array.from({ length: n }, (_, i) => {
    const days = (n - 1 - i) / 4;
    return {
      at: new Date(NOW.getTime() - days * DAY).toISOString(),
      usedBytes: 1500 * GB - days * perDay,
      totalBytes: total,
    };
  });

const forecast = (over: Partial<ForecastDetail> = {}): ForecastDetail => ({
  subject: "share:nas-a/media",
  method: "linear",
  windowDays: 30,
  horizonDays: 90,
  samples: 120,
  spanDays: 30,
  slopeBytesPerDay: 12.5 * GB,
  fillDate: new Date(NOW.getTime() + 40 * DAY).toISOString(),
  usedPct: 75,
  state: "filling",
  points: points(120, 12.5 * GB, 2000 * GB),
  ...over,
});

const shareSubject = (over: Partial<StorageSubject> = {}): StorageSubject =>
  ({
    type: "share",
    key: "share:nas-a/media",
    instance: "nas-a",
    name: "media",
    volume: null,
    protocols: ["nfs"],
    usedBytes: 1500 * GB,
    quotaBytes: 2000 * GB,
    capacity: "filling",
    fillDate: new Date(NOW.getTime() + 40 * DAY).toISOString(),
    mounts: [],
    at: ago(HOUR).toISOString(),
    ...over,
  }) as StorageSubject;

const fact = (over: Partial<StorageFact> = {}): StorageFact => ({
  subject: shareSubject(),
  forecast: forecast(),
  stale: false,
  ...over,
});

const collect = async (facts?: StorageFact[]) =>
  [
    ...(await (kind as NonNullable<typeof kind>).collect(ctxOf(facts ? { storage: facts } : {}))),
  ] as InboxItem[];

describe("storage.will-fill", () => {
  it("is registered in This week", () => {
    expect(kind?.group).toBe("this-week");
  });

  it("collects nothing without storage, and nothing for ok or unknown subjects", async () => {
    expect(await collect()).toEqual([]);
    expect(
      await collect([
        fact({ forecast: forecast({ state: "ok" }) }),
        fact({ forecast: forecast({ state: "unknown", fillDate: null }) }),
      ]),
    ).toEqual([]);
  });

  it("gives a filling share a Capacity pill, a dated title and the next action", async () => {
    const [item] = await collect([fact()]);
    const date = new Date(NOW.getTime() + 40 * DAY).toISOString().slice(0, 10);
    expect(item).toMatchObject({
      id: "storage.will-fill:share:nas-a/media",
      kind: "storage.will-fill",
      group: "this-week",
      pill: { family: "Capacity", state: "filling" },
      title: `nas-a/media will fill around ${date}`,
      entity: {
        kind: "share",
        id: "share:nas-a/media",
        name: "nas-a/media",
        href: "/estate/shares/nas-a/media",
      },
      action: { label: "Open the share", href: "/estate/shares/nas-a/media" },
      report: { label: "Storage report", href: "/estate/reports/storage" },
      secondary: null,
      note: null,
    });
    expect(item?.rankReason).toMatch(/^This week:/);
    expect(item?.fingerprint).toMatch(/^[0-9a-f]{32}$/);
  });

  it("states a full subject as its percent", async () => {
    const [item] = await collect([
      fact({
        subject: shareSubject({ capacity: "full" }),
        forecast: forecast({ state: "full", usedPct: 96.4, fillDate: null }),
      }),
    ]);
    expect(item?.pill).toEqual({ family: "Capacity", state: "full" });
    expect(item?.title).toBe("nas-a/media is 96% full");
  });

  it("carries evidence rows: used, total, slope per day, window and read time", async () => {
    const [item] = await collect([fact()]);
    const facts = item?.evidence.map((r) => r.fact) ?? [];
    expect(facts).toEqual([
      expect.stringMatching(/^Used: 1\.5 TB \(75%\)/),
      expect.stringMatching(/^Total: 2 TB/),
      expect.stringMatching(/^Growth: 12\.5 GB a day/),
      expect.stringMatching(/^Window: 30 days, 120 samples/),
      expect.stringMatching(/^Newest sample read at /),
    ]);
    expect(item?.evidence.every((r) => r.source === "storage: nas-a" && !r.stale)).toBe(true);
  });

  it("marks the evidence stale when the instance was not readable", async () => {
    const [item] = await collect([fact({ stale: true })]);
    expect(item?.evidence.every((r) => r.stale)).toBe(true);
  });

  it("carries the chart as the body: used, a dashed forecast, the total as the threshold", async () => {
    const [item] = await collect([fact()]);
    const body = item?.body;
    expect(body?.kind).toBe("chart");
    if (body?.kind !== "chart") return;
    const c = body.chart;
    expect(c.unit).toBe("GB");
    expect(c.threshold).toEqual({ label: "Total", value: 2000 });
    expect(c.series.map((s) => s.label)).toEqual(["Used", "Forecast"]);
    expect(c.series[0]?.points.length).toBeGreaterThan(10);
    expect(c.series[0]?.points.length).toBeLessThanOrEqual(120);
    const f = c.series[1]?.points ?? [];
    expect(f).toHaveLength(2);
    expect(f[1]?.v).toBe(2000);
    expect(c.lastValueText).toBe("1.5 TB of 2 TB used (75%)");
    expect(c.table.rows.length).toBe(c.series[0]?.points.length);
  });

  it("reaches only to the horizon when the fill date lies beyond it", async () => {
    const [item] = await collect([
      fact({
        forecast: forecast({
          slopeBytesPerDay: 2 * GB,
          fillDate: new Date(NOW.getTime() + 200 * DAY).toISOString(),
        }),
      }),
    ]);
    const b = item?.body;
    if (b?.kind !== "chart") throw new Error("no chart");
    const end = b.chart.series[1]?.points[1];
    expect(Date.parse(end?.t as string)).toBe(NOW.getTime() + 90 * DAY);
    expect(end?.v).toBeLessThan(2000);
  });

  it("names a VM disk and opens the VM", async () => {
    const [item] = await collect([
      fact({
        subject: {
          type: "vm-disk",
          key: "vm:9001/disk",
          vm: 9001,
          name: "demo-web",
          usedBytes: 80 * GB,
          totalBytes: 100 * GB,
          capacity: "filling",
          fillDate: new Date(NOW.getTime() + 10 * DAY).toISOString(),
          at: NOW.toISOString(),
        },
        forecast: forecast({ subject: "vm:9001/disk" }),
      }),
    ]);
    expect(item?.id).toBe("storage.will-fill:vm:9001/disk");
    expect(item?.title).toMatch(/^demo-web disk will fill around /);
    expect(item?.entity).toMatchObject({ kind: "vm", id: "9001", href: "/estate/vms/9001" });
    expect(item?.action).toEqual({ label: "Open the VM", href: "/estate/vms/9001" });
    expect(item?.evidence[0]?.source).toBe("storage: VM disk");
  });

  it("opens the Storage report for a volume, which has no page", async () => {
    const [item] = await collect([
      fact({
        subject: {
          type: "volume",
          key: "volume:nas-a/volume_1",
          instance: "nas-a",
          name: "Volume 1",
          status: "normal",
          usedBytes: 7000 * GB,
          totalBytes: 8000 * GB,
          capacity: "filling",
          fillDate: new Date(NOW.getTime() + 10 * DAY).toISOString(),
          at: NOW.toISOString(),
        },
        forecast: forecast({ subject: "volume:nas-a/volume_1" }),
      }),
    ]);
    expect(item?.title).toMatch(/^nas-a\/Volume 1 will fill around /);
    expect(item?.action.href).toBe("/estate/reports/storage");
    expect(item?.action.label).toBe("Open the Storage report");
  });

  it("keeps the fingerprint while the facts hold and changes it with the state", async () => {
    const [a] = await collect([fact()]);
    const [b] = await collect([fact()]);
    const [c] = await collect([
      fact({
        subject: shareSubject({ capacity: "full" }),
        forecast: forecast({ state: "full", usedPct: 96 }),
      }),
    ]);
    expect(a?.fingerprint).toBe(b?.fingerprint);
    expect(c?.fingerprint).not.toBe(a?.fingerprint);
  });
});

describe("storage.will-fill through the Inbox service", () => {
  const service = (storage: Parameters<typeof createInboxService>[0]["storage"]) =>
    createInboxService({
      store: createMiniStore(),
      clock: () => NOW,
      hypervisorLabel: "Test hypervisor",
      backups: { state: () => backupState([]), refreshNow: async () => undefined },
      inventory: { snapshot: () => ({ nodes: [], vms: [], confirmedAt: ago(HOUR), stale: false }) },
      ...(storage ? { storage } : {}),
    });
  const report = (reachable: boolean) => ({
    subjects: [
      shareSubject(),
      shareSubject({ key: "share:nas-a/data", name: "data", capacity: "ok", fillDate: null }),
    ],
    instances: [
      {
        name: "nas-a",
        kind: "fake",
        capabilities: { volumes: true, shares: true, quotas: true },
        reachable,
        lastReadAt: null,
        error: null,
        lastScanAt: null,
        nextScanAt: null,
        scanning: false,
        accessMode: null,
        account: null,
        shareCount: 0,
        hiddenCount: 0,
      },
    ],
    readAt: NOW.toISOString(),
  });

  it("lists one This week item with a body that satisfies the wire schema", async () => {
    const svc = service({ report: async () => report(true), forecast: async () => forecast() });
    const list = await svc.list();
    const week = list.groups.find((g) => g.group === "this-week");
    expect(week?.items.map((i) => i.id)).toEqual(["storage.will-fill:share:nas-a/media"]);
    const json = inboxItemJson(week?.items[0] as InboxItem);
    expect(inboxItemSchema.safeParse(json).success).toBe(true);
    expect(json.body?.kind).toBe("chart");
    expect((await svc.item("storage.will-fill:share:nas-a/media")).item.body?.kind).toBe("chart");
  });

  it("marks the evidence stale when the instance is unreachable", async () => {
    const svc = service({ report: async () => report(false), forecast: async () => forecast() });
    const item = (await svc.item("storage.will-fill:share:nas-a/media")).item;
    expect(item.evidence.every((r) => r.stale)).toBe(true);
  });

  it("lists nothing when storage is absent or its read fails", async () => {
    expect((await service(undefined).list()).counts.total).toBe(0);
    const failing = service({
      report: async () => {
        throw new Error("down");
      },
      forecast: async () => forecast(),
    });
    expect((await failing.list()).counts.total).toBe(0);
  });
});
