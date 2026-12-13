// T007: the coverage service (spec 046, research R3): columns exist only when their source is
// configured; each cell carries family, state, label, href and a reason; rows sort by gaps, then name.
import type { BackupFlag, CheckState } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  type CatalogEntry,
  type CatalogService,
  type CoverageServiceOptions,
  createCoverageService,
  type Workload,
} from "../src/index.js";

const NOW = new Date("2026-12-11T12:00:00.000Z");

const entry = (name: string, over: Partial<CatalogEntry> = {}): CatalogEntry => ({
  name,
  displayName: null,
  purpose: "",
  placement: { stack: "docker-example-01/shop" },
  docs: [{ title: "Runbook", ref: "https://wiki.example.internal/shop" }],
  backup: { expected: "subject", subject: `service:${name}` },
  notes: "",
  version: 1,
  updatedAt: NOW,
  updatedBy: null,
  sourceId: null,
  ...over,
});

const catalogOf = (entries: CatalogEntry[], unreachable: string | null = null): CatalogService =>
  ({
    sourceName: "cat",
    writable: () => true,
    list: async () => ({ entries, unreadable: [], readAt: NOW, unreachable }),
    get: async () => null,
    put: async () => entries[0],
  }) as never;

const wl = (id: string, over: Partial<Workload> = {}): Workload => ({
  host: "docker-example-01",
  stack: "shop",
  id,
  name: id,
  image: { ref: "registry.example.internal/shop:1.2.3", digest: "sha256:aaa" },
  state: "running",
  health: null,
  startedAt: null,
  restartCount: 0,
  logCap: { maxBytes: 10_000_000 },
  observedAt: NOW,
  ...over,
});

const withoutCap = (w: Workload): Workload => {
  const { logCap: _l, ...rest } = w;
  return rest;
};

const runtimeOf = (stacks: Record<string, Workload[]>) =>
  ({
    hosts: () => [{ name: "docker-example-01", reachable: true, readAt: NOW, vmid: null }],
    stack: (host: string, stack: string) =>
      host === "docker-example-01" && stacks[stack]
        ? { host, name: stack, workloads: stacks[stack] }
        : null,
  }) as never;

const subject = (
  key: string,
  over: { flags?: BackupFlag[]; verification?: string | null; passed?: boolean } = {},
) => ({
  subject: { key },
  flags: over.flags ?? [],
  newest:
    over.verification === null
      ? null
      : { verification: { state: over.verification ?? "verified" } },
  proof: { newestPassed: over.passed === false ? null : { outcome: "passed" } },
});
const backupsOf = (subjects: ReturnType<typeof subject>[]) =>
  ({
    state: () => ({
      sources: [{ name: "pbs", reachable: true, lastReadAt: NOW, error: null }],
      subjects,
      readAt: NOW,
    }),
  }) as never;

const healthOf = (worst: Record<string, CheckState>) =>
  ({
    worstByEntity: () => new Map(Object.entries(worst)),
    report: () => ({
      checks: [],
      findings: [],
      metrics: [],
      sources: [
        { name: "gatus", kind: "gatus", reachable: true, readAt: NOW.toISOString(), error: null },
      ],
    }),
  }) as never;

const make = (entries: CatalogEntry[], over: Partial<CoverageServiceOptions> = {}) =>
  createCoverageService({ catalog: catalogOf(entries), clock: () => NOW, ...over });

const cell = (
  cov: Awaited<ReturnType<ReturnType<typeof make>["get"]>>,
  svc: string,
  column: string,
) => cov.rows.find((r) => r.service === svc)?.cells.find((c) => c.column === column);

describe("coverage columns", () => {
  it("has only the Documented column when no other source is configured", async () => {
    const cov = await make([entry("shop")]).get();
    expect(cov.columns).toEqual(["documented"]);
    expect(cov.rows[0]?.cells.map((c) => c.column)).toEqual(["documented"]);
  });

  it("adds each column when its source exists", async () => {
    const cov = await make([entry("shop")], {
      health: healthOf({}),
      backups: backupsOf([]),
      runtime: runtimeOf({ shop: [wl("a")] }),
    }).get();
    expect(cov.columns).toEqual([
      "monitored",
      "backed-up",
      "restore-tested",
      "documented",
      "image-pinned",
      "log-capped",
    ]);
  });

  it("serves no rows and no columns for an empty catalog, and lists the sources read", async () => {
    const cov = await make([], { health: healthOf({}) }).get();
    expect(cov.rows).toEqual([]);
    expect(cov.sources.map((s) => s.name)).toEqual(["cat", "gatus"]);
    expect(cov.sources[0]).toMatchObject({ reachable: true, readAt: NOW.toISOString() });
  });

  it("marks the catalog source unreachable when its read failed", async () => {
    const cov = await createCoverageService({
      catalog: catalogOf([], "down"),
      clock: () => NOW,
    }).get();
    expect(cov.sources[0]).toMatchObject({ name: "cat", reachable: false });
  });
});

