// Spec 065 T001: the expiry Inbox kinds (D8): upcoming (When you can), expiring (This week),
// expired and tunnel.down (Cannot wait). One item per subject, its kind moves as time passes, no
// write action, and a renewal clears it.

import type { HealthCheckView, HealthReportView } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createExpiryService } from "../src/app/expiry/service.js";
import type { HealthService } from "../src/app/health.js";
import { INBOX_KINDS } from "../src/app/inbox/kinds.js";
import { createInboxService } from "../src/app/inbox/service.js";
import { emptyBackups } from "./support/inbox-fixtures.js";
import { createMiniStore } from "./support/mini-store.js";
import { certItem, createStubExpiry, DAY } from "./support/stub-expiry.js";

const T0 = new Date("2026-12-12T12:00:00.000Z");

const setup = (health?: Pick<HealthService, "report">, renewable: string[] = []) => {
  let now = T0;
  const store = createMiniStore();
  const src = createStubExpiry(
    "tls-a",
    [certItem("tls-a", "wiki.example.internal", new Date(T0.getTime() + 20 * DAY), "vm:9001")],
    [{ id: "tls-a:tunnel:node-example", subject: "node-example", online: true, lastSeen: T0 }],
  );
  const expiry = createExpiryService({
    store,
    clock: () => now,
    sources: [src],
    renewableItems: () => renewable,
    tunnelDownAfterMinutes: 30,
  });
  const inbox = createInboxService({
    hypervisorLabel: "Test hypervisor",
    store,
    clock: () => now,
    backups: { state: () => emptyBackups(), refreshNow: async () => undefined } as never,
    inventory: { snapshot: () => ({ nodes: [], vms: [], confirmedAt: T0, stale: false }) },
    expiry,
    ...(health ? { health } : {}),
  });
  return {
    src,
    expiry,
    inbox,
    set: (d: Date) => {
      now = d;
    },
    at: (days: number) => new Date(T0.getTime() + days * DAY),
    collect: () => expiry.collect(new Date(now.getTime() + 600_000)),
    items: async () =>
      (await inbox.list()).groups.flatMap((g) => g.items.map((i) => [g.group, i] as const)),
  };
};

describe("registration", () => {
  it("registers the four kinds with the groups the spec fixes", () => {
    const by = (id: string) => INBOX_KINDS.find((k) => k.id === id)?.group;
    expect(by("expiry.upcoming")).toBe("when-you-can");
    expect(by("expiry.expiring")).toBe("this-week");
    expect(by("expiry.expired")).toBe("cannot-wait");
    expect(by("tunnel.down")).toBe("cannot-wait");
  });
});

describe("expiry kinds", () => {
  it("collects nothing without an expiry service or before the first reading", async () => {
    const s = setup();
    expect(await s.items()).toEqual([]);
  });

  it("moves one item through the groups as time passes", async () => {
    const s = setup();
    await s.collect();
    // 20 days left: inside the 30-day notice window, outside the 7-day soon window.
    const first = async (): Promise<[string, { id: string; kind: string; title: string }]> => {
      const rows = (await s.items()) as unknown as [
        string,
        { id: string; kind: string; title: string },
      ][];
      const row = rows[0];
      if (row === undefined) throw new Error("no inbox item");
      return row;
    };
    let [group, item] = await first();
    expect([group, item.kind, item.id]).toEqual([
      "when-you-can",
      "expiry.upcoming",
      "expiry.upcoming:tls-a:certificate:wiki.example.internal:443",
    ]);
    expect(item.title).toContain("wiki.example.internal:443 expires in 20 days");
    s.set(s.at(14));
    [group, item] = await first();
    expect([group, item.kind]).toEqual(["this-week", "expiry.expiring"]);
    s.set(s.at(21));
    [group, item] = await first();
    expect([group, item.kind]).toEqual(["cannot-wait", "expiry.expired"]);
    expect(item.title).toContain("expired 1 day ago");
    expect(await s.items()).toHaveLength(1);
  });

  it("carries the Expiry pill, the entity, a Health tab action and no write action", async () => {
    const s = setup();
    await s.collect();
    s.set(s.at(14));
    const [[, item]] = (await s.items()) as [[string, import("../src/domain/inbox.js").InboxItem]];
    expect(item.pill).toEqual({ family: "Expiry", state: "expiring" });
    expect(item.entity).toMatchObject({ kind: "vm", id: "9001", href: "/estate/vms/9001" });
    expect(item.action).toEqual({ label: "Open the Health tab", href: "/estate/vms/9001/health" });
    expect(item.secondary).toBeNull();
    expect(item.report.href).toBe("/estate/reports/expiry");
    expect(item.evidence.length).toBeGreaterThan(0);
  });

  it("opens the Expiry report for an unplaced subject", async () => {
    const s = setup();
    s.src.items = [certItem("tls-a", "free.example.internal", s.at(3))];
    await s.collect();
    const [[, item]] = (await s.items()) as [[string, import("../src/domain/inbox.js").InboxItem]];
    expect(item.action).toEqual({
      label: "Open the Expiry report",
      href: "/estate/reports/expiry",
    });
  });

  it("clears on a renewal (a later notAfter)", async () => {
    const s = setup();
    await s.collect();
    s.set(s.at(14));
    expect(await s.items()).toHaveLength(1);
    s.src.items = [certItem("tls-a", "wiki.example.internal", s.at(90), "vm:9001")];
    await s.collect();
    expect(await s.items()).toEqual([]);
  });

  it("follows the windows in force", async () => {
    const s = setup();
    await s.collect();
    await s.expiry.setWindows(
      { kind: "operator", subject: "o", issuer: "i" },
      { certificate: { noticeDays: 10 } },
      null,
    );
    expect(await s.items()).toEqual([]);
    await s.expiry.setWindows(
      { kind: "operator", subject: "o", issuer: "i" },
      { certificate: { noticeDays: 40, soonDays: 25 } },
      1,
    );
    const group = ((await s.items()) as unknown as [string][])[0]?.[0];
    expect(group).toBe("this-week");
  });

  it("makes a stale item visible in its evidence", async () => {
    const s = setup();
    await s.collect();
    s.src.failWith = { code: "Unreachable" } as never;
    await s.collect();
    const [[, item]] = (await s.items()) as [[string, import("../src/domain/inbox.js").InboxItem]];
    expect(item.evidence.some((e) => e.stale)).toBe(true);
  });
});

