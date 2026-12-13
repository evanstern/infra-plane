import { describe, expect, it } from "vitest";
import { isGateError, type PlanRecord } from "../src/domain/plan.js";
import { TASK_LOG_MAX_LINES, type TaskLogRecord, taskLogId } from "../src/domain/task-log.js";
import type { HypervisorBackup, TaskLogPage } from "../src/ports/hypervisor.js";
import { type Harness, makeHarness, opCaller, planApproved } from "./support/harness.js";

const GIB = 1024 ** 3;

const backupOf = (vmid: number, storage: string, over: Partial<HypervisorBackup> = {}) =>
  ({
    id: `${storage}:backup/vzdump-${vmid}-${over.at?.getTime() ?? 0}`,
    vmid,
    node: "node-a",
    storage,
    at: new Date("2025-12-31T00:00:00Z"),
    outcome: "ok",
    sizeBytes: 2 * GIB,
    verification: null,
    ...over,
  }) satisfies HypervisorBackup;

const withBackups = (over: Parameters<typeof makeHarness>[0] = {}): Harness => {
  const h = makeHarness(over);
  h.hv.caps = { ...h.hv.caps, backups: { list: true, create: true } };
  return h;
};

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    if (isGateError(e)) return e.code;
    throw e;
  }
  return "no error";
};

const plan = (h: Harness, vmid = 101, params?: Record<string, unknown>): Promise<PlanRecord> =>
  h.gate.planChange(opCaller, { action: "vm.backup", vmid, ...(params ? { params } : {}) });