describe("monitored", () => {
  it("is the worst check state of the placement entity, in the Check family", async () => {
    const cov = await make([entry("shop")], {
      health: healthOf({ "stack:docker-example-01/shop": "flapping" }),
    }).get();
    expect(cell(cov, "shop", "monitored")).toMatchObject({
      family: "check",
      state: "flapping",
      href: "/estate/services/shop/health",
      reason: null,
    });
  });

  it("is a gap with no checks", async () => {
    const cov = await make([entry("shop")], { health: healthOf({}) }).get();
    expect(cell(cov, "shop", "monitored")).toMatchObject({ family: "coverage", state: "gap" });
    expect(cell(cov, "shop", "monitored")?.reason).toBeTruthy();
  });

  it("prefers a check placed on the service itself", async () => {
    const cov = await make([entry("shop")], {
      health: healthOf({ "service:shop": "up", "stack:docker-example-01/shop": "down" }),
    }).get();
    expect(cell(cov, "shop", "monitored")?.state).toBe("up");
  });
});

describe("backed up and restore tested", () => {
  it("uses the worst flag of its kind, in the Backup flag family, as a gap", async () => {
    const cov = await make([entry("shop")], {
      backups: backupsOf([
        subject("service:shop", { flags: ["overdue", "size-drop", "unproven"] }),
      ]),
    }).get();
    expect(cell(cov, "shop", "backed-up")).toMatchObject({
      family: "backup-flag",
      state: "overdue",
      href: "/estate/services/shop/backups",
    });
    expect(cell(cov, "shop", "restore-tested")).toMatchObject({
      family: "backup-flag",
      state: "unproven",
    });
    expect(cov.rows[0]?.gaps).toBe(2);
  });

  it("turns the Backed up cell bad for the unscheduled flag (spec 109)", async () => {
    const cov = await make([entry("shop")], {
      backups: backupsOf([subject("service:shop", { flags: ["unscheduled"] })]),
    }).get();
    expect(cell(cov, "shop", "backed-up")).toMatchObject({
      family: "backup-flag",
      state: "unscheduled",
      label: "Not scheduled",
    });
    expect(cov.rows[0]?.gaps).toBeGreaterThanOrEqual(1);
  });

  it("falls back to the newest verification state, and to 'passed' for a proven restore", async () => {
    const cov = await make([entry("shop")], {
      backups: backupsOf([subject("service:shop")]),
    }).get();
    expect(cell(cov, "shop", "backed-up")).toMatchObject({
      family: "verification",
      state: "verified",
    });
    expect(cell(cov, "shop", "restore-tested")).toMatchObject({
      family: "restore-proof",
      state: "passed",
    });
    expect(cov.rows[0]?.gaps).toBe(0);
  });

  it("is not-applicable when the catalog says no backup is expected", async () => {
    const cov = await make(
      [entry("proxy", { backup: { expected: "none", reason: "Rebuilt from source." } })],
      { backups: backupsOf([]) },
    ).get();
    for (const column of ["backed-up", "restore-tested"]) {
      expect(cell(cov, "proxy", column)).toMatchObject({
        family: "coverage",
        state: "not-applicable",
        reason: "Rebuilt from source.",
      });
    }
    expect(cov.rows[0]?.gaps).toBe(0);
  });

  it("defaults the subject to service:<name>, and is a gap when the backup service does not know it", async () => {
    const cov = await make([entry("shop", { backup: null })], {
      backups: backupsOf([subject("service:shop")]),
    }).get();
    expect(cell(cov, "shop", "backed-up")?.state).toBe("verified");
    const unknown = await make([entry("shop", { backup: null })], { backups: backupsOf([]) }).get();
    expect(cell(unknown, "shop", "backed-up")).toMatchObject({ family: "coverage", state: "gap" });
    expect(cell(unknown, "shop", "restore-tested")).toMatchObject({ state: "gap" });
  });

  it("is a gap when the subject has no backup and no restore proof but carries no flag", async () => {
    const cov = await make([entry("shop")], {
      backups: backupsOf([subject("service:shop", { verification: null, passed: false })]),
    }).get();
    expect(cell(cov, "shop", "backed-up")).toMatchObject({ family: "coverage", state: "gap" });
    expect(cell(cov, "shop", "restore-tested")).toMatchObject({ family: "coverage", state: "gap" });
  });
});

