// TASK-98 T005: the Inbox service over the built plans and backups: list, item, snooze, dismiss,
// undo, quiet and counts, plus a kind registered by a test (spec 034 US5).
import { describe, expect, it } from "vitest";
import type { BackupState } from "../src/app/backups.js";
import { INBOX_KINDS, type InboxKind } from "../src/app/inbox/kinds.js";
import { createInboxService, type InboxService } from "../src/app/inbox/service.js";
import type { InventorySnapshot } from "../src/app/inventory.js";
import { type Disposition, fingerprintOf, type InboxItem } from "../src/domain/inbox.js";
import { isGateError } from "../src/domain/plan.js";
import { agent, operator } from "./support/harness.js";
import {
  ago,
  backup,
  backupState,
  DAY,
  HOUR,
  NOW,
  pendingPlan,
  proof,
  subjectState,
  vmSubject,
} from "./support/inbox-fixtures.js";
import { createMiniStore } from "./support/mini-store.js";

const failedVerification = { state: "failed" as const, reason: "bad", checkedAt: ago(HOUR) };
const verified = { state: "verified" as const, reason: null, checkedAt: ago(HOUR) };

const setup = (
  over: {
    kinds?: readonly InboxKind[];
    runs?: { waiting(): Promise<never[]> };
    hypervisorLabel?: string;
  } = {},
) => {
  let now = NOW.getTime();
  const store = createMiniStore();
  const web = vmSubject(101, "web-01");
  const app = vmSubject(102, "app-01");
  const ok = vmSubject(103, "ok-01");
  const world = {
    backups: backupState([
      subjectState(web, [backup("b1", web, ago(2 * HOUR), { verification: failedVerification })]),
      subjectState(app, [backup("a1", app, ago(HOUR), { verification: verified })], []),
      subjectState(
        ok,
        [backup("o1", ok, ago(HOUR), { verification: verified })],
        [proof("op", ok, ago(DAY))],
      ),
    ]) as BackupState,
    plans: [pendingPlan("urn:infra-plane:plan:p1")],
    inventory: { nodes: [], vms: [], confirmedAt: ago(HOUR), stale: false } as InventorySnapshot,
  };
  const refreshed = { n: 0 };
  const svc = createInboxService({
    ...(over.runs ? { runs: over.runs } : {}),
    hypervisorLabel: over.hypervisorLabel ?? "Test hypervisor",
    store,
    clock: () => new Date(now),
    backups: {
      state: () => world.backups,
      refreshNow: async () => {
        refreshed.n++;
      },
    },
    inventory: { snapshot: () => world.inventory },
    ...(over.kinds ? { kinds: over.kinds } : {}),
  });
  // Plans are read from the store, as the gate leaves them.
  const seedPlans = () => {
    for (const p of world.plans) store.seed("plan", p);
  };
  seedPlans();
  return { svc, store, world, advance: (ms: number) => (now += ms), refreshed, web, app, ok };
};

const codeOf = async (p: Promise<unknown>): Promise<string | null> => {
  try {
    await p;
    return null;
  } catch (e) {
    return isGateError(e) ? e.code : "other";
  }
};

const ids = (items: readonly InboxItem[]) => items.map((i) => i.id);

