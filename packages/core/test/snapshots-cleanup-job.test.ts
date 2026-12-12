// Spec 050 T001: the snapshots.propose-cleanup job kind (D5, record). Per VM it proposes one
// snapshot.delete plan, as the system actor, holding that VM's safety snapshots past the keep rule;
// it skips a VM with an open snapshot.delete plan; it never approves and never applies.
import { describe, expect, it } from "vitest";
import { createJobRegistry, JOB_KINDS, type JobContext } from "../src/app/scheduler/jobs.js";
import {
  createSnapshotsProposeCleanupJob,
  SNAPSHOTS_PROPOSE_CLEANUP_JOB_ID,
} from "../src/app/snapshots-cleanup-job.js";
import { type Harness, makeHarness, opCaller, operator } from "./support/harness.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const daysAgo = (d: number): Date => new Date(NOW.getTime() - d * 86_400_000);

const ctx: JobContext = {
  now: NOW,
  deadline: new Date(NOW.getTime() + 600_000),
  signal: new AbortController().signal,
  clock: () => NOW,
  sources: [],
};

const safety = (h: Harness, vmid: number, n: number, age: number): void =>
  h.hv.addSnapshot(vmid, `ip-safety-${String(n).padStart(8, "0")}`, false, {
    takenAt: daysAgo(age),
  });

const setup = (rule = { keep: 3, maxAgeDays: 30 }) => {
  const h = makeHarness();
  const job = createSnapshotsProposeCleanupJob({ gate: h.gate, hypervisor: h.hv, rule });
  return { h, job };
};

const plans = async (h: Harness) =>
  (await h.gate.listPlans({}, { limit: 100 })).items.filter((p) => p.action === "snapshot.delete");

