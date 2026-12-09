import { describe, expect, it } from "vitest";
import type { PlanRecord } from "../src/domain/plan.js";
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
    // The capture now ends each poll with an empty read, so each poll takes two batches.
    growingLog(h, [["a", "b"], [], ["c"], [], ["d"]]);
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

describe("task-log reads", () => {
  /** Applies a reboot that stores `a b c`, then lets the test rewrite the record. */
  const applied = async () => {
    const h = makeHarness();
    h.hv.script({ runs: 1 });
    growingLog(h, [["a", "b"], ["c"], []]);
    const p = await planApproved(h, "vm.reboot", 101);
    await h.gate.applyChange(opCaller, p.id);
    const rec = (await stored(h, p.id)) as TaskLogRecord;
    return { h, p, rec };
  };
  const rewrite = async (h: Harness, rec: TaskLogRecord, patch: Partial<TaskLogRecord>) => {
    const next = { ...rec, ...patch, version: rec.version + 1 } as TaskLogRecord;
    await h.store.compareAndSet("task-log", rec.id, rec.version, next);
  };
  const countReads = (h: Harness, all: string[]) => {
    const calls: number[] = [];
    h.hv.taskLog = async (_t, { fromLine }) => {
      calls.push(fromLine);
      return {
        lines: all.slice(fromLine).map((text, i) => ({ n: fromLine + i, text })),
        nextLine: all.length,
      };
    };
    return calls;
  };

  it("serves a complete record with its times and never calls the hypervisor", async () => {
    const { h, p, rec } = await applied();
    const calls = countReads(h, ["x"]);
    const page = await h.gate.taskLog(p.id, { fromLine: 0 });
    expect(page.lines.map((l) => [l.text, l.at])).toEqual(rec.lines.map((l) => [l.text, l.at]));
    expect(page.lines.every((l) => l.at !== null)).toBe(true);
    expect(page.nextLine).toBe(3);
    expect(page.truncated).toBe(false);
    const end = await h.gate.taskLog(p.id, { fromLine: 3 });
    expect(end).toEqual({ lines: [], nextLine: 3, truncated: false });
    expect(calls).toEqual([]);
  });

  it("pages from a mid-log fromLine", async () => {
    const { h, p } = await applied();
    const page = await h.gate.taskLog(p.id, { fromLine: 1 });
    expect(page.lines.map((l) => l.text)).toEqual(["b", "c"]);
    expect(page.nextLine).toBe(3);
  });

  it("continues live past the stored lines of an incomplete record", async () => {
    const { h, p, rec } = await applied();
    await rewrite(h, rec, { complete: false });
    const calls = countReads(h, ["a", "b", "c", "d", "e"]);
    const stored3 = await h.gate.taskLog(p.id, { fromLine: 0 });
    expect(stored3.lines.map((l) => l.text)).toEqual(["a", "b", "c"]);
    expect(calls).toEqual([]);
    const live = await h.gate.taskLog(p.id, { fromLine: stored3.nextLine });
    expect(calls).toEqual([3]);
    expect(live.lines.map((l) => [l.text, l.at])).toEqual([
      ["d", null],
      ["e", null],
    ]);
    expect(live.nextLine).toBe(5);
    // The served cursor maps back to the hypervisor position.
    await h.gate.taskLog(p.id, { fromLine: 4 });
    expect(calls).toEqual([3, 4]);
  });

  it("continues live from the stored cursor of a truncated record", async () => {
    const { h, p, rec } = await applied();
    await rewrite(h, rec, { truncated: true, complete: true });
    const calls = countReads(h, ["a", "b", "c", "d"]);
    const live = await h.gate.taskLog(p.id, { fromLine: 3 });
    expect(calls).toEqual([3]);
    expect(live.lines.map((l) => [l.text, l.at])).toEqual([["d", null]]);
    expect(live.truncated).toBe(true);
  });

  it("falls back to an untimed live read when no record exists", async () => {
    const h = makeHarness();
    h.hv.caps = { ...h.hv.caps, taskLog: false };
    h.hv.taskLog = async () => ({ lines: [{ n: 0, text: "live password=hunter2" }], nextLine: 1 });
    const p = await planApproved(h, "vm.reboot", 101);
    await h.gate.applyChange(opCaller, p.id);
    expect(await stored(h, p.id)).toBeNull();
    const page = await h.gate.taskLog(p.id, { fromLine: 0 });
    expect(page.lines).toHaveLength(1);
    expect(page.lines[0]?.at).toBeNull();
    expect(page.lines[0]?.text).not.toContain("hunter2");
    expect(page.nextLine).toBe(1);
    expect(page.truncated).toBe(false);
  });
});

