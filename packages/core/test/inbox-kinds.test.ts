// TASK-98 T003: the kinds of spec 034 D2, collected from fixtures.
import { describe, expect, it } from "vitest";
import { INBOX_KINDS } from "../src/app/inbox/kinds.js";
import type { InboxItem } from "../src/domain/inbox.js";
import type { PlanRecord } from "../src/domain/plan.js";
import {
  ago,
  backup,
  backupState,
  ctxOf,
  DAY,
  HOUR,
  pendingPlan,
  proof,
  serviceSubject,
  subjectState,
  vmSubject,
} from "./support/inbox-fixtures.js";

const collect = async (ctx = ctxOf()): Promise<InboxItem[]> =>
  (await Promise.all(INBOX_KINDS.map((k) => k.collect(ctx)))).flat();
const ofKind = (items: InboxItem[], kind: string) => items.filter((i) => i.kind === kind);

describe("the kind registry", () => {
  it("has the thirty-six kinds (sandbox.leftover of spec 181, memory.proposed and memory.expiring of spec 179, delegation.sign_in_needed of spec 180, retrospective.weekly and retrospective.stopped of spec 177, plan.approved-not-run of spec 149, device.unknown of spec 129, incident.open of spec 066, six of D2, deploy.failed of spec 058, drill.leftover of spec 049, schedule.failed, the two check kinds of spec 045, hygiene.attention of spec 048, run.waiting of spec 052, alert.group of spec 059, drift.detected of spec 056, iac.drifted of spec 073, storage.will-fill of spec 060, network.out-of-sync of spec 074, image.update of spec 075, research.open of spec 072, secret.rotation-overdue of spec 057, the four expiry kinds of spec 065, vm.proposal of spec 076, and engine.unreachable of spec 085) with unique ids", () => {
    expect(INBOX_KINDS.map((k) => k.id)).toEqual([
      "incident.open",
      "plan.pending",
      "plan.approved-not-run",
      "drill.leftover",
      "deploy.failed",
      "backup.verification-failed",
      "backup.restore-failed",
      "backup.no-backup",
      "backup.behind",
      "backup.unproven",
      "schedule.failed",
      "engine.unreachable",
      "check.down",
      "check.silent",
      "drift.detected",
      "iac.drifted",
      "alert.group",
      "hygiene.attention",
      "run.waiting",
      "storage.will-fill",
      "network.out-of-sync",
      "image.update",
      "research.open",
      "retrospective.weekly",
      "retrospective.stopped",
      "sandbox.leftover",
      "memory.proposed",
      "memory.expiring",
      "secret.rotation-overdue",
      "expiry.upcoming",
      "expiry.expiring",
      "expiry.expired",
      "tunnel.down",
      "vm.proposal",
      "device.unknown",
      "delegation.sign_in_needed",
    ]);
  });

  it("gives each item the group its kind declares", async () => {
    const web = vmSubject(101);
    const ctx = ctxOf({
      pendingPlans: [pendingPlan("urn:infra-plane:plan:p1")],
      backups: backupState([
        subjectState(web, [backup("b1", web, ago(100 * HOUR), { verification: v("failed") })]),
        subjectState(vmSubject(102), []),
      ]),
    });
    const items = await collect(ctx);
    for (const kind of INBOX_KINDS) {
      for (const i of ofKind(items, kind.id)) expect(i.group).toBe(kind.group);
    }
  });
});

const v = (state: "verified" | "failed", reason: string | null = null) => ({
  state,
  reason,
  checkedAt: ago(5 * HOUR),
});