describe("documented", () => {
  it("is covered with one resolving doc, a gap with none", async () => {
    const cov = await make([entry("a"), entry("b", { docs: [] })]).get();
    expect(cell(cov, "a", "documented")).toMatchObject({
      family: "coverage",
      state: "covered",
      href: "/estate/services/a/docs",
    });
    expect(cell(cov, "b", "documented")).toMatchObject({ state: "gap" });
  });

  it("is a gap when no doc ref resolves (the context engine's check)", async () => {
    const cov = await make([entry("a", { docs: [{ title: "x", ref: "akashic:gone" }] })], {
      docResolves: (ref) => ref !== "akashic:gone",
    }).get();
    expect(cell(cov, "a", "documented")).toMatchObject({ state: "gap" });
  });

  it("does not count a ref that is neither a URL nor akashic:<id>", async () => {
    const cov = await make([entry("a", { docs: [{ title: "x", ref: "just words" }] })]).get();
    expect(cell(cov, "a", "documented")?.state).toBe("gap");
  });
});

describe("image pinned", () => {
  const pinned = async (image: Workload["image"], extra: Workload[] = []) => {
    const cov = await make([entry("shop")], {
      runtime: runtimeOf({ shop: [wl("a", { image }), ...extra] }),
    }).get();
    return cell(cov, "shop", "image-pinned");
  };

  it.each([
    ["registry.example.internal/shop:1.2.3", "covered"],
    ["shop:stable", "covered"],
    ["registry.example.internal:5000/shop:1", "covered"],
    ["shop@sha256:abc", "covered"],
    ["shop:1@sha256:abc", "covered"],
    ["shop:latest", "gap"],
    ["shop", "gap"],
    ["registry.example.internal:5000/shop", "gap"],
  ])("%s is %s", async (ref, state) => {
    expect((await pinned({ ref, digest: null }))?.state).toBe(state);
  });

  it("is a gap when any workload is unpinned, with the offending image in the reason", async () => {
    const c = await pinned({ ref: "shop:1", digest: null }, [
      wl("b", { image: { ref: "worker:latest", digest: null } }),
    ]);
    expect(c).toMatchObject({ state: "gap", href: "/estate/services/shop/overview" });
    expect(c?.reason).toContain("worker:latest");
  });

  it("treats a workload with no image as unpinned", async () => {
    expect((await pinned(null))?.state).toBe("gap");
  });

  it("is not-applicable when the placement has no stack, and absent when the stack is not seen", async () => {
    const cov = await make(
      [
        entry("host-svc", { placement: { host: "docker-example-01" } }),
        entry("lost", { placement: { stack: "docker-example-01/missing" } }),
      ],
      { runtime: runtimeOf({ shop: [wl("a")] }) },
    ).get();
    expect(cell(cov, "host-svc", "image-pinned")).toMatchObject({ state: "not-applicable" });
    expect(cell(cov, "lost", "image-pinned")).toBeUndefined();
    expect(cell(cov, "lost", "log-capped")).toBeUndefined();
  });
});

describe("log capped", () => {
  const capped = async (...ws: Workload[]) =>
    cell(
      await make([entry("shop")], { runtime: runtimeOf({ shop: ws }) }).get(),
      "shop",
      "log-capped",
    );

  it("is covered when every workload has a cap", async () => {
    expect(await capped(wl("a"), wl("b"))).toMatchObject({
      family: "coverage",
      state: "covered",
      href: "/estate/services/shop/logs",
    });
  });

  it("is a gap when any workload's logs grow without a cap", async () => {
    const c = await capped(wl("a"), wl("w", { logCap: { maxBytes: null } }));
    expect(c).toMatchObject({ state: "gap" });
    expect(c?.reason).toContain("w");
  });

  it("is absent for a service whose runtime reports no log cap, the column kept", async () => {
    const cov = await make([entry("shop")], {
      runtime: runtimeOf({ shop: [wl("a", { logCap: null }), withoutCap(wl("b"))] }),
    }).get();
    expect(cell(cov, "shop", "log-capped")).toBeUndefined();
    expect(cov.columns).toContain("log-capped");
  });
});

describe("rows", () => {
  it("sorts by most gaps first, then by name, and carries the entity and display name", async () => {
    const cov = await make(
      [
        entry("zeta", { displayName: "Zeta" }),
        entry("alpha"),
        entry("mid", { docs: [] }),
        entry("bad", { docs: [] }),
      ],
      { runtime: runtimeOf({ shop: [wl("a", { image: { ref: "x:latest", digest: null } })] }) },
    ).get();
    // Every service sits on the same stack: the unpinned image is a gap for all four.
    expect(cov.rows.map((r) => [r.service, r.gaps])).toEqual([
      ["bad", 2],
      ["mid", 2],
      ["alpha", 1],
      ["zeta", 1],
    ]);
    expect(cov.rows.find((r) => r.service === "zeta")).toMatchObject({
      displayName: "Zeta",
      entity: "service:zeta",
    });
  });
});

