// Spec 049 T003: the always-run rule in the gate, and the drill.run and drill.cleanup families:
// plan refusals, the apply paths (pass, failed check, failed restore, failed start, failed
// teardown), drift on a pruned backup, pool full, recovery, and the system actor.
import { describe, expect, it } from "vitest";
import { createWorkloadFamily } from "../src/app/gate-workload.js";
import { isGateError, type PlanRecord } from "../src/domain/plan.js";
import type { RestoreProof } from "../src/domain/restore-proof.js";
import type { HypervisorBackup } from "../src/ports/hypervisor.js";
import { type Harness, makeHarness, opCaller, operator, planApproved } from "./support/harness.js";
import { createStubDrill, type StubDrill, stubDrillBackups } from "./support/stub-drill.js";

const backupOf = (
  id: string,
  at: string,
  over: Partial<HypervisorBackup> = {},
): HypervisorBackup => ({
  id,
  vmid: 101,
  node: "node-a",
  storage: "store1",
  at: new Date(at),
  outcome: "ok",
  sizeBytes: 1000,
  verification: null,
  ...over,
});

const CHECKS = [{ kind: "boot" }, { kind: "agent" }, { kind: "file", path: "/etc/app.conf" }];

const setup = (
  over: { checks?: unknown; resolveSecret?: (name: string) => string | undefined } = {},
): { h: Harness; drill: StubDrill } => {
  const drill = createStubDrill();
  let h!: Harness;
  h = makeHarness({
    drill: {
      port: drill,
      checksFor: () => ({
        checks: (over.checks ?? CHECKS) as never,
        bootTimeoutSec: 120,
      }),
      ...(over.resolveSecret ? { resolveSecret: over.resolveSecret } : {}),
      backups: {
        state: () => stubDrillBackups(h.store, h.now).state(),
        recordDrillProof: (planId, key, input) =>
          stubDrillBackups(h.store, h.now).recordDrillProof(planId, key, input),
      },
    },
  });
  h.hv.backupList = [
    backupOf("store1:vzdump-101-old", "2025-12-30T00:00:00Z"),
    backupOf("store1:vzdump-101-new", "2025-12-31T00:00:00Z"),
  ];
  return { h, drill };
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

const messageOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    if (isGateError(e)) return e.message;
    throw e;
  }
  return "";
};

const proofs = async (h: Harness): Promise<RestoreProof[]> =>
  (await h.store.query<RestoreProof>("restore-proof", {}, { limit: 50 })).items;

const run = async (h: Harness, plan: PlanRecord): Promise<PlanRecord> => {
  const approved = await h.gate.approve(operator, "Op", plan.id, plan.version);
  await h.gate.applyChange(opCaller, approved.id, { waitSec: 5 });
  await h.gate.idle();
  return h.gate.getPlan(plan.id);
};

const planRun = (h: Harness, params?: Record<string, unknown>) =>
  h.gate.planChange(opCaller, { action: "drill.run", vmid: 101, ...(params ? { params } : {}) });