describe("plan.pending", () => {
  it("is Cannot wait, links to the plan page and names the expiry", async () => {
    const items = await collect(ctxOf({ pendingPlans: [pendingPlan("urn:infra-plane:plan:p1")] }));
    expect(items).toHaveLength(1);
    const [item] = items as [InboxItem];
    expect(item.id).toBe("plan.pending:urn:infra-plane:plan:p1");
    expect(item.group).toBe("cannot-wait");
    expect(item.pill).toEqual({ family: "Plan", state: "pending" });
    expect(item.action).toEqual({
      label: "Review and approve",
      href: "/plans/urn%3Ainfra-plane%3Aplan%3Ap1",
    });
    expect(item.since?.toISOString()).toBe(ago(2 * HOUR).toISOString());
    expect(item.sinceWord).toBe("waiting");
    expect(item.deadline?.toISOString()).toBe("2026-12-11T14:20:00.000Z");
    expect(item.rankReason).toBe(
      "Cannot wait: a plan is waiting for approval and expires at 14:20 UTC.",
    );
    expect(item.entity.name).toBe("web-01");
    expect(item.evidence.length).toBeGreaterThan(0);
  });

  it("shows the raw change, read from the stored plan, as evidence (spec 123, I7)", async () => {
    const items = await collect(ctxOf({ pendingPlans: [pendingPlan("p1")] }));
    const row = items[0]?.evidence.find((e) =>
      e.fact.startsWith("Raw change, from the stored plan"),
    );
    expect(row).toBeDefined();
  });

  it("changes its fingerprint when the plan's status changes", async () => {
    const a = (await collect(ctxOf({ pendingPlans: [pendingPlan("p1")] })))[0];
    const b = (
      await collect(ctxOf({ pendingPlans: [pendingPlan("p1", { status: "approved" })] }))
    )[0];
    expect(a?.fingerprint).not.toBe(b?.fingerprint);
  });
});

describe("plan.approved-not-run", () => {
  const approved = (id: string, over: Partial<PlanRecord> = {}): PlanRecord =>
    pendingPlan(id, {
      status: "approved",
      updatedAt: ago(HOUR).toISOString(),
      ...over,
    });
  const briefed = (id: string): PlanRecord =>
    approved(id, { brief: { title: "Restore drill: web-01" } as NonNullable<PlanRecord["brief"]> });
  const items = async (plans: PlanRecord[]) =>
    ofKind(await collect(ctxOf({ approvedPlans: plans })), "plan.approved-not-run");

  it("is Cannot wait, titled from the brief, and runs from the plan page", async () => {
    const [item] = await items([briefed("urn:infra-plane:plan:p1")]);
    expect(item?.id).toBe("plan.approved-not-run:urn:infra-plane:plan:p1");
    expect(item?.group).toBe("cannot-wait");
    expect(item?.pill).toEqual({ family: "Plan", state: "approved" });
    expect(item?.title).toBe("Approved, not run: Restore drill: web-01");
    expect(item?.action).toEqual({
      label: "Run it",
      href: "/plans/urn%3Ainfra-plane%3Aplan%3Ap1",
    });
    expect(item?.since?.toISOString()).toBe(ago(HOUR).toISOString());
    expect(item?.deadline?.toISOString()).toBe("2026-12-11T14:20:00.000Z");
  });

  it("falls back to the action and target when the plan has no brief", async () => {
    const [item] = await items([approved("p1")]);
    expect(item?.title).toBe("Approved, not run: vm.backup on web-01");
  });

  it("is not an item once the plan has lapsed, whatever the read said", async () => {
    expect(await items([approved("p1", { expiresAt: ago(HOUR).toISOString() })])).toEqual([]);
  });

  it("collects nothing when no approved plans were read", async () => {
    expect(ofKind(await collect(ctxOf()), "plan.approved-not-run")).toEqual([]);
  });
});

