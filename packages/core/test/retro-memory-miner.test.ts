// Spec 185 T002: the memory miner over seeded audit windows (mini store). Synthetic data only:
// vm 900, demo-web, example.internal.
import { describe, expect, it } from "vitest";
import { memoryMiner } from "../src/app/retrospective/miners/memory.js";
import type { MinerContext } from "../src/app/retrospective/types.js";
import { readAuditWindow } from "../src/app/retrospective/window.js";
import type { PlanRecord } from "../src/domain/plan.js";
import { createRig, operator, type Rig } from "./support/retro-fixtures.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const agent = { kind: "agent", keyId: "demo-agent" } as const;

const ctxOf = (rig: Rig, over: Partial<MinerContext> = {}): MinerContext => ({
  now: rig.now,
  records: { get: (t, id) => rig.store.get(t, id) },
  gapMinQuestions: 3,
  ...over,
});

const windowOf = async (rig: Rig, windowDays = 7) => {
  const r = await readAuditWindow(rig.store, { anchor: null, now: rig.now, windowDays });
  if (!r.ok || !r.window) throw new Error("no window");
  return r.window;
};

/** n runs of an operation with the given args, spread `gap` apart. */
const runs = async (
  rig: Rig,
  n: number,
  gap: number,
  args: Record<string, unknown>,
  over: { tool?: string; actor?: typeof operator | typeof agent } = {},
) => {
  for (let i = 0; i < n; i++) {
    await rig.row({
      actor: over.actor ?? operator,
      kind: "change",
      tool: over.tool ?? "vm_start",
      target: { vmid: 900 },
      args,
    });
    rig.advance(gap);
  }
};