describe("task-log reads of a running step", () => {
  /** Applies a reboot that stores `a b c`, then marks the step running again. */
  const runningStep = async () => {
    const h = makeHarness();
    h.hv.script({ runs: 1 });
    growingLog(h, [["a", "b"], ["c"], []]);
    const p = await planApproved(h, "vm.reboot", 101);
    await h.gate.applyChange(opCaller, p.id);
    const plan = await h.store.get<PlanRecord>("plan", p.id);
    if (!plan) throw new Error("no plan");
    const steps = plan.steps.map((s) => ({ ...s, status: "running" as const }));
    await h.store.compareAndSet("plan", p.id, plan.version, {
      ...plan,
      steps,
      version: plan.version + 1,
    });
    // While the step runs, capture has not yet marked the record complete.
    const done = (await stored(h, p.id)) as TaskLogRecord;
    await h.store.compareAndSet("task-log", done.id, done.version, {
      ...done,
      complete: false,
      version: done.version + 1,
    });
    const rec = (await stored(h, p.id)) as TaskLogRecord;
    const calls: number[] = [];
    h.hv.taskLog = async (_t, { fromLine }) => {
      calls.push(fromLine);
      return { lines: [{ n: fromLine, text: "live" }], nextLine: fromLine + 1 };
    };
    return { h, p, rec, calls };
  };

  it("returns no lines and the same cursor when the record lags, without reading the hypervisor", async () => {
    const { h, p, calls } = await runningStep();
    const page = await h.gate.taskLog(p.id, { fromLine: 3 });
    expect(page).toEqual({ lines: [], nextLine: 3, truncated: false });
    expect(calls).toEqual([]);
  });

  it("returns an empty page without reading the hypervisor when no record exists yet", async () => {
    const h = makeHarness();
    h.hv.script({ runs: 1 });
    let reads = 0;
    h.hv.taskLog = async () => {
      reads++;
      throw new Error("capture stores nothing");
    };
    let seen: unknown = null;
    let readsDuringReader = -1;
    const origStatus = h.hv.taskStatus.bind(h.hv);
    h.hv.taskStatus = async (t) => {
      if (seen === null) {
        const mid = await h.store.query<PlanRecord>("plan", {}, { limit: 1 });
        const id = mid.items[0]?.id;
        if (id) {
          const before = reads;
          seen = await h.gate.taskLog(id, { fromLine: 2 });
          readsDuringReader = reads - before;
        }
      }
      return origStatus(t);
    };
    const p = await planApproved(h, "vm.reboot", 101);
    await h.gate.applyChange(opCaller, p.id);
    expect(seen).toEqual({ lines: [], nextLine: 2, truncated: false });
    expect(readsDuringReader).toBe(0);
  });

  it("serves only timed lines to a reader polling faster than the capture, none skipped or repeated", async () => {
    const { h, p, rec, calls } = await runningStep();
    const first = await h.gate.taskLog(p.id, { fromLine: 0 });
    expect(first.lines.map((l) => l.text)).toEqual(["a", "b", "c"]);
    expect(first.lines.every((l) => l.at !== null)).toBe(true);
    const again = await h.gate.taskLog(p.id, { fromLine: first.nextLine });
    expect(again.lines).toEqual([]);
    expect(again.nextLine).toBe(3);
    // The capture stores a fourth line; the reader gets exactly that one.
    const next = {
      ...rec,
      lines: [...rec.lines, { n: 3, text: "d", at: "2026-01-01T00:00:01.000Z" }],
      cursor: 4,
      version: rec.version + 1,
    } as TaskLogRecord;
    await h.store.compareAndSet("task-log", rec.id, rec.version, next);
    const last = await h.gate.taskLog(p.id, { fromLine: again.nextLine });
    expect(last.lines.map((l) => [l.text, l.at])).toEqual([["d", "2026-01-01T00:00:01.000Z"]]);
    expect(last.nextLine).toBe(4);
    expect(calls).toEqual([]);
  });
});

