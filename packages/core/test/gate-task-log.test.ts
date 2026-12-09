import { describe, expect, it } from "vitest";
import type { TaskLogRecord } from "../src/domain/task-log.js";
import { taskLogId } from "../src/domain/task-log.js";
import type { TaskLogPage } from "../src/ports/hypervisor.js";
import { type Harness, makeHarness, opCaller, planApproved } from "./support/harness.js";

/** A log that reveals `batches[i]` on the i-th read, paged by position from 0. */
const growingLog = (h: Harness, batches: string[][], base = 0) => {
  const all: string[] = [];
  let reads = 0;
  h.hv.taskLog = async (_t, { fromLine }): Promise<TaskLogPage> => {
    const batch = batches[reads++];
    if (batch) all.push(...batch);
    return {
      lines: all.slice(fromLine).map((text, i) => ({ n: base + fromLine + i, text })),
      nextLine: all.length,
    };
  };
  return { reads: () => reads };
};

const stored = async (h: Harness, planId: string): Promise<TaskLogRecord | null> =>
  h.store.get<TaskLogRecord>("task-log", taskLogId(planId, 0));

describe("task-log capture during apply", () => {
  it("stamps lines with the injected clock, one time per poll", async () => {
    const h = makeHarness();
    h.hv.script({ runs: 2 });
    growingLog(h, [["a", "b"], ["c"], ["d"]]);
    const p = await planApproved(h, "vm.reboot", 101);
    const done = await h.gate.applyChange(opCaller, p.id);
    expect(done.outcome).toBe("succeeded");
    const rec = await stored(h, p.id);
    expect(rec?.lines.map((l) => l.text)).toEqual(["a", "b", "c", "d"]);
    // pollMs is 1: each poll advances the clock one millisecond.
    const ats = rec?.lines.map((l) => l.at) ?? [];
    expect(ats[0]).toBe(ats[1]);
    expect(new Set(ats).size).toBe(3);
    expect(ats[0]).toMatch(/^2026-01-01T00:00:00\.\d{3}Z$/);
    expect([...ats].sort()).toEqual(ats);
    expect(rec?.complete).toBe(true);
    expect(rec?.truncated).toBe(false);
    expect(rec?.cursor).toBe(4);
  });

  it("pages by position, not by line number", async () => {
    const h = makeHarness();
    h.hv.script({ runs: 1 });
    growingLog(h, [["a"], ["b"], []], 1); // numbering starts at 1, as Proxmox does
    const p = await planApproved(h, "vm.reboot", 101);
    await h.gate.applyChange(opCaller, p.id);
    const rec = await stored(h, p.id);
    expect(rec?.lines.map((l) => [l.n, l.text])).toEqual([
      [1, "a"],
      [2, "b"],
    ]);
  });

  it("redacts text before storing it", async () => {
    const h = makeHarness();
    growingLog(h, [["login password=hunter2 done"]]);
    const p = await planApproved(h, "vm.reboot", 101);
    await h.gate.applyChange(opCaller, p.id);
    const rec = await stored(h, p.id);
    expect(rec?.lines).toHaveLength(1);
    expect(rec?.lines[0]?.text).not.toContain("hunter2");
  });

  it("drains late lines after the final status and sets complete", async () => {
    const h = makeHarness();
    // The only log read happens after taskStatus reports final: the drain.
    growingLog(h, [["late 1", "late 2"]]);
    const p = await planApproved(h, "vm.reboot", 101);
    await h.gate.applyChange(opCaller, p.id);
    const rec = await stored(h, p.id);
    expect(rec?.lines.map((l) => l.text)).toEqual(["late 1", "late 2"]);
    expect(rec?.complete).toBe(true);
  });

  it("writes a flag-only record when the drain brings nothing new", async () => {
    const h = makeHarness();
    h.hv.script({ runs: 1 });
    growingLog(h, [["a"], []]);
    const p = await planApproved(h, "vm.reboot", 101);
    await h.gate.applyChange(opCaller, p.id);
    const rec = await stored(h, p.id);
    expect(rec?.lines).toHaveLength(1);
    expect(rec?.complete).toBe(true);
    expect(rec?.version).toBe(2);
  });

  it("writes nothing for a task that never logs lines until it completes", async () => {
    const h = makeHarness();
    h.hv.script({ runs: 3 });
    const p = await planApproved(h, "vm.reboot", 101);
    await h.gate.applyChange(opCaller, p.id);
    const rec = await stored(h, p.id);
    expect(rec?.version).toBe(1);
    expect(rec?.lines).toEqual([]);
    expect(rec?.complete).toBe(true);
  });

  it("leaves complete false when the step deadline ends it unknown", async () => {
    const h = makeHarness({ stepDeadlineMs: 20 });
    h.hv.script({ never: true });
    growingLog(h, [["a"], ["b"]]);
    const p = await planApproved(h, "vm.reboot", 101);
    const done = await h.gate.applyChange(opCaller, p.id);
    expect(done.steps[0]?.status).toBe("unknown");
    const rec = await stored(h, p.id);
    expect(rec?.lines.length).toBeGreaterThan(0);
    expect(rec?.complete).toBe(false);
  });

  it("does not set complete when the action call fails", async () => {
    const h = makeHarness();
    h.hv.failAction("reboot", new Error("lost"));
    const p = await planApproved(h, "vm.reboot", 101);
    const done = await h.gate.applyChange(opCaller, p.id);
    expect(done.steps[0]?.status).toBe("unknown");
    expect(await stored(h, p.id)).toBeNull();
  });

  it("caps stored lines, sets truncated and keeps the cursor after the last stored line", async () => {
    const h = makeHarness({ taskLogMaxLines: 3 });
    h.hv.script({ runs: 1 });
    growingLog(h, [["a", "b"], ["c", "d", "e"], ["f"]]);
    const p = await planApproved(h, "vm.reboot", 101);
    await h.gate.applyChange(opCaller, p.id);
    const rec = await stored(h, p.id);
    expect(rec?.lines.map((l) => l.text)).toEqual(["a", "b", "c"]);
    expect(rec?.truncated).toBe(true);
    expect(rec?.cursor).toBe(3);
    expect(rec?.complete).toBe(true);
  });

  it("does not change the outcome when every taskLog read throws (SC-003)", async () => {
    const plain = makeHarness();
    plain.hv.caps = { ...plain.hv.caps, taskLog: false };
    plain.hv.script({ runs: 2 });
    const a = await planApproved(plain, "vm.reboot", 101);
    const base = await plain.gate.applyChange(opCaller, a.id);

    const h = makeHarness();
    h.hv.taskLog = async () => {
      throw new Error("log read failed");
    };
    h.hv.script({ runs: 2 });
    const b = await planApproved(h, "vm.reboot", 101);
    const done = await h.gate.applyChange(opCaller, b.id);

    expect(done.status).toBe(base.status);
    expect(done.outcome).toBe(base.outcome);
    expect(done.steps.map((s) => s.status)).toEqual(base.steps.map((s) => s.status));
    expect(done.steps[0]?.message).toBe(base.steps[0]?.message);
    expect(await stored(h, b.id)).toBeNull();
  });

  it("retries from the last stored position after a failed read", async () => {
    const h = makeHarness();
    h.hv.script({ runs: 2 });
    const all = ["a", "b", "c"];
    let call = 0;
    h.hv.taskLog = async (_t, { fromLine }) => {
      if (++call === 2) throw new Error("blip");
      return {
        lines: all.slice(fromLine).map((text, i) => ({ n: fromLine + i, text })),
        nextLine: all.length,
      };
    };
    const p = await planApproved(h, "vm.reboot", 101);
    const done = await h.gate.applyChange(opCaller, p.id);
    expect(done.outcome).toBe("succeeded");
    const rec = await stored(h, p.id);
    expect(rec?.lines.map((l) => l.text)).toEqual(["a", "b", "c"]);
  });

  it("makes no capture and writes no record without the taskLog capability", async () => {
    const h = makeHarness();
    h.hv.caps = { ...h.hv.caps, taskLog: false };
    let reads = 0;
    h.hv.taskLog = async () => {
      reads++;
      return { lines: [{ n: 0, text: "x" }], nextLine: 1 };
    };
    const p = await planApproved(h, "vm.reboot", 101);
    await h.gate.applyChange(opCaller, p.id);
    expect(reads).toBe(0);
    expect(await stored(h, p.id)).toBeNull();
  });
});