describe("plan.approved-not-run (spec 149)", () => {
  const ID = "plan.approved-not-run:urn:infra-plane:plan:p1";
  const cannotWait = async (svc: InboxService) => ids((await svc.list()).groups[0]?.items ?? []);
  const approve = (store: ReturnType<typeof setup>["store"], over: Record<string, unknown> = {}) =>
    store.seed(
      "plan",
      pendingPlan("urn:infra-plane:plan:p1", {
        status: "approved",
        updatedAt: ago(HOUR).toISOString(),
        ...over,
      }),
    );

  it("replaces the pending item the moment the plan is approved, under Cannot wait, and counts", async () => {
    const { svc, store } = setup();
    expect(await cannotWait(svc)).toContain("plan.pending:urn:infra-plane:plan:p1");
    approve(store);
    const now = await cannotWait(svc);
    expect(now).toContain(ID);
    expect(now).not.toContain("plan.pending:urn:infra-plane:plan:p1");
    expect((await svc.list()).counts["cannot-wait"]).toBe(2);
  });

  it.each([
    ["applying", { status: "applying" }],
    ["applied", { status: "applied", outcome: "succeeded" }],
    ["rejected (withdrawn)", { status: "rejected" }],
    ["invalid", { status: "invalid" }],
  ])("leaves when the plan is %s", async (_label, over) => {
    const { svc, store } = setup();
    approve(store);
    expect(await cannotWait(svc)).toContain(ID);
    approve(store, over);
    expect(await cannotWait(svc)).not.toContain(ID);
  });

  it("leaves when the approval lapses", async () => {
    const { svc, store, advance } = setup();
    approve(store);
    expect(await cannotWait(svc)).toContain(ID);
    advance(3 * HOUR); // expires at 14:20, now 15:00
    expect(await cannotWait(svc)).not.toContain(ID);
  });

  it("can be read as an item by id", async () => {
    const { svc, store } = setup();
    approve(store);
    const res = await svc.item(ID);
    expect(res.item.title).toMatch(/^Approved, not run:/);
  });
});

describe("list", () => {
  it("groups and ranks items, oldest first, and counts them", async () => {
    const { svc } = setup();
    const list = await svc.list();
    expect(list.groups.map((g) => g.group)).toEqual(["cannot-wait", "this-week", "when-you-can"]);
    expect(ids(list.groups[0]?.items ?? [])).toEqual([
      // the plan has waited 2 h; the failed verification was checked 1 h ago
      "plan.pending:urn:infra-plane:plan:p1",
      "backup.verification-failed:vm:101",
    ]);
    expect(ids(list.groups[1]?.items ?? [])).toEqual(
      expect.arrayContaining(["backup.unproven:vm:101", "backup.unproven:vm:102"]),
    );
    expect(list.groups[2]?.items).toEqual([]);
    expect(list.counts).toEqual({ total: 4, "cannot-wait": 2, "this-week": 2, "when-you-can": 0 });
    expect(list.hidden).toMatchObject({ snoozed: [], dismissed: [], dismissedThisWeek: 0 });
  });

  it("reads the backups once first when they have never been read", async () => {
    const { svc, world, refreshed } = setup();
    world.backups = { ...world.backups, readAt: null };
    await svc.list();
    expect(refreshed.n).toBe(1);
  });

  it("ignores plans that are not pending or have expired", async () => {
    const { svc, store, advance } = setup();
    store.seed("plan", pendingPlan("urn:infra-plane:plan:p2", { status: "approved" }));
    expect(ids((await svc.list()).groups[0]?.items ?? [])).not.toContain(
      "plan.pending:urn:infra-plane:plan:p2",
    );
    advance(3 * HOUR); // p1 expires at 14:20, now 15:00
    expect(ids((await svc.list()).groups[0]?.items ?? [])).not.toContain(
      "plan.pending:urn:infra-plane:plan:p1",
    );
  });
});

describe("item", () => {
  it("returns an item with its evidence and rank reason", async () => {
    const { svc } = setup();
    const d = await svc.item("backup.verification-failed:vm:101");
    expect(d.item.rankReason).toMatch(/^Cannot wait/);
    expect(d.item.evidence.length).toBeGreaterThan(0);
    expect(d.disposition).toBeNull();
  });

  it("refuses an unknown item with not-found", async () => {
    const { svc } = setup();
    expect(await codeOf(svc.item("backup.no-backup:vm:999"))).toBe("not-found");
  });
});

