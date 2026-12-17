// Spec 182 T002: the lessons miner. A seeded window (store-memory) where the same operation keeps
// resolving the same alert. Synthetic data only (demo-web, vm 900, example.internal).
import { describe, expect, it } from "vitest";
import type { AlertGroupRecord, AlertRecord } from "../src/app/alerts/types.js";
import { parseRetroConfig } from "../src/app/retrospective/config.js";
import { RETRO_MINERS } from "../src/app/retrospective/index.js";
import { lessonsMiner } from "../src/app/retrospective/miners/lessons.js";
import { createRetroRunner } from "../src/app/retrospective/runner.js";
import type { MinerContext } from "../src/app/retrospective/types.js";
import { readAuditWindow } from "../src/app/retrospective/window.js";
import { createRig, operator, type Rig, system } from "./support/retro-fixtures.js";

const MIN = 60_000;

const ctxOf = (rig: Rig, over: Partial<MinerContext> = {}): MinerContext => ({
  now: rig.now,
  records: { get: (t, id) => rig.store.get(t, id) },
  gapMinQuestions: 3,
  ...over,
});

const windowOf = async (rig: Rig) => {
  const r = await readAuditWindow(rig.store, { anchor: null, now: rig.now, windowDays: 7 });
  if (!r.ok || !r.window) throw new Error("no window");
  return r.window;
};

let n = 0;

interface FixOpts {
  readonly rule?: string;
  readonly tool?: string;
  readonly vmid?: number;
  /** Minutes between the change and the alert closing. */
  readonly gapMin?: number;
  readonly turnId?: string;
  readonly planId?: string;
}

/** One fix: a succeeded change on a VM, then the alert group on that VM closes after `gapMin`. */
const seedFix = async (rig: Rig, o: FixOpts = {}) => {
  const rule = o.rule ?? "HighLoad";
  const vmid = o.vmid ?? 900;
  const id = ++n;
  const openedAt = rig.now.toISOString();
  rig.advance(MIN);
  const change = await rig.row({
    kind: "change",
    tool: o.tool ?? "vm_restart",
    target: { vmid },
    ...(o.planId ? { planId: o.planId } : {}),
    ...(o.turnId ? { via: "assistant" as const, turnId: o.turnId } : {}),
  });
  rig.advance((o.gapMin ?? 5) * MIN);
  const groupId = `urn:infra-plane:alert-group:01900000-0000-7000-8000-${String(id).padStart(12, "0")}`;
  const alertId = `uptime:fp-${id}:1`;
  const alert = {
    id: alertId,
    version: 2,
    createdAt: rig.now,
    fingerprint: `uptime:fp-${id}`,
    sender: "uptime",
    name: rule,
    status: "resolved",
    resolution: "sender",
    severity: "warning",
    summary: null,
    labels: { instance: `demo-web-${id}.example.internal` },
    entity: `vm:${vmid}`,
    firstSeen: openedAt,
    lastSeen: rig.now.toISOString(),
    resolvedAt: rig.now.toISOString(),
    count: 2,
    senderStartedAt: null,
    groupId,
  } satisfies AlertRecord;
  const group = {
    id: groupId,
    version: 2,
    createdAt: rig.now,
    key: `vm:${vmid}`,
    entity: `vm:${vmid}`,
    state: "closed",
    severity: "warning",
    memberAlerts: [alertId],
    memberChecks: [],
    openedAt,
    closedAt: rig.now.toISOString(),
    lastNotifiedAt: null,
    notifiedSeverity: null,
  } satisfies AlertGroupRecord;
  rig.store.seed("alert", alert);
  rig.store.seed("alert-group", group);
  const resolution = await rig.row({
    actor: system,
    surface: "system",
    kind: "change",
    tool: "alerts.intake",
    target: { sender: "uptime" },
    args: { accepted: 1, groupIds: [groupId] },
  });
  rig.advance(MIN);
  return { change, resolution };
};