describe("drill.run plan", () => {
  it("picks the newest ok, unfailed backup and freezes the checks", async () => {
    const { h } = setup();
    h.hv.backupList.push(
      backupOf("store1:vzdump-101-newest-bad", "2026-01-01T00:00:00Z", { verification: "failed" }),
      backupOf("store1:vzdump-101-newest-failed", "2026-01-01T00:00:00Z", { outcome: "failed" }),
    );
    const p = await planRun(h);
    expect(p.status).toBe("pending");
    expect(p.destructive).toBe(false);
    expect(p.params).toMatchObject({ backupId: "store1:vzdump-101-new", bootTimeoutSec: 120 });
    expect(p.params.checks).toEqual(CHECKS);
    expect(p.steps.map((s) => s.kind)).toEqual([
      "drill.restore",
      "drill.start",
      "drill.check",
      "drill.record",
      "drill.teardown",
    ]);
    expect(p.fingerprint).toMatchObject({ backupId: "store1:vzdump-101-new", backupExists: true });
    expect(p.expectedResult).toContain("file /etc/app.conf");
  });

  it("takes the named backup", async () => {
    const { h } = setup();
    const p = await planRun(h, { backupId: "store1:vzdump-101-old" });
    expect(p.params.backupId).toBe("store1:vzdump-101-old");
  });

  it("refuses with clear text: no restorable backup, a bad named backup, a full pool", async () => {
    const { h, drill } = setup();
    expect(await messageOf(planRun(h, { backupId: "nope" }))).toContain("has no backup nope");
    h.hv.backupList = [backupOf("b", "2025-12-31T00:00:00Z", { verification: "failed" })];
    expect(await messageOf(planRun(h))).toContain("no restorable backup");
    h.hv.backupList = [backupOf("b", "2025-12-31T00:00:00Z")];
    drill.poolSize = 0;
    expect(await messageOf(planRun(h))).toContain("no free drill VM id");
    expect(await codeOf(planRun(h))).toBe("precheck-failed");
  });

  it("refuses when the adapter cannot restore the backup kind", async () => {
    const { h, drill } = setup();
    drill.capabilities = () => ({ sources: [], checks: ["boot"], exec: false });
    expect(await codeOf(planRun(h))).toBe("unsupported");
  });

  it("refuses an unknown VM, and is unsupported without a drill configuration", async () => {
    const { h } = setup();
    expect(await codeOf(h.gate.planChange(opCaller, { action: "drill.run", vmid: 999 }))).toBe(
      "not-found",
    );
    const bare = makeHarness();
    expect(await codeOf(bare.gate.planChange(opCaller, { action: "drill.run", vmid: 101 }))).toBe(
      "unsupported",
    );
  });
});