describe("vm.backup plan", () => {
  it("states the VM, storage, mode and the newest backup's size; destructive is false", async () => {
    const h = withBackups({ backupDefaultStorage: "store1" });
    h.hv.backupList = [backupOf(101, "other", { sizeBytes: GIB }), backupOf(101, "store1")];
    const p = await plan(h);
    expect(p.action).toBe("vm.backup");
    expect(p.destructive).toBe(false);
    expect(p.params).toEqual({ storage: "store1", mode: "snapshot", compress: "zstd" });
    expect(p.steps).toHaveLength(1);
    expect(p.steps[0]).toMatchObject({
      kind: "vm.backup",
      params: { storage: "store1", mode: "snapshot", compress: "zstd" },
    });
    expect(p.expectedResult).toContain("web");
    expect(p.expectedResult).toContain("101");
    expect(p.expectedResult).toContain("store1");
    expect(p.expectedResult).toContain("snapshot");
    expect(p.expectedResult).toMatch(/\d(\.\d)? GiB/);
    expect(h.hv.calls).toHaveLength(0); // planning changes nothing
  });

  it("reports the newest successful backup's size and ignores failed runs", async () => {
    const h = withBackups({ backupDefaultStorage: "store1" });
    h.hv.backupList = [
      backupOf(101, "store1", { at: new Date("2025-12-01T00:00:00Z"), sizeBytes: GIB }),
      backupOf(101, "store1", { at: new Date("2025-12-30T00:00:00Z"), sizeBytes: 3 * GIB }),
      backupOf(101, "(unknown)", {
        at: new Date("2025-12-31T12:00:00Z"),
        outcome: "failed",
        sizeBytes: null,
      }),
      backupOf(102, "store1", { sizeBytes: 9 * GIB }),
    ];
    const p = await plan(h);
    expect(p.expectedResult).toContain("3.0 GiB");
    expect(p.expectedResult).not.toContain("9.0 GiB");
  });

  it("says there is no previous backup when the VM has none", async () => {
    const h = withBackups({ backupDefaultStorage: "store1" });
    const p = await plan(h);
    expect(p.expectedResult).toContain("no previous backup");
  });

  it("storage: the plan's own param wins over the config default", async () => {
    const h = withBackups({ backupDefaultStorage: "store1" });
    h.hv.backupList = [backupOf(101, "store2")];
    expect((await plan(h, 101, { storage: "store3" })).params.storage).toBe("store3");
  });

  it("storage: config default, then the newest backup's storage, else precheck-failed", async () => {
    const a = withBackups({ backupDefaultStorage: "cfg" });
    a.hv.backupList = [backupOf(101, "store2")];
    expect((await plan(a)).params.storage).toBe("cfg");

    const b = withBackups();
    b.hv.backupList = [
      backupOf(101, "old", { at: new Date("2025-11-01T00:00:00Z") }),
      backupOf(101, "new", { at: new Date("2025-12-01T00:00:00Z") }),
      backupOf(101, "(unknown)", {
        at: new Date("2025-12-31T00:00:00Z"),
        outcome: "failed",
        sizeBytes: null,
      }),
    ];
    expect((await plan(b)).params.storage).toBe("new");

    const c = withBackups();
    expect(await codeOf(plan(c))).toBe("precheck-failed");
  });

  it("compress: zstd by default, the config default next, the plan's own param first (spec 107 SC2)", async () => {
    const a = withBackups({ backupDefaultStorage: "store1" });
    expect((await plan(a)).params.compress).toBe("zstd");
    const b = withBackups({ backupDefaultStorage: "store1", backupCompress: "gzip" });
    expect((await plan(b)).params.compress).toBe("gzip");
    expect((await plan(b, 101, { compress: "lzo" })).params.compress).toBe("lzo");
    expect((await plan(b, 101, { compress: "none" })).params.compress).toBe("none");
  });

  it("compress: the mode is in the step, and a bad value is bad-input (spec 107 SC2)", async () => {
    const h = withBackups({ backupDefaultStorage: "store1" });
    const p = await plan(h, 101, { compress: "lzo" });
    expect(p.steps[0]?.params).toMatchObject({ compress: "lzo" });
    const q = await plan(h, 101, { compress: "none" });
    expect(q.steps[0]?.params).toMatchObject({ compress: "none" });
    for (const bad of ["bzip2", "", 7, "ZSTD"]) {
      expect(await codeOf(plan(h, 101, { compress: bad }))).toBe("bad-input");
    }
  });

  it("compress: the expected result names the mode, or says uncompressed (spec 107 SC3)", async () => {
    const h = withBackups({ backupDefaultStorage: "store1" });
    expect((await plan(h)).expectedResult).toContain("compressed with zstd");
    expect((await plan(h, 101, { compress: "gzip" })).expectedResult).toContain(
      "compressed with gzip",
    );
    const none = (await plan(h, 101, { compress: "none" })).expectedResult;
    expect(none).toContain("uncompressed");
    expect(none).not.toContain("compressed with");
  });

  it("refuses bad params with bad-input", async () => {
    const h = withBackups({ backupDefaultStorage: "store1" });
    expect(await codeOf(plan(h, 101, { storage: 7 }))).toBe("bad-input");
    expect(await codeOf(plan(h, 101, { storage: "" }))).toBe("bad-input");
    expect(await codeOf(plan(h, 101, { storage: "a b;c" }))).toBe("bad-input");
    expect(await codeOf(plan(h, 101, { mode: "stop" }))).toBe("bad-input");
  });

  it("is unsupported without backups.create", async () => {
    const h = makeHarness({ backupDefaultStorage: "store1" });
    expect(await codeOf(plan(h))).toBe("unsupported");
    h.hv.caps = { ...h.hv.caps, backups: { list: true, create: false } };
    expect(await codeOf(plan(h))).toBe("unsupported");
  });

  it("is refused as not-found for an unknown VM", async () => {
    const h = withBackups({ backupDefaultStorage: "store1" });
    expect(await codeOf(plan(h, 4242))).toBe("not-found");
  });

  it("passes a precheck refusal through, and refuses a second plan while the VM is locked", async () => {
    const h = withBackups({ backupDefaultStorage: "store1" });
    h.hv.precheckResult = (ref, a) =>
      a.kind === "vm.backup" && h.hv.vms.get(ref.vmid)?.lock
        ? { ok: false, reason: "VM is locked (backup)" }
        : { ok: true };
    await plan(h); // first plan is fine
    h.hv.patchVm(101, { lock: "backup" });
    await expect(plan(h)).rejects.toMatchObject({ code: "precheck-failed" });
  });

  it("an approved plan drifts when the VM gets locked", async () => {
    const h = withBackups({ backupDefaultStorage: "store1" });
    const p = await planApproved(h, "vm.backup", 101);
    h.hv.patchVm(101, { lock: "backup" });
    await expect(h.gate.applyChange(opCaller, p.id)).rejects.toMatchObject({ code: "drift" });
    expect((await h.gate.getPlan(p.id)).outcomeMessage).toContain("lock");
    expect(h.hv.calls).toHaveLength(0);
  });
});