describe("backup kinds", () => {
  const web = vmSubject(101, "web-01");

  it("backup.verification-failed: Cannot wait, Back up now on the VM's Backups tab", async () => {
    const st = subjectState(web, [
      backup("b1", web, ago(2 * HOUR), { verification: v("failed", "bad checksum") }),
    ]);
    const items = ofKind(
      await collect(ctxOf({ backups: backupState([st]) })),
      "backup.verification-failed",
    );
    expect(items).toHaveLength(1);
    const [item] = items as [InboxItem];
    expect(item.id).toBe("backup.verification-failed:vm:101");
    expect(item.group).toBe("cannot-wait");
    expect(item.pill).toEqual({ family: "Backup flag", state: "verification-failed" });
    expect(item.action).toEqual({ label: "Back up now", href: "/estate/vms/101/backups" });
    expect(item.entity).toMatchObject({ kind: "vm", name: "web-01", href: "/estate/vms/101" });
    expect(item.report.href).toBe("/estate/reports/backups");
    expect(item.evidence.some((r) => r.source === "backups: archive-example-01")).toBe(true);
    expect(item.evidence.some((r) => r.fact.includes("bad checksum"))).toBe(true);
  });

  it("backup.restore-failed: Cannot wait, Open the proof; a service links to its report page", async () => {
    const svc = serviceSubject("db");
    const st = subjectState(
      svc,
      [backup("b1", svc, ago(2 * HOUR), { verification: v("verified") })],
      [proof("p1", svc, ago(DAY), "failed")],
    );
    const items = ofKind(
      await collect(ctxOf({ backups: backupState([st]) })),
      "backup.restore-failed",
    );
    expect(items).toHaveLength(1);
    const [item] = items as [InboxItem];
    expect(item.group).toBe("cannot-wait");
    expect(item.action.label).toBe("Open the proof");
    expect(item.action.href).toBe("/estate/reports/backups/service%3Adb");
    expect(item.since?.toISOString()).toBe(ago(DAY).toISOString());
  });

  it("backup.no-backup: This week, with a note on what the product cannot do yet", async () => {
    const st = subjectState(web, []);
    const items = ofKind(await collect(ctxOf({ backups: backupState([st]) })), "backup.no-backup");
    expect(items).toHaveLength(1);
    const [item] = items as [InboxItem];
    expect(item.group).toBe("this-week");
    expect(item.action).toEqual({ label: "Open the Backups tab", href: "/estate/vms/101/backups" });
    expect(item.note).not.toBeNull();
    expect(item.since).toBeNull();
  });

  it("backup.behind: overdue and size drop are one item; the pill is the worse of the two", async () => {
    const backups = [
      backup("b1", web, ago(10 * DAY), { sizeBytes: 1000 }),
      backup("b2", web, ago(9 * DAY), { sizeBytes: 1000 }),
      backup("b3", web, ago(8 * DAY), { sizeBytes: 1000 }),
      backup("b4", web, ago(7 * DAY), { sizeBytes: 100 }),
    ];
    const st = subjectState(web, backups, [proof("p1", web, ago(DAY))]);
    expect(st.flags).toEqual(expect.arrayContaining(["overdue", "size-drop"]));
    const items = ofKind(await collect(ctxOf({ backups: backupState([st]) })), "backup.behind");
    expect(items).toHaveLength(1);
    const [item] = items as [InboxItem];
    expect(item.group).toBe("this-week");
    expect(item.pill).toEqual({ family: "Backup flag", state: "overdue" });
    expect(item.sinceWord).toBe("past the limit");
  });

  it("backup.behind: a VM no enabled job covers is an item with a not-scheduled title (spec 109)", async () => {
    const st = subjectState(web, [backup("b1", web, ago(HOUR))], [proof("p1", web, ago(DAY))], {
      unscheduled: true,
    });
    expect(st.flags).toEqual(["unscheduled"]);
    const items = ofKind(await collect(ctxOf({ backups: backupState([st]) })), "backup.behind");
    expect(items).toHaveLength(1);
    const [item] = items as [InboxItem];
    expect(item.pill).toEqual({ family: "Backup flag", state: "unscheduled" });
    expect(item.title).toContain("not scheduled");
    expect(item.sinceWord).toBe("not in any job");
  });

  it("backup.behind: size drop alone gives a size-drop pill", async () => {
    const backups = [
      backup("b1", web, ago(4 * HOUR), { sizeBytes: 1000 }),
      backup("b2", web, ago(3 * HOUR), { sizeBytes: 1000 }),
      backup("b3", web, ago(2 * HOUR), { sizeBytes: 1000 }),
      backup("b4", web, ago(HOUR), { sizeBytes: 10 }),
    ];
    const st = subjectState(web, backups, [proof("p1", web, ago(DAY))]);
    const items = ofKind(await collect(ctxOf({ backups: backupState([st]) })), "backup.behind");
    expect(items.map((i) => i.pill.state)).toEqual(["size-drop"]);
  });

  it("backup.unproven: unproven and proof stale are one kind, This week, Record a restore proof", async () => {
    const unproven = subjectState(web, [backup("b1", web, ago(HOUR))]);
    const stale = subjectState(
      vmSubject(102),
      [backup("b2", vmSubject(102), ago(HOUR))],
      [proof("p2", vmSubject(102), ago(200 * DAY))],
    );
    expect(unproven.flags).toEqual(["unproven"]);
    expect(stale.flags).toEqual(["proof-stale"]);
    const items = ofKind(
      await collect(ctxOf({ backups: backupState([unproven, stale]) })),
      "backup.unproven",
    );
    expect(items.map((i) => i.pill.state).sort()).toEqual(["proof-stale", "unproven"]);
    for (const i of items) {
      expect(i.group).toBe("this-week");
      expect(i.action.label).toBe("Record a restore proof");
      // The link lands on the proof form of the Backups tab (anchor id "restore-proof").
      expect(i.action.href).toMatch(/#restore-proof$/);
    }
  });

  it("a subject with verification failed and unproven gives two items in two groups", async () => {
    const st = subjectState(web, [backup("b1", web, ago(HOUR), { verification: v("failed") })]);
    expect(st.flags).toEqual(["verification-failed", "unproven"]);
    const items = (await collect(ctxOf({ backups: backupState([st]) }))).filter((i) =>
      i.kind.startsWith("backup."),
    );
    expect(items.map((i) => [i.kind, i.group])).toEqual([
      ["backup.verification-failed", "cannot-wait"],
      ["backup.unproven", "this-week"],
    ]);
  });

  it("a subject with no flag gives no item", async () => {
    const st = subjectState(
      web,
      [backup("b1", web, ago(HOUR), { verification: v("verified") })],
      [proof("p1", web, ago(DAY))],
    );
    expect(st.flags).toEqual([]);
    expect(await collect(ctxOf({ backups: backupState([st]) }))).toEqual([]);
  });

  it("marks evidence stale when a source of the subject cannot be read", async () => {
    const st = subjectState(
      web,
      [backup("b1", web, ago(HOUR), { verification: v("failed") })],
      [],
      {
        stale: true,
      },
    );
    const [item] = ofKind(
      await collect(ctxOf({ backups: backupState([st]) })),
      "backup.verification-failed",
    );
    expect(item?.evidence.length).toBeGreaterThan(0);
    expect(item?.evidence.every((r) => r.stale)).toBe(true);
  });

  it("returns an item's fingerprint to a new value when a backup or proof is added", async () => {
    const fp = async (backups: ReturnType<typeof backup>[], proofs: ReturnType<typeof proof>[]) => {
      const st = subjectState(web, backups, proofs);
      return (await collect(ctxOf({ backups: backupState([st]) }))).find(
        (i) => i.kind === "backup.unproven",
      )?.fingerprint;
    };
    const b1 = backup("b1", web, ago(3 * HOUR));
    const base = await fp([b1], []);
    expect(await fp([b1], [])).toBe(base);
    expect(await fp([b1, backup("b2", web, ago(HOUR))], [])).not.toBe(base);
  });
});

describe("run.waiting (spec 052)", () => {
  const run = (over: Record<string, unknown> = {}) =>
    ({
      id: "urn:infra-plane:agent-run:r1",
      runtimeName: "demo",
      task: "Check vm-example-01",
      state: "input-required",
      waitingOnPlanId: "urn:infra-plane:plan:p1",
      createdAt: ago(2 * HOUR),
      updatedAt: ago(HOUR).toISOString(),
      ...over,
    }) as never;

  it("lists a run held on a plan under This week and points at the plan", async () => {
    const [item] = ofKind(await collect(ctxOf({ waitingRuns: [run()] })), "run.waiting");
    expect(item).toMatchObject({
      id: "run.waiting:urn:infra-plane:agent-run:r1",
      group: "this-week",
      pill: { family: "Run", state: "input-required" },
      action: { href: "/plans/urn%3Ainfra-plane%3Aplan%3Ap1" },
    });
    expect(item?.secondary?.href).toBe("/agents/runs/urn%3Ainfra-plane%3Aagent-run%3Ar1");
    expect(item?.since?.getTime()).toBe(ago(HOUR).getTime());
  });

  it("points at the run when no plan is involved, and ignores runs not in input-required", async () => {
    const items = ofKind(
      await collect(
        ctxOf({
          waitingRuns: [run({ waitingOnPlanId: null }), run({ id: "r2", state: "working" })],
        }),
      ),
      "run.waiting",
    );
    expect(items).toHaveLength(1);
    expect(items[0]?.action.label).toBe("Open the run");
    expect(items[0]?.secondary).toBeNull();
  });

  it("collects nothing without a run service", async () => {
    expect(ofKind(await collect(), "run.waiting")).toEqual([]);
  });
});