describe("drill.run apply", () => {
  it("passes: restores, starts, checks, records a passed proof by drill and tears down", async () => {
    const { h, drill } = setup();
    const done = await run(h, await planRun(h));
    expect(done.outcome).toBe("succeeded");
    expect(done.steps.map((s) => s.status)).toEqual(Array(5).fill("succeeded"));
    expect(drill.calls.map((c) => c.split(" ")[0])).toEqual([
      "prepare",
      "start",
      "probe",
      "teardown",
    ]);
    expect(drill.live.size).toBe(0);
    expect(JSON.parse(done.steps[0]?.message ?? "{}")).toEqual({
      targetId: "9900",
      label: "drill-9900",
    });
    const [proof] = await proofs(h);
    expect(proof).toMatchObject({
      subject: "vm:101",
      backupId: "store1:vzdump-101-new",
      outcome: "passed",
      restoredTo: "drill-9900",
      author: { kind: "drill", planId: done.id },
    });
    expect(proof?.checks).toContain("file /etc/app.conf: passed");
  });

  it("a failed check makes a failed proof, naming the file, and the plan still succeeds", async () => {
    const { h, drill } = setup();
    drill.checkStatus["/etc/app.conf"] = "failed";
    const done = await run(h, await planRun(h));
    expect(done.steps[2]?.status).toBe("succeeded"); // the check step itself
    expect(done.steps[3]?.status).toBe("succeeded");
    expect(done.outcome).toBe("succeeded");
    const [proof] = await proofs(h);
    expect(proof?.outcome).toBe("failed");
    expect(proof?.checks).toContain("file /etc/app.conf: failed");
    expect(drill.live.size).toBe(0);
  });

  const APP_CHECKS = [
    { kind: "boot" },
    { kind: "agent" },
    { kind: "database", engine: "postgres", query: "select 1", runAs: "postgres" },
    { kind: "http", url: "http://localhost:8080/health", required: false },
  ];

  it("a failed advisory check is listed and the proof still passes (spec 067 D6)", async () => {
    const { h, drill } = setup({ checks: APP_CHECKS });
    drill.checkStatus.http = "failed";
    const done = await run(h, await planRun(h));
    expect(done.outcome).toBe("succeeded");
    const [proof] = await proofs(h);
    expect(proof?.outcome).toBe("passed");
    expect(proof?.checks).toContain("http http://localhost:8080/health: failed (advisory)");
    expect(proof?.checks).toContain("database postgres: passed");
  });

  it("a failed required in-guest check fails the proof", async () => {
    const { h, drill } = setup({ checks: APP_CHECKS });
    drill.checkStatus.database = "failed";
    await run(h, await planRun(h));
    const [proof] = await proofs(h);
    expect(proof?.outcome).toBe("failed");
  });

  it("the plan preview lists each new check and how it logs in", async () => {
    const { h } = setup({
      checks: [
        ...APP_CHECKS,
        {
          kind: "database",
          engine: "mysql",
          query: "select 1",
          secret: { env: "MYSQL_DRILL_PASSWORD" },
        },
      ],
    });
    const plan = await planRun(h);
    expect(plan.expectedResult).toContain("as local user postgres");
    expect(plan.expectedResult).toContain("with secret MYSQL_DRILL_PASSWORD");
    expect(plan.expectedResult).toContain("advisory");
  });

  it("refuses to plan in-guest checks when the adapter has no exec", async () => {
    const { h, drill } = setup({ checks: APP_CHECKS });
    drill.exec = false;
    expect(await codeOf(planRun(h))).toBe("unsupported");
  });

  it("resolves a secret at apply time, hands it to the probe only, and stores it nowhere", async () => {
    const value = "pw-value-for-the-test-1234";
    const { h, drill } = setup({
      checks: [
        { kind: "boot" },
        { kind: "agent" },
        {
          kind: "database",
          engine: "postgres",
          query: "select 1",
          secret: { env: "PG_DRILL_PASSWORD" },
        },
      ],
      resolveSecret: (n) => (n === "PG_DRILL_PASSWORD" ? value : undefined),
    });
    const plan = await planRun(h);
    const done = await run(h, plan);
    expect(drill.secretsSeen).toEqual([{ PG_DRILL_PASSWORD: value }]);
    const everything = JSON.stringify([
      plan,
      done,
      await proofs(h),
      await h.store.query("audit", {}, { limit: 500 }),
    ]);
    expect(everything).not.toContain(value);
    expect(everything).toContain("PG_DRILL_PASSWORD");
  });

  it("an unset secret reaches the probe as no value", async () => {
    const { h, drill } = setup({
      checks: [
        { kind: "database", engine: "postgres", query: "select 1", secret: { env: "NOPE" } },
      ],
    });
    await run(h, await planRun(h));
    expect(drill.secretsSeen).toEqual([{}]);
  });

  it("bounds the stored check results", async () => {
    const files = Array.from({ length: 80 }, (_, i) => ({
      kind: "file",
      path: `/p/${"x".repeat(80)}${i}`,
    }));
    const { h } = setup({ checks: [{ kind: "boot" }, { kind: "agent" }, ...files] });
    const done = await run(h, await planRun(h));
    expect((done.steps[2]?.message ?? "").length).toBeLessThanOrEqual(4000);
  });

  it("a failed restore makes no proof, skips start, check and record, and the plan fails", async () => {
    const { h, drill } = setup();
    drill.failRestore = true;
    const done = await run(h, await planRun(h));
    expect(done.steps.map((s) => s.status)).toEqual([
      "failed",
      "skipped",
      "skipped",
      "skipped",
      "succeeded", // teardown with no target is a no-op success
    ]);
    expect(done.outcome).toBe("failed");
    expect(await proofs(h)).toHaveLength(0);
    expect(drill.calls.some((c) => c.startsWith("teardown"))).toBe(false);
  });

  it("a failed start makes no proof but still tears the target down", async () => {
    const { h, drill } = setup();
    drill.failStart = true;
    const done = await run(h, await planRun(h));
    expect(done.steps.map((s) => s.status)).toEqual([
      "succeeded",
      "failed",
      "skipped",
      "skipped",
      "succeeded",
    ]);
    expect(done.outcome).toBe("failed");
    expect(await proofs(h)).toHaveLength(0);
    expect(drill.live.size).toBe(0);
  });

  it("a failed teardown fails the plan, after the proof, and leaves the target", async () => {
    const { h, drill } = setup();
    drill.failTeardown = true;
    const done = await run(h, await planRun(h));
    expect(done.steps[4]?.status).toBe("failed");
    expect(done.steps[3]?.status).toBe("succeeded");
    expect(done.outcome).toBe("failed");
    expect(await proofs(h)).toHaveLength(1);
    expect(drill.live.size).toBe(1);
  });

  it("refuses the apply as drift when the backup was pruned after planning", async () => {
    const { h, drill } = setup();
    const p = await planRun(h);
    const approved = await h.gate.approve(operator, "Op", p.id, p.version);
    h.hv.backupList = h.hv.backupList.filter((b) => b.id !== "store1:vzdump-101-new");
    expect(await codeOf(h.gate.applyChange(opCaller, approved.id))).toBe("drift");
    expect((await h.gate.getPlan(p.id)).status).toBe("invalid");
    expect(drill.calls).toEqual([]);
  });

  it("a second plan on the same VM drifts once the first was applied (the counter moved)", async () => {
    const { h } = setup();
    const a = await planRun(h);
    const b = await planRun(h);
    await run(h, a);
    const approvedB = await h.gate.approve(operator, "Op", b.id, b.version);
    expect(await codeOf(h.gate.applyChange(opCaller, approvedB.id))).toBe("drift");
  });

  it("an agent approving is refused, and so is the system actor", async () => {
    const { h } = setup();
    const p = await h.gate.planChange(
      { actor: { kind: "system" }, surface: "system" },
      { action: "drill.run", vmid: 101 },
    );
    expect(p.requestedBy).toEqual({ kind: "system" });
    expect(await codeOf(h.gate.approve({ kind: "system" }, "x", p.id, p.version))).toBe(
      "not-operator",
    );
    expect(await codeOf(h.gate.approve({ kind: "agent", keyId: "k" }, "x", p.id, p.version))).toBe(
      "not-operator",
    );
    expect((await h.gate.getPlan(p.id)).status).toBe("pending");
  });
});