describe("snooze", () => {
  const until = (h: number) => new Date(NOW.getTime() + h * HOUR);

  it("hides the item until the end time, then returns it", async () => {
    const { svc, advance } = setup();
    const id = "backup.verification-failed:vm:101";
    const after = await svc.snooze(operator, id, {
      reason: "waiting for the window",
      until: until(4),
    });
    expect(after.disposition).toMatchObject({ kind: "snooze", reason: "waiting for the window" });
    const list = await svc.list();
    expect(ids(list.groups.flatMap((g) => g.items))).not.toContain(id);
    expect(list.counts.total).toBe(3);
    expect(list.hidden.snoozed.map((h) => h.item.id)).toEqual([id]);
    expect(list.hidden.snoozed[0]?.disposition.until?.toISOString()).toBe(until(4).toISOString());
    expect((await svc.counts()).total).toBe(3);
    // Still readable by id, with its disposition.
    expect((await svc.item(id)).disposition?.kind).toBe("snooze");
    advance(5 * HOUR);
    const later = await svc.list();
    expect(ids(later.groups.flatMap((g) => g.items))).toContain(id);
    expect(later.hidden.snoozed).toEqual([]);
  });

  it("stores one record per item with the operator as actor", async () => {
    const { svc, store } = setup();
    const id = "backup.verification-failed:vm:101";
    await svc.snooze(operator, id, { reason: "r", until: until(1) });
    const rec = await store.get<Disposition>("inbox-disposition", id);
    expect(rec).toMatchObject({
      itemId: id,
      kind: "snooze",
      reason: "r",
      version: 1,
      actor: operator,
    });
  });

  it("refuses a missing reason, a past time and a time over 90 days, writing nothing", async () => {
    const { svc, store } = setup();
    const id = "backup.verification-failed:vm:101";
    expect(await codeOf(svc.snooze(operator, id, { reason: " ", until: until(1) }))).toBe(
      "bad-input",
    );
    expect(await codeOf(svc.snooze(operator, id, { reason: "r", until: until(-1) }))).toBe(
      "bad-input",
    );
    expect(await codeOf(svc.snooze(operator, id, { reason: "r", until: until(91 * 24) }))).toBe(
      "bad-input",
    );
    expect(await store.get("inbox-disposition", id)).toBeNull();
  });

  it("refuses an unknown item and an anonymous actor", async () => {
    const { svc } = setup();
    expect(await codeOf(svc.snooze(operator, "nope:1", { reason: "r", until: until(1) }))).toBe(
      "not-found",
    );
    expect(
      await codeOf(
        svc.snooze({ kind: "anonymous" }, "backup.verification-failed:vm:101", {
          reason: "r",
          until: until(1),
        }),
      ),
    ).toBe("not-operator");
  });

  it("lets an agent key snooze, recording the key as actor", async () => {
    const { svc, store } = setup();
    const id = "backup.verification-failed:vm:101";
    await svc.snooze(agent, id, { reason: "r", until: until(1) });
    expect((await store.get<Disposition>("inbox-disposition", id))?.actor).toEqual(agent);
  });
});

describe("dismiss", () => {
  const id = "backup.verification-failed:vm:101";

  it("hides the item and lists it as dismissed", async () => {
    const { svc } = setup();
    await svc.dismiss(operator, id, { reason: "known, being replaced" });
    const list = await svc.list();
    expect(ids(list.groups.flatMap((g) => g.items))).not.toContain(id);
    expect(list.hidden.dismissed.map((h) => h.item.id)).toEqual([id]);
    expect(list.hidden.dismissed[0]?.disposition.reason).toBe("known, being replaced");
    expect(list.hidden.dismissedThisWeek).toBe(1);
  });

  it("needs a reason", async () => {
    const { svc } = setup();
    expect(await codeOf(svc.dismiss(operator, id, { reason: "" }))).toBe("bad-input");
  });

  it("returns when the facts change (a new backup)", async () => {
    const { svc, world, web } = setup();
    await svc.dismiss(operator, id, { reason: "known" });
    world.backups = backupState([
      subjectState(web, [
        backup("b1", web, ago(2 * HOUR), { verification: failedVerification }),
        backup("b2", web, ago(HOUR / 2), { verification: failedVerification }),
      ]),
    ]);
    const list = await svc.list();
    expect(ids(list.groups.flatMap((g) => g.items))).toContain(id);
    expect(list.hidden.dismissed).toEqual([]);
  });

  it("does not count a dismissal older than a week as this week's", async () => {
    const { svc, advance } = setup();
    await svc.dismiss(operator, id, { reason: "known" });
    advance(8 * DAY);
    const list = await svc.list();
    expect(list.hidden.dismissed).toHaveLength(1);
    expect(list.hidden.dismissedThisWeek).toBe(0);
  });
});