describe("lessons miner", () => {
  it("proposes one lesson when the same restart resolves the same alert three times", async () => {
    const rig = createRig();
    const rows = [];
    for (let i = 0; i < 3; i++) rows.push(await seedFix(rig, { gapMin: 4 + i }));
    const found = await lessonsMiner.mine(await windowOf(rig), ctxOf(rig));
    expect(found).toHaveLength(1);
    const f = found[0];
    expect(f?.kind).toBe("lesson");
    // Evidence: every change row and every resolution row, newest first.
    const want = rows.flatMap((r) => [r.change, r.resolution]).map((r) => r.seq);
    expect((f?.evidence ?? []).map((e) => e.seq)).toEqual([...want].sort((a, b) => b - a));
    expect(f?.evidence[0]?.hash).toBe(rows[2]?.resolution.hash);
    expect(f?.facts).toMatchObject({
      alertRule: "HighLoad",
      operation: "vm_restart",
      targetKind: "vm",
      repeats: 3,
      targets: ["vm:900"],
      medianMinutes: 5,
    });
    expect(f?.tainted).toBe(false);
    expect(f?.proposal.action).toMatchObject({
      kind: "lesson-draft",
      tags: expect.any(Array),
      citations: (f?.evidence ?? []).map((e) => e.seq),
    });
    const a = f?.proposal.action;
    expect(a?.kind === "lesson-draft" ? a.body : "").toBe(
      "When HighLoad fires on vm, vm_restart resolved it 3 times (median 5 min).",
    );
    // The pattern key has no instance values: not the group id, the fingerprint or the host name.
    expect(f?.key).toMatch(/^[0-9a-f]{16}$/);
    expect(JSON.stringify(f)).not.toContain("example.internal");
  });

  it("proposes nothing for two repeats, or for a different rule or operation each time", async () => {
    const rig = createRig();
    await seedFix(rig);
    await seedFix(rig);
    expect(await lessonsMiner.mine(await windowOf(rig), ctxOf(rig))).toEqual([]);
    await seedFix(rig, { rule: "DiskFull" });
    await seedFix(rig, { tool: "vm_resize" });
    expect(await lessonsMiner.mine(await windowOf(rig), ctxOf(rig))).toEqual([]);
  });

  it("honours the configured repeat count and fix window", async () => {
    const rig = createRig();
    for (let i = 0; i < 3; i++) await seedFix(rig, { gapMin: 30 });
    const w = await windowOf(rig);
    expect(await lessonsMiner.mine(w, ctxOf(rig, { lessonMinRepeats: 4 }))).toEqual([]);
    expect(await lessonsMiner.mine(w, ctxOf(rig, { lessonFixWindowMin: 20 }))).toEqual([]);
    expect(await lessonsMiner.mine(w, ctxOf(rig, { lessonFixWindowMin: 45 }))).toHaveLength(1);
  });

  it("does not count a change that was not on the alert's target, failed, or came after", async () => {
    const rig = createRig();
    for (let i = 0; i < 3; i++) {
      // The change was on another VM, so it did not fix this one.
      rig.advance(MIN);
      await rig.row({ kind: "change", tool: "vm_restart", target: { vmid: 901 } });
      const fix = await seedFix(rig, { vmid: 900, tool: "vm_snapshot", gapMin: 2 });
      expect(fix.change.tool).toBe("vm_snapshot");
    }
    // Three different-tool fixes on 900 are three of one pattern; the vm_restart ones on 901 are
    // not on 900, so only the snapshot pattern can appear, and never the restart.
    const found = await lessonsMiner.mine(await windowOf(rig), ctxOf(rig));
    expect(found.map((f) => f.facts.operation)).toEqual(["vm_snapshot"]);

    const rig2 = createRig();
    for (let i = 0; i < 3; i++) {
      rig2.advance(MIN);
      await rig2.row({
        kind: "change",
        tool: "vm_restart",
        target: { vmid: 900 },
        outcome: "failed",
      });
      rig2.advance(MIN);
    }
    // Resolutions with no succeeded change before them.
    for (let i = 0; i < 3; i++) await seedFix(rig2, { tool: "vm_status" });
    const none = await lessonsMiner.mine(await windowOf(rig2), ctxOf(rig2));
    expect(none.map((f) => f.facts.operation)).toEqual(["vm_status"]);
  });

  it("counts an applied plan as an operation, named by the plan's action", async () => {
    const rig = createRig();
    for (let i = 0; i < 3; i++) {
      const planId = `urn:infra-plane:plan:01900000-0000-7000-8000-00000000009${i}`;
      rig.store.seed("plan", { id: planId, version: 3, createdAt: rig.now, action: "vm.reboot" });
      await seedFix(rig, { tool: "apply_change.outcome", planId });
    }
    const found = await lessonsMiner.mine(await windowOf(rig), ctxOf(rig));
    expect(found).toHaveLength(1);
    expect(found[0]?.facts.operation).toBe("apply_change:vm.reboot");
  });

  it("caps evidence at 20 rows and targets at 10 names", async () => {
    const rig = createRig();
    for (let i = 0; i < 12; i++) await seedFix(rig, { vmid: 900 + i });
    const found = await lessonsMiner.mine(await windowOf(rig), ctxOf(rig));
    expect(found).toHaveLength(1);
    expect(found[0]?.evidence).toHaveLength(20);
    expect(found[0]?.facts.targets).toHaveLength(10);
    expect(found[0]?.facts.repeats).toBe(12);
  });

  it("is tainted when an evidence turn was tainted", async () => {
    const rig = createRig();
    const turn = "urn:infra-plane:answer:01900000-0000-7000-8000-0000000000aa";
    await seedFix(rig, { turnId: turn });
    await seedFix(rig);
    await seedFix(rig);
    const found = await lessonsMiner.mine(
      await windowOf(rig),
      ctxOf(rig, { turnTainted: (id) => id === turn }),
    );
    expect(found[0]?.tainted).toBe(true);
  });

  it("is registered, enabled by id, and the runner keeps its key de-duplicated across runs", async () => {
    expect(RETRO_MINERS.map((m) => m.id)).toContain("lessons");
    const rig = createRig();
    for (let i = 0; i < 3; i++) await seedFix(rig);
    const { config } = parseRetroConfig({ IP_RETRO_MINERS: "lessons" }, ["lessons"]);
    const runner = createRetroRunner({
      store: rig.store,
      clock: rig.clock,
      miners: [lessonsMiner],
      config,
      lessonCaptureOn: () => true,
    });
    const first = await runner.run(operator, "manual");
    expect(first.state === "complete" && first.run.proposals).toHaveLength(1);
    rig.advance(MIN);
    const again = await runner.run(operator, "manual");
    expect(again.state === "complete" && again.run.proposals).toHaveLength(0);
  });

  it("is not filed when lesson capture is off, and the run counts it skipped", async () => {
    const rig = createRig();
    for (let i = 0; i < 3; i++) await seedFix(rig);
    const { config } = parseRetroConfig({ IP_RETRO_MINERS: "lessons" }, ["lessons"]);
    const runner = createRetroRunner({
      store: rig.store,
      clock: rig.clock,
      miners: [lessonsMiner],
      config,
    });
    const out = await runner.run(operator, "manual");
    expect(out.state === "complete" && out.run.proposals).toHaveLength(0);
    expect(out.state === "complete" && out.run.skipped).toEqual({ "lessons: capture-off": 1 });
  });
});