describe("snapshots.propose-cleanup job kind", () => {
  it("is a record job and registers into the job registry", () => {
    const { job } = setup();
    expect(job.id).toBe(SNAPSHOTS_PROPOSE_CLEANUP_JOB_ID);
    expect(job.id).toBe("snapshots.propose-cleanup");
    expect(job.effect).toBe("record");
    const reg = createJobRegistry({ kinds: [...JOB_KINDS, job], sources: [] });
    expect(reg.get("snapshots.propose-cleanup")?.title).toBe("Propose safety snapshot clean-up");
    expect(JOB_KINDS.map((k) => k.id)).not.toContain("snapshots.propose-cleanup");
  });

  it("five safety snapshots, keep 3: one plan with the two oldest names, as the system actor", async () => {
    const { h, job } = setup();
    h.hv.addSnapshot(101, "before-upgrade", false, { takenAt: daysAgo(200) });
    for (const n of [1, 2, 3, 4, 5]) safety(h, 101, n, n);
    const r = await job.run(ctx, {});
    expect(r.outcome).toBe("succeeded");
    const open = await plans(h);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({
      action: "snapshot.delete",
      status: "pending",
      vmid: 101,
      destructive: true,
      requestedBy: { kind: "system" },
    });
    expect([...((open[0]?.params.names ?? []) as string[])].sort()).toEqual([
      "ip-safety-00000004",
      "ip-safety-00000005",
    ]);
    expect(r.summary).toContain("proposed 1");
    expect(r.summary).toContain("vm:101");
    expect(r.rows).toEqual([{ subject: "vm:101", result: "proposed", detail: null }]);
  });

  it("never approves and never applies", async () => {
    const { h, job } = setup();
    for (const n of [1, 2, 3, 4]) safety(h, 101, n, n);
    await job.run(ctx, {});
    expect(h.hv.calls).toEqual([]);
    expect((await plans(h)).map((p) => p.status)).toEqual(["pending"]);
    expect((await h.hv.listSnapshots({ node: "node-a", vmid: 101 })).length).toBe(4);
  });

  it("a second run proposes none while the plan is open, and names the VM as skipped", async () => {
    const { h, job } = setup();
    for (const n of [1, 2, 3, 4, 5]) safety(h, 101, n, n);
    await job.run(ctx, {});
    const second = await job.run(ctx, {});
    expect(await plans(h)).toHaveLength(1);
    expect(second.summary).toContain("proposed 0");
    expect(second.summary).toContain("skipped 1");
    expect(second.summary).toContain("vm:101");
    expect(second.rows).toEqual([
      { subject: "vm:101", result: "skipped", detail: "a snapshot delete plan is already open" },
    ]);
  });

  it("an approved plan counts as open too, and a rejected one does not", async () => {
    const { h, job } = setup();
    for (const n of [1, 2, 3, 4]) safety(h, 101, n, n);
    await job.run(ctx, {});
    const [p] = await plans(h);
    if (!p) throw new Error("no plan");
    const approved = await h.gate.approve(operator, "Op", p.id, p.version);
    await job.run(ctx, {});
    expect(await plans(h)).toHaveLength(1);
    expect(approved.status).toBe("approved");

    const other = setup();
    for (const n of [1, 2, 3, 4]) safety(other.h, 101, n, n);
    await other.job.run(ctx, {});
    const [q] = await plans(other.h);
    if (!q) throw new Error("no plan");
    await other.h.gate.reject(operator, "Op", q.id, q.version);
    await other.job.run(ctx, {});
    expect(await plans(other.h)).toHaveLength(2);
  });

  it("a plan for another action on the VM does not block it", async () => {
    const { h, job } = setup();
    for (const n of [1, 2, 3, 4]) safety(h, 101, n, n);
    await h.gate.planChange(opCaller, { action: "vm.reboot", vmid: 101 });
    await job.run(ctx, {});
    expect(await plans(h)).toHaveLength(1);
  });

  it("proposes per VM, and a VM with nothing past the rule gets no plan", async () => {
    const { h, job } = setup();
    for (const n of [1, 2, 3, 4]) safety(h, 101, n, n);
    for (const n of [1, 2]) safety(h, 102, n, n);
    const r = await job.run(ctx, {});
    const open = await plans(h);
    expect(open.map((p) => p.vmid)).toEqual([101]);
    expect(r.rows).toEqual([{ subject: "vm:101", result: "proposed", detail: null }]);
  });

  it("proposes a snapshot older than the maximum age even inside the keep count", async () => {
    const { h, job } = setup();
    safety(h, 101, 1, 1);
    safety(h, 101, 2, 40);
    await job.run(ctx, {});
    const [p] = await plans(h);
    expect(p?.params).toEqual({ names: ["ip-safety-00000002"] });
  });

  it("never proposes the newest safety snapshot or an operator's snapshot", async () => {
    const { h, job } = setup();
    h.hv.addSnapshot(101, "before-upgrade", false, { takenAt: daysAgo(500) });
    safety(h, 101, 1, 400);
    const r = await job.run(ctx, {});
    expect(await plans(h)).toHaveLength(0);
    expect(r.outcome).toBe("succeeded");
    expect(r.summary).toContain("proposed 0");
  });

  it("proposes at most 20 names a plan; the rest wait for the next run", async () => {
    const { h, job } = setup({ keep: 1, maxAgeDays: 3650 });
    for (let n = 1; n <= 25; n++) safety(h, 101, n, n);
    await job.run(ctx, {});
    const [p] = await plans(h);
    expect(p?.params.names).toHaveLength(20);
    // Oldest first, so what is left over is the newer part of the surplus.
    expect(p?.params.names).toContain("ip-safety-00000025");
    expect(p?.params.names).not.toContain("ip-safety-00000002");
  });

  it("a VM the gate refuses is skipped with the refusal's code, and the run goes on", async () => {
    const { h, job } = setup();
    for (const n of [1, 2, 3, 4]) safety(h, 101, n, n);
    for (const n of [1, 2, 3, 4]) safety(h, 102, n, n);
    h.hv.precheckResult = (ref) =>
      ref.vmid === 101 ? { ok: false, reason: "VM is locked (backup)" } : { ok: true };
    const r = await job.run(ctx, {});
    expect(r.outcome).toBe("succeeded");
    expect(r.rows).toEqual([
      { subject: "vm:101", result: "skipped", detail: "refused: precheck-failed" },
      { subject: "vm:102", result: "proposed", detail: null },
    ]);
  });
});