describe("undo", () => {
  const id = "backup.verification-failed:vm:101";

  it("restores a snoozed item, keeping one record that moves to version 2", async () => {
    const { svc, store } = setup();
    await svc.snooze(operator, id, { reason: "r", until: new Date(NOW.getTime() + HOUR) });
    const d = await svc.undo(operator, id);
    expect(d.disposition).toBeNull();
    expect(ids((await svc.list()).groups.flatMap((g) => g.items))).toContain(id);
    const rec = await store.get<Disposition>("inbox-disposition", id);
    expect(rec).toMatchObject({ kind: "cleared", version: 2 });
  });

  it("restores a dismissed item, and the item can be dismissed again (version 3)", async () => {
    const { svc, store } = setup();
    await svc.dismiss(operator, id, { reason: "r" });
    await svc.undo(operator, id);
    await svc.dismiss(operator, id, { reason: "again" });
    expect((await store.get<Disposition>("inbox-disposition", id))?.version).toBe(3);
  });

  it("refuses an item that is not snoozed or dismissed, and an unknown one", async () => {
    const { svc } = setup();
    expect(await codeOf(svc.undo(operator, id))).toBe("bad-input");
    expect(await codeOf(svc.undo(operator, "nope:1"))).toBe("not-found");
  });
});

describe("a kind registered by a test (US5)", () => {
  it("appears in the list and the item view without any change to the service", async () => {
    const testItem: InboxItem = {
      id: "test.kind:one",
      kind: "test.kind",
      group: "when-you-can",
      pill: { family: "Update", state: "available" },
      title: "A test item",
      entity: { kind: "test", id: "one", name: "one", href: "/test/one" },
      since: ago(DAY),
      sinceWord: "waiting",
      deadline: null,
      rankReason: "When you can: a test item.",
      fingerprint: fingerprintOf(["one"]),
      action: { label: "Do it", href: "/test/one" },
      secondary: null,
      evidence: [{ fact: "a fact", source: "test", at: ago(HOUR), stale: false }],
      report: { label: "Tests", href: "/tests" },
      note: null,
    };
    const testKind: InboxKind = {
      id: "test.kind",
      group: "when-you-can",
      collect: () => [testItem],
    };
    const { svc } = setup({ kinds: [...INBOX_KINDS, testKind] });
    const list = await svc.list();
    expect(ids(list.groups[2]?.items ?? [])).toEqual(["test.kind:one"]);
    expect((await svc.item("test.kind:one")).item.title).toBe("A test item");
    await svc.dismiss(operator, "test.kind:one", { reason: "r" });
    expect((await svc.list()).hidden.dismissed).toHaveLength(1);
  });
});

describe("counts", () => {
  it("is the list's counts", async () => {
    const { svc } = setup();
    expect(await svc.counts()).toEqual((await svc.list()).counts);
  });
});