describe("memoryMiner: usual input (D2a)", () => {
  it("4 runs on 2 days with the same value give one finding citing those rows", async () => {
    const rig = createRig();
    await runs(rig, 4, 20 * HOUR, { node: "demo-node" });
    const out = await memoryMiner.mine(await windowOf(rig), ctxOf(rig));
    expect(out).toHaveLength(1);
    const f = out[0];
    expect(f?.kind).toBe("memory-note");
    expect(f?.facts).toMatchObject({
      pattern: "usual-input",
      operation: "vm_start",
      field: "node",
      value: "demo-node",
      count: 4,
      runs: 4,
    });
    expect(f?.proposal.body).toBe("When running vm_start, node is demo-node (4 of 4 runs).");
    expect(f?.evidence).toHaveLength(4);
    const a = f?.proposal.action;
    if (a?.kind !== "memory-note") throw new Error("kind");
    expect(a.tags).toEqual(["retro", "usual-input", `retro-key:${f?.key}`]);
  });

  it("3 runs, or 4 runs all on one day, file nothing", async () => {
    const rig = createRig();
    await runs(rig, 3, 20 * HOUR, { node: "demo-node" });
    expect(await memoryMiner.mine(await windowOf(rig), ctxOf(rig))).toEqual([]);
    const rig2 = createRig();
    await runs(rig2, 4, HOUR, { node: "demo-node" });
    expect(await memoryMiner.mine(await windowOf(rig2), ctxOf(rig2))).toEqual([]);
  });

  it("the minimum is configurable", async () => {
    const rig = createRig();
    await runs(rig, 3, 20 * HOUR, { node: "demo-node" });
    const out = await memoryMiner.mine(await windowOf(rig), ctxOf(rig, { memoryMinRepeats: 3 }));
    expect(out).toHaveLength(1);
  });

  it("needs the value in at least 80 percent of the operation's runs", async () => {
    const rig = createRig();
    await runs(rig, 4, 20 * HOUR, { node: "demo-node" });
    await runs(rig, 2, 20 * HOUR, { node: "other-node" });
    expect(await memoryMiner.mine(await windowOf(rig), ctxOf(rig))).toEqual([]);
  });

  it("never uses a secret-named field or an already-redacted value", async () => {
    const rig = createRig();
    await runs(rig, 6, 20 * HOUR, {
      password: "hunter2",
      apiKey: "demo",
      token: "abc",
      note: "[redacted]",
      label: "Bearer abcdef123456",
    });
    expect(await memoryMiner.mine(await windowOf(rig), ctxOf(rig))).toEqual([]);
  });

  it("ignores long, multi-line and nested values", async () => {
    const rig = createRig();
    await runs(rig, 6, 20 * HOUR, {
      long: "x".repeat(41),
      lines: "a\nb",
      nested: { a: 1 },
    });
    expect(await memoryMiner.mine(await windowOf(rig), ctxOf(rig))).toEqual([]);
  });

  it("states booleans and numbers", async () => {
    const rig = createRig();
    await runs(rig, 4, 20 * HOUR, { force: false, timeoutSec: 30 });
    const out = await memoryMiner.mine(await windowOf(rig), ctxOf(rig));
    expect(out.map((f) => f.facts.value).sort()).toEqual(["30", "false"]);
  });

  it("does not count agent rows", async () => {
    const rig = createRig();
    await runs(rig, 6, 20 * HOUR, { node: "demo-node" }, { actor: agent });
    expect(await memoryMiner.mine(await windowOf(rig), ctxOf(rig))).toEqual([]);
  });

  it("caps the evidence at 20 rows, newest first", async () => {
    const rig = createRig();
    await runs(rig, 24, 5 * HOUR, { node: "demo-node" });
    const out = await memoryMiner.mine(await windowOf(rig), ctxOf(rig));
    const seqs = out[0]?.evidence.map((e) => e.seq) ?? [];
    expect(seqs).toHaveLength(20);
    expect([...seqs].sort((a, b) => b - a)).toEqual(seqs);
  });

  it("is tainted when an evidence row is in a tainted turn", async () => {
    const rig = createRig();
    for (let i = 0; i < 4; i++) {
      await rig.row({
        kind: "change",
        tool: "vm_start",
        args: { node: "demo-node" },
        turnId: i === 2 ? "turn-bad" : `turn-${i}`,
      });
      rig.advance(20 * HOUR);
    }
    const w = await windowOf(rig);
    expect((await memoryMiner.mine(w, ctxOf(rig)))[0]?.tainted).toBe(false);
    const tainted = await memoryMiner.mine(
      w,
      ctxOf(rig, { turnTainted: (id) => id === "turn-bad" }),
    );
    expect(tainted[0]?.tainted).toBe(true);
  });

  it("has a stable key across windows", async () => {
    const rig = createRig();
    await runs(rig, 4, 20 * HOUR, { node: "demo-node" });
    const a = await memoryMiner.mine(await windowOf(rig), ctxOf(rig));
    const b = await memoryMiner.mine(await windowOf(rig), ctxOf(rig));
    expect(a[0]?.key).toBe(b[0]?.key);
  });
});

const decide = async (
  rig: Rig,
  n: number,
  tool: "reject" | "approve",
  over: { vmid?: number; action?: string } = {},
) => {
  const id = `plan-${n}`;
  await rig.store.put("plan", {
    id,
    version: 1,
    createdAt: rig.now,
    action: over.action ?? "vm.stop",
    target: { adapter: "fake", node: "n1", vmid: over.vmid ?? 900, name: "demo-web" },
    vmid: over.vmid ?? 900,
    params: {},
    requestedBy: agent,
    steps: [],
    status: tool === "reject" ? "rejected" : "approved",
  } as unknown as PlanRecord as never);
  await rig.row({ kind: "change", tool, planId: id, target: { vmid: over.vmid ?? 900 } });
  rig.advance(5 * HOUR);
};