describe("tunnel.down", () => {
  it("appears under Cannot wait once last seen is older than the limit, and clears when seen again", async () => {
    const s = setup();
    s.src.tunnels = [
      {
        id: "tls-a:tunnel:node-example",
        subject: "node-example",
        online: false,
        lastSeen: new Date(T0.getTime() - 45 * 60_000),
      },
    ];
    s.src.items = [];
    await s.collect();
    const rows = await s.items();
    expect(rows.map(([g, i]) => [g, i.kind, i.id])).toEqual([
      ["cannot-wait", "tunnel.down", "tunnel.down:tls-a:tunnel:node-example"],
    ]);
    expect(rows[0]?.[1].pill).toEqual({ family: "Check", state: "down" });
    s.src.tunnels = [
      { id: "tls-a:tunnel:node-example", subject: "node-example", online: true, lastSeen: s.at(0) },
    ];
    await s.collect();
    expect(await s.items()).toEqual([]);
  });

  it("is not an item while the tunnel was seen inside the limit", async () => {
    const s = setup();
    s.src.items = [];
    s.src.tunnels = [
      {
        id: "tls-a:tunnel:node-example",
        subject: "node-example",
        online: false,
        lastSeen: new Date(T0.getTime() - 10 * 60_000),
      },
    ];
    await s.collect();
    expect(await s.items()).toEqual([]);
  });
});

// Spec 065 D9: the generated expiry detectors only push through alert routes. The Inbox shows the
// subject's expiry.* item, not a check.down or check.silent item next to it.
describe("generated expiry detectors", () => {
  const detector = (over: Partial<HealthCheckView>): HealthCheckView => ({
    id: "detectors:expiry:tls-a:wiki.example.internal:expired",
    source: "detectors",
    name: "expiry:tls-a:wiki.example.internal:expired",
    group: null,
    entity: null,
    kind: "detector",
    intervalSec: 60,
    state: "down",
    since: T0.toISOString(),
    last: null,
    history: [],
    ...over,
  });
  const reportOf = (checks: HealthCheckView[]): HealthReportView => ({
    checks,
    findings: [],
    metrics: [],
    sources: [
      {
        name: "detectors",
        kind: "detector",
        reachable: true,
        readAt: T0.toISOString(),
        error: null,
      },
    ],
  });

  it("yields no check.* item for a fired expiry detector, and the expiry item stays", async () => {
    const heartbeat = detector({
      id: "detectors:demo-heartbeat",
      name: "demo-heartbeat",
      entity: "vm:9003",
    });
    const checks = [
      detector({}),
      detector({ id: "detectors:expiry:x:soon", name: "expiry:x:soon", state: "silent" }),
      heartbeat,
    ];
    const s = setup({ report: () => reportOf(checks) });
    await s.collect();
    s.set(s.at(21));
    const ids = (await s.items()).map(([, i]) => i.id);
    expect(ids.filter((id) => id.startsWith("check."))).toEqual([
      "check.down:detectors:demo-heartbeat",
    ]);
    expect(ids.some((id) => id.startsWith("expiry."))).toBe(true);
  });
});

describe("renewable certificates (spec 111)", () => {
  const id = "tls-a:certificate:wiki.example.internal:443";

  it("offers Renew first on an expiring or expired item a renewal entry covers", async () => {
    const s = setup(undefined, [id]);
    await s.collect();
    s.set(s.at(14));
    const rows = await s.items();
    const item = rows[0]?.[1];
    expect(item?.kind).toBe("expiry.expiring");
    expect(item?.action).toEqual({
      label: "Renew",
      href: `/estate/reports/expiry?plan=cert.renew&item=${encodeURIComponent(id)}`,
    });
    expect(item?.secondary).toEqual({
      label: "Open the Health tab",
      href: "/estate/vms/9001/health",
    });
    s.set(s.at(21));
    expect((await s.items())[0]?.[1].action.label).toBe("Renew");
  });

  it("does not offer Renew while the item is only upcoming, or when no entry covers it", async () => {
    const covered = setup(undefined, [id]);
    await covered.collect();
    expect((await covered.items())[0]?.[1].action.label).toBe("Open the Health tab");
    const plain = setup();
    await plain.collect();
    plain.set(plain.at(14));
    expect((await plain.items())[0]?.[1].action.label).toBe("Open the Health tab");
    expect((await plain.items())[0]?.[1].secondary).toBeNull();
  });

  it("the item leaves the Inbox once a renewal moves its date out of the window", async () => {
    const s = setup(undefined, [id]);
    await s.collect();
    s.set(s.at(14));
    expect(await s.items()).toHaveLength(1);
    s.src.items = s.src.items.map((i) => ({ ...i, notAfter: s.at(104) }));
    await s.collect();
    expect(await s.items()).toHaveLength(0);
  });
});