describe("task-log capture reads every page", () => {
  /** A log of `all`, served `pageSize` lines at a time; `visibleAfter` reads return nothing. */
  const pagedLog = (h: Harness, all: string[], pageSize: number, visibleAfter = 0) => {
    let reads = 0;
    h.hv.taskLog = async (_t, { fromLine }): Promise<TaskLogPage> => {
      reads++;
      const slice = reads <= visibleAfter ? [] : all.slice(fromLine, fromLine + pageSize);
      return {
        lines: slice.map((text, i) => ({ n: fromLine + i, text })),
        nextLine: fromLine + slice.length,
      };
    };
    return { reads: () => reads };
  };

  it("stores several unread pages of one poll with one receive time", async () => {
    const h = makeHarness();
    pagedLog(h, ["a", "b", "c", "d", "e"], 2);
    const p = await planApproved(h, "vm.reboot", 101);
    await h.gate.applyChange(opCaller, p.id);
    const rec = await stored(h, p.id);
    expect(rec?.lines.map((l) => l.text)).toEqual(["a", "b", "c", "d", "e"]);
    expect(new Set(rec?.lines.map((l) => l.at)).size).toBe(1);
    expect(rec?.cursor).toBe(5);
    expect(rec?.version).toBe(1);
  });

  it("stores a multi-page final log complete", async () => {
    const h = makeHarness();
    h.hv.script({ runs: 1 });
    const all = ["l1", "l2", "l3", "l4", "l5", "l6", "l7"];
    pagedLog(h, all, 3, 1); // the first poll (task still running) sees nothing
    const p = await planApproved(h, "vm.reboot", 101);
    await h.gate.applyChange(opCaller, p.id);
    const rec = await stored(h, p.id);
    expect(rec?.lines.map((l) => l.text)).toEqual(all);
    expect(rec?.cursor).toBe(7);
    expect(rec?.complete).toBe(true);
    expect(rec?.truncated).toBe(false);
  });

  it("sets truncated with the cursor after the last stored line when the cap lands mid-pages", async () => {
    const h = makeHarness({ taskLogMaxLines: 3 });
    pagedLog(h, ["a", "b", "c", "d", "e", "f"], 2);
    const p = await planApproved(h, "vm.reboot", 101);
    await h.gate.applyChange(opCaller, p.id);
    const rec = await stored(h, p.id);
    expect(rec?.lines.map((l) => l.text)).toEqual(["a", "b", "c"]);
    expect(rec?.truncated).toBe(true);
    expect(rec?.cursor).toBe(3);
    expect(rec?.complete).toBe(true);
  });

  it("stops the loop when a page does not advance nextLine", async () => {
    const h = makeHarness();
    let reads = 0;
    h.hv.taskLog = async (_t, { fromLine }) => {
      reads++;
      return { lines: [{ n: fromLine, text: "x" }], nextLine: fromLine };
    };
    const p = await planApproved(h, "vm.reboot", 101);
    const done = await h.gate.applyChange(opCaller, p.id);
    expect(done.outcome).toBe("succeeded");
    expect(reads).toBe(1);
    const rec = await stored(h, p.id);
    expect(rec?.lines.map((l) => l.text)).toEqual(["x"]);
  });

  it("stores nothing from a call whose later page read fails, then retries from the stored position", async () => {
    const h = makeHarness();
    h.hv.script({ runs: 1 });
    const all = ["a", "b", "c", "d"];
    let call = 0;
    h.hv.taskLog = async (_t, { fromLine }) => {
      call++;
      if (call === 2) throw new Error("blip"); // second page of the first capture call
      const slice = all.slice(fromLine, fromLine + 2);
      return {
        lines: slice.map((text, i) => ({ n: fromLine + i, text })),
        nextLine: fromLine + slice.length,
      };
    };
    const p = await planApproved(h, "vm.reboot", 101);
    const done = await h.gate.applyChange(opCaller, p.id);
    expect(done.outcome).toBe("succeeded");
    const rec = await stored(h, p.id);
    expect(rec?.lines.map((l) => l.text)).toEqual(all);
  });
});