describe("memoryMiner: repeated decline (D2b)", () => {
  it("3 rejections of one operation on one target give a finding", async () => {
    const rig = createRig();
    for (let i = 0; i < 3; i++) await decide(rig, i, "reject");
    const out = await memoryMiner.mine(await windowOf(rig), ctxOf(rig));
    expect(out).toHaveLength(1);
    expect(out[0]?.proposal.body).toBe("vm.stop on vm:900 was declined 3 times.");
    expect(out[0]?.facts).toMatchObject({ pattern: "repeated-decline", count: 3 });
    expect(out[0]?.evidence).toHaveLength(3);
  });

  it("2 rejections, or any approval of the pair, file nothing", async () => {
    const rig = createRig();
    for (let i = 0; i < 2; i++) await decide(rig, i, "reject");
    expect(await memoryMiner.mine(await windowOf(rig), ctxOf(rig))).toEqual([]);
    await decide(rig, 5, "reject");
    expect(await memoryMiner.mine(await windowOf(rig), ctxOf(rig))).toHaveLength(1);
    await decide(rig, 6, "approve");
    expect(await memoryMiner.mine(await windowOf(rig), ctxOf(rig))).toEqual([]);
  });

  it("an approval of another target does not suppress it, and policy refusals are not declines", async () => {
    const rig = createRig();
    for (let i = 0; i < 3; i++) await decide(rig, i, "reject");
    await decide(rig, 9, "approve", { vmid: 901 });
    for (let i = 0; i < 5; i++) {
      await rig.row({
        actor: agent,
        kind: "change",
        tool: "authz.denied",
        args: { action: "tool:plan_change", resource: "vm:902", policyIds: [] },
        authz: { decision: "deny", policyIds: [] },
        outcome: "refused",
      });
    }
    const out = await memoryMiner.mine(await windowOf(rig), ctxOf(rig));
    expect(out).toHaveLength(1);
    expect(out[0]?.facts.pattern).toBe("repeated-decline");
  });
});

/** Mondays at 09:00 UTC (the rig starts Monday 2026-12-14 06:00Z): `weeks` runs of one operation. */
const mondays = async (rig: Rig, weeks: number, hourOffset = 3) => {
  rig.advance(hourOffset * HOUR);
  for (let i = 0; i < weeks; i++) {
    await rig.row({ kind: "change", tool: "backup_run", target: { vmid: 900 }, args: {} });
    rig.advance(7 * DAY);
  }
};

describe("memoryMiner: routine time (D2c)", () => {
  it("3 runs in one weekday and hour bucket give a finding with a 21 day window", async () => {
    const rig = createRig();
    await mondays(rig, 3);
    const w = await windowOf(rig, 28);
    const out = await memoryMiner.mine(w, ctxOf(rig, { windowDays: 28 }));
    expect(out).toHaveLength(1);
    expect(out[0]?.proposal.body).toBe("backup_run on vm:900 usually runs on Monday around 09:00.");
    expect(out[0]?.facts).toMatchObject({ pattern: "routine-time", weekday: "Monday", hour: 9 });
  });

  it("is off with a window shorter than 21 days", async () => {
    const rig = createRig();
    await mondays(rig, 3);
    const w = await windowOf(rig, 28);
    expect(await memoryMiner.mine(w, ctxOf(rig, { windowDays: 14 }))).toEqual([]);
  });

  it("2 runs, or runs on different weekdays, file nothing", async () => {
    const rig = createRig();
    await mondays(rig, 2);
    expect(await memoryMiner.mine(await windowOf(rig, 28), ctxOf(rig, { windowDays: 28 }))).toEqual(
      [],
    );
    const rig2 = createRig();
    for (let i = 0; i < 3; i++) {
      await rig2.row({ kind: "change", tool: "backup_run", args: {} });
      rig2.advance(8 * DAY);
    }
    expect(
      await memoryMiner.mine(await windowOf(rig2, 28), ctxOf(rig2, { windowDays: 28 })),
    ).toEqual([]);
  });

  it("allows an hour either side, and reads weekday and hour in the configured zone", async () => {
    const rig = createRig();
    for (let i = 0; i < 3; i++) {
      await rig.row({ kind: "change", tool: "backup_run", args: {} });
      rig.advance(7 * DAY + (i === 1 ? HOUR : 0));
    }
    const w = await windowOf(rig, 28);
    expect(await memoryMiner.mine(w, ctxOf(rig, { windowDays: 28 }))).toHaveLength(1);
    const tz = await memoryMiner.mine(
      w,
      ctxOf(rig, { windowDays: 28, timeZone: "Pacific/Auckland" }),
    );
    expect(tz[0]?.facts.weekday).toBe("Monday");
    expect(tz[0]?.facts.hour).toBe(19);
  });
});