describe("quiet", () => {
  const quiet = async (svc: InboxService) => svc.quiet();

  it("accounts for subjects in no item, and plans, with links", async () => {
    const { svc, store } = setup();
    let q = await quiet(svc);
    // Only vm 103 (verified, proven, no flag) is quiet; 3 subjects in total.
    expect(q.lines).toEqual([
      expect.objectContaining({
        count: 1,
        text: "1 of 3 backup subjects: newest backup verified",
        href: "/estate/reports/backups",
      }),
    ]);
    // The plan is decided: no plan waits any more.
    store.seed("plan", pendingPlan("urn:infra-plane:plan:p1", { status: "rejected" }));
    q = await quiet(svc);
    expect(q.lines.map((l) => l.text)).toContain("No plan waiting");
    expect(q.lines.find((l) => l.text === "No plan waiting")?.href).toBe("/plans");
  });

  it("lists sources with a Check state and the age of the last read", async () => {
    const { svc, world } = setup();
    world.backups = {
      ...world.backups,
      sources: [
        { name: "src-up", kind: "archive", reachable: true, lastReadAt: ago(HOUR), error: null },
        {
          name: "src-down",
          kind: "archive",
          reachable: false,
          lastReadAt: ago(DAY),
          error: "timed out",
        },
        { name: "src-new", kind: "hypervisor", reachable: false, lastReadAt: null, error: null },
      ],
    };
    const q = await quiet(svc);
    expect(q.sources.map((s) => [s.name, s.check])).toEqual([
      ["hypervisor", "up"],
      ["src-up", "up"],
      ["src-down", "down"],
      ["src-new", "silent"],
    ]);
    expect(q.sources.find((s) => s.name === "src-down")?.reason).toBe("timed out");
    expect(q.sources.find((s) => s.name === "src-new")?.reason).toBe("no report yet");
    expect(q.sources.find((s) => s.name === "src-up")?.lastReadAt?.toISOString()).toBe(
      ago(HOUR).toISOString(),
    );
    expect(q.reporting).toEqual({ up: 2, total: 4 });
  });

  it("labels each read with the product and what it reads", async () => {
    const { svc, world } = setup();
    world.backups = {
      ...world.backups,
      sources: [
        {
          name: "hypervisor",
          kind: "hypervisor",
          reachable: true,
          lastReadAt: ago(HOUR),
          error: null,
        },
        { name: "archive", kind: "archive", reachable: true, lastReadAt: ago(HOUR), error: null },
        { name: "vault-b", kind: "archive", reachable: true, lastReadAt: ago(HOUR), error: null },
      ],
    };
    const q = await quiet(svc);
    expect(q.sources.map((s) => [s.reads, s.name, s.label])).toEqual([
      ["inventory", "hypervisor", "Test hypervisor: VMs"],
      ["backups", "hypervisor", "Test hypervisor: backups"],
      ["backups", "archive", "Backup archive"],
      ["backups", "vault-b", "Backup archive: vault-b"],
    ]);
  });

  it("names the product it is given in both hypervisor labels", async () => {
    const { svc, world } = setup({ hypervisorLabel: "Proxmox" });
    world.backups = {
      ...world.backups,
      sources: [
        {
          name: "hypervisor",
          kind: "hypervisor",
          reachable: true,
          lastReadAt: ago(HOUR),
          error: null,
        },
      ],
    };
    expect((await quiet(svc)).sources.map((s) => s.label)).toEqual([
      "Proxmox: VMs",
      "Proxmox: backups",
    ]);
  });

  it("marks the hypervisor down when its inventory is stale, silent when never read", async () => {
    const { svc, world } = setup();
    world.inventory = { nodes: [], vms: [], confirmedAt: ago(DAY), stale: true };
    expect((await quiet(svc)).sources[0]).toMatchObject({ name: "hypervisor", check: "down" });
    world.inventory = { nodes: [], vms: [], confirmedAt: null, stale: true };
    expect((await quiet(svc)).sources[0]).toMatchObject({ name: "hypervisor", check: "silent" });
  });

  it("states the ranking rule in one sentence", async () => {
    const { svc } = setup();
    const q = await quiet(svc);
    expect(q.rule).toMatch(/oldest/);
    expect(q.rule.split(". ").length).toBeLessThanOrEqual(2);
  });
});

describe("run.waiting through the service (spec 052 SC3)", () => {
  it("shows a waiting run under This week and drops it when the run resumes", async () => {
    let waiting: unknown[] = [
      {
        id: "urn:infra-plane:agent-run:r1",
        runtimeName: "demo",
        task: "Check vm-example-01",
        state: "input-required",
        waitingOnPlanId: "urn:infra-plane:plan:p1",
        createdAt: ago(2 * HOUR),
        updatedAt: ago(HOUR).toISOString(),
      },
    ];
    const { svc } = setup({ runs: { waiting: async () => waiting as never[] } });
    const week = async () =>
      (await svc.list()).groups.find((g) => g.group === "this-week")?.items.map((i) => i.kind) ??
      [];
    expect(await week()).toContain("run.waiting");
    waiting = [];
    expect(await week()).not.toContain("run.waiting");
  });
});