describe("needs you", () => {
  const item = (kind: string, id: string) => ({ entity: { kind, id, name: id, href: "/x" } });
  const inboxOf = (...items: ReturnType<typeof item>[]) =>
    ({
      list: async () => ({
        groups: [{ group: "cannot-wait", items }],
        counts: { total: items.length },
      }),
    }) as never;

  it("is absent without an inbox", async () => {
    const cov = await make([entry("shop")]).get();
    expect(cov.columns).not.toContain("needs-you");
  });

  it("leads the columns and counts the Inbox items on the service, its backup subject and its VM", async () => {
    const cov = await make(
      [
        entry("shop", { placement: { vmid: 101 } }),
        entry("proxy", { backup: { expected: "none", reason: "stateless" } }),
        entry("wiki"),
      ],
      {
        inbox: inboxOf(
          item("service", "service:shop"),
          item("vm", "101"),
          item("vm", "999"),
          item("service", "service:wiki"),
        ),
      },
    ).get();
    expect(cov.columns[0]).toBe("needs-you");
    expect(cell(cov, "shop", "needs-you")).toMatchObject({
      family: "count",
      state: "2",
      label: "2 need you",
      href: "/inbox",
    });
    expect(cell(cov, "wiki", "needs-you")).toMatchObject({ state: "1", label: "1 needs you" });
    expect(cell(cov, "proxy", "needs-you")).toMatchObject({ state: "0", label: "Nothing" });
  });

  it("does not count as a gap", async () => {
    const cov = await make([entry("shop")], {
      inbox: inboxOf(item("service", "service:shop")),
    }).get();
    expect(cov.rows[0]?.gaps).toBe(0);
  });

  it("drops the column when the Inbox cannot be read", async () => {
    const cov = await make([entry("shop")], {
      inbox: {
        list: async () => {
          throw new Error("down");
        },
      } as never,
    }).get();
    expect(cov.columns).not.toContain("needs-you");
  });
});

describe("expiry (spec 065 D10)", () => {
  const item = (id: string, entity: string | null, state: string, daysLeft: number, soon = 0) => ({
    id,
    kind: "certificate",
    subject: id,
    entity,
    notAfter: new Date(NOW.getTime() + (daysLeft + soon) * 86_400_000).toISOString(),
    detail: "",
    source: "demo",
    state,
    daysLeft,
    stale: false,
    error: null,
    readAt: NOW.toISOString(),
  });
  const expiryOf = (items: ReturnType<typeof item>[], configured = true) =>
    ({
      report: async () => ({
        configured,
        readAt: NOW.toISOString(),
        items,
        tunnels: [],
        sources: [],
      }),
    }) as never;

  it("is absent without an expiry service or without a configured source", async () => {
    expect((await make([entry("shop")]).get()).columns).not.toContain("expiry");
    const cov = await make([entry("shop")], { expiry: expiryOf([], false) }).get();
    expect(cov.columns).not.toContain("expiry");
  });

  it("sits after Restore-tested and shows the nearest item's state", async () => {
    const cov = await make([entry("shop", { placement: { vmid: 101 } }), entry("wiki")], {
      backups: backupsOf([subject("service:shop"), subject("service:wiki")]),
      expiry: expiryOf([
        item("far", "vm:101", "valid", 200),
        item("near", "vm:101", "expiring", 5),
        item("other", "service:wiki", "expired", -2),
      ]),
    }).get();
    const i = cov.columns.indexOf("expiry");
    expect(cov.columns[i - 1]).toBe("restore-tested");
    expect(cell(cov, "shop", "expiry")).toMatchObject({
      family: "expiry",
      state: "expiring",
      label: "Expiring",
      href: "/estate/reports/expiry",
    });
    expect(cell(cov, "wiki", "expiry")).toMatchObject({ family: "expiry", state: "expired" });
  });

  it("is not applicable when no item sits on the service", async () => {
    const cov = await make([entry("shop")], {
      expiry: expiryOf([item("x", "vm:999", "expiring", 3)]),
    }).get();
    expect(cell(cov, "shop", "expiry")).toMatchObject({
      family: "coverage",
      state: "not-applicable",
      label: "Not applicable",
    });
  });

  it("drops the column when the report cannot be read", async () => {
    const cov = await make([entry("shop")], {
      expiry: {
        report: async () => {
          throw new Error("down");
        },
      } as never,
    }).get();
    expect(cov.columns).not.toContain("expiry");
  });
});