describe("vm.backup apply", () => {
  it("calls the hypervisor with the planned storage and snapshot mode", async () => {
    const h = withBackups({ backupDefaultStorage: "store1" });
    h.hv.script({ runs: 1 });
    const p = await planApproved(h, "vm.backup", 101);
    const done = await h.gate.applyChange(opCaller, p.id);
    expect(done.status).toBe("applied");
    expect(done.outcome).toBe("succeeded");
    expect(h.hv.calls).toEqual([
      {
        action: "backup",
        ref: { node: "node-a", vmid: 101 },
        args: { storage: "store1", mode: "snapshot", compress: "zstd" },
      },
    ]);
  });

  it("calls the hypervisor with the resolved compression mode (spec 107)", async () => {
    const h = withBackups({ backupDefaultStorage: "store1", backupCompress: "gzip" });
    h.hv.script({ runs: 1 });
    const p = await planApproved(h, "vm.backup", 101, { compress: "none" });
    await h.gate.applyChange(opCaller, p.id);
    expect(h.hv.calls[0]?.args).toMatchObject({ compress: "none" });
  });

  it("captures the task log", async () => {
    const h = withBackups({ backupDefaultStorage: "store1" });
    const all = ["INFO: starting", "INFO: 50%", "INFO: done token=abc123"];
    h.hv.taskLog = async (_t, { fromLine }): Promise<TaskLogPage> => ({
      lines: all.slice(fromLine).map((text, i) => ({ n: fromLine + i, text })),
      nextLine: all.length,
    });
    const p = await planApproved(h, "vm.backup", 101);
    await h.gate.applyChange(opCaller, p.id);
    const rec = await h.store.get<TaskLogRecord>("task-log", taskLogId(p.id, 0));
    expect(rec?.lines.map((l) => l.text)).toEqual([
      "INFO: starting",
      "INFO: 50%",
      "INFO: done [redacted]",
    ]);
    expect(rec?.complete).toBe(true);
  });

  it("a task failure ends the plan failed", async () => {
    const h = withBackups({ backupDefaultStorage: "store1" });
    h.hv.script({ final: "failed", message: "ERROR: storage full" });
    const p = await planApproved(h, "vm.backup", 101);
    const done = await h.gate.applyChange(opCaller, p.id);
    expect(done.outcome).toBe("failed");
  });

  it("a step running past the default 15-minute deadline still ends ok under the backup deadline (R11)", async () => {
    // Each poll waits one minute of fake time; 20 polls run past 15 minutes.
    const h = withBackups({ backupDefaultStorage: "store1", pollMs: 60_000 });
    h.hv.script({ runs: 20 }, { runs: 20 });
    const p = await planApproved(h, "vm.backup", 101);
    const done = await h.gate.applyChange(opCaller, p.id, { waitSec: 60 });
    await h.gate.idle();
    const final = await h.gate.getPlan(p.id);
    expect(done.status === "applied" || final.status === "applied").toBe(true);
    expect(final.outcome).toBe("succeeded");

    // The same wait ends another action unknown: its deadline did not move.
    const q = await planApproved(h, "vm.reboot", 101);
    await h.gate.applyChange(opCaller, q.id, { waitSec: 60 });
    await h.gate.idle();
    const reboot = await h.gate.getPlan(q.id);
    expect(reboot.outcome).toBe("unknown");
  });

  it("ends unknown past its own backup deadline", async () => {
    const h = withBackups({
      backupDefaultStorage: "store1",
      pollMs: 60_000,
      backupStepDeadlineMs: 5 * 60_000,
    });
    h.hv.script({ runs: 20 });
    const p = await planApproved(h, "vm.backup", 101);
    await h.gate.applyChange(opCaller, p.id, { waitSec: 60 });
    await h.gate.idle();
    expect((await h.gate.getPlan(p.id)).outcome).toBe("unknown");
  });

  it("a task log over TASK_LOG_MAX_LINES does not change the outcome", async () => {
    const h = withBackups({ backupDefaultStorage: "store1" });
    const total = TASK_LOG_MAX_LINES + 500;
    h.hv.taskLog = async (_t, { fromLine }): Promise<TaskLogPage> => {
      const page = Math.min(total, fromLine + 1000);
      return {
        lines: Array.from({ length: page - fromLine }, (_, i) => ({
          n: fromLine + i,
          text: `line ${fromLine + i}`,
        })),
        nextLine: page,
      };
    };
    h.hv.script({ runs: 1 });
    const p = await planApproved(h, "vm.backup", 101);
    const done = await h.gate.applyChange(opCaller, p.id);
    expect(done.status).toBe("applied");
    expect(done.outcome).toBe("succeeded");
    const rec = await h.store.get<TaskLogRecord>("task-log", taskLogId(p.id, 0));
    expect(rec?.truncated).toBe(true);
    expect(rec?.lines).toHaveLength(TASK_LOG_MAX_LINES);
  });
});