describe("drill.cleanup", () => {
  it("plans against a leftover only, and removes it", async () => {
    const { h, drill } = setup();
    drill.failTeardown = true;
    await run(h, await planRun(h));
    drill.failTeardown = false;
    expect(
      await codeOf(
        h.gate.planChange(opCaller, { action: "drill.cleanup", params: { targetId: "1" } }),
      ),
    ).toBe("precheck-failed");
    const p = await h.gate.planChange(opCaller, {
      action: "drill.cleanup",
      params: { targetId: "9900" },
    });
    expect(p.target).toMatchObject({ kind: "drill", targetId: "9900", name: "drill-9900" });
    expect(p.vmid).toBeNull();
    expect(p.steps.map((s) => s.kind)).toEqual(["drill.teardown"]);
    const done = await run(h, p);
    expect(done.outcome).toBe("succeeded");
    expect(drill.live.size).toBe(0);
  });

  it("refuses a VM, host or workload id and a missing targetId", async () => {
    const { h } = setup();
    expect(await codeOf(h.gate.planChange(opCaller, { action: "drill.cleanup" }))).toBe(
      "bad-input",
    );
    expect(
      await codeOf(
        h.gate.planChange(opCaller, {
          action: "drill.cleanup",
          vmid: 101,
          params: { targetId: "1" },
        }),
      ),
    ).toBe("bad-input");
  });
});

describe("always-run steps and the other families", () => {
  it("the VM and workload families name no always-run step", () => {
    const wl = createWorkloadFamily({} as never, new Map());
    expect(wl.alwaysRun).toBeUndefined();
  });

  it("a VM rollback whose first step fails still skips the rest", async () => {
    const h = makeHarness();
    h.hv.addSnapshot(101, "snap1");
    h.hv.script({ final: "failed" });
    const approved = await planApproved(h, "snapshot.rollback", 101, { name: "snap1" });
    await h.gate.applyChange(opCaller, approved.id, { waitSec: 5 });
    await h.gate.idle();
    const done = await h.gate.getPlan(approved.id);
    expect(done.steps.map((s) => s.status)).toEqual(["failed", "skipped"]);
    expect(done.outcome).toBe("failed");
  });
});

describe("recovery", () => {
  it("runs the pending always-run step of a plan left applying, and closes it unknown", async () => {
    const { h, drill } = setup();
    const p = await planRun(h);
    // The process stopped after the restore: the plan is applying, restore done, the rest pending.
    const target = await drill.prepare(
      { kind: "hypervisor-vm", id: "x", vmid: 101, node: "n", storage: "s" },
      { planId: p.id },
    );
    drill.calls.length = 0;
    const stored = await h.store.get<PlanRecord & { version: number }>("plan", p.id);
    await h.store.compareAndSet("plan", p.id, stored?.version ?? 1, {
      ...(stored as PlanRecord & { version: number }),
      version: (stored?.version ?? 1) + 1,
      status: "applying",
      steps: p.steps.map((s, i) =>
        i === 0
          ? {
              ...s,
              status: "succeeded",
              message: JSON.stringify({ targetId: target.id, label: target.label }),
            }
          : i === 1
            ? { ...s, status: "running" }
            : s,
      ),
    } as never);
    expect(await h.gate.recover()).toBe(1);
    const done = await h.gate.getPlan(p.id);
    expect(done.status).toBe("applied");
    expect(done.outcome).toBe("unknown");
    expect(done.steps.map((s) => s.status)).toEqual([
      "succeeded",
      "unknown",
      "skipped",
      "skipped",
      "succeeded",
    ]);
    expect(drill.calls).toEqual([`teardown ${target.id}`]);
    expect(drill.live.size).toBe(0);
  });
});

describe("drill.run brief (spec 140)", () => {
  it("names the backup by time and size and the temporary VM id before approval; apply uses it", async () => {
    const { h, drill } = setup();
    h.hv.backupList = [
      backupOf("store1:vzdump-101-new", "2025-12-31T02:00:00Z", { sizeBytes: 18.4e9 }),
    ];
    const plan = await planRun(h);
    const brief = plan.brief;
    expect(brief).toBeDefined();
    expect(brief?.title).not.toContain("drill.run");
    const facts = Object.fromEntries((brief?.facts ?? []).map((f) => [f.label, f]));
    expect(facts.Backup?.value).toBe("Wed 31 Dec, 02:00 \u00b7 18.4 GB");
    expect(facts.Backup?.detail).toBe("store1:vzdump-101-new");
    const temp = String(plan.params.targetId);
    expect(temp).toMatch(/^99\d\d$/);
    expect(facts["Restores into"]?.value).toBe(`Temporary VM ${temp}`);
    expect(facts.Touches?.value).toMatch(/^Nothing on /);
    const done = await run(h, plan);
    expect(done.status).toBe("applied");
    expect(drill.calls).toContain(`start ${temp}`);
  });

  it("drifts when the temporary VM id is taken before apply", async () => {
    const { h, drill } = setup();
    const plan = await planRun(h);
    const temp = String(plan.params.targetId);
    drill.live.set(temp, { id: temp, label: `drill-${temp}` });
    const approved = await h.gate.approve(operator, "Op", plan.id, plan.version);
    const code = await codeOf(h.gate.applyChange(opCaller, approved.id, { waitSec: 5 }));
    expect(code).not.toBe("no error");
    expect(drill.calls.some((c) => c.startsWith("prepare"))).toBe(false);
  });
});
