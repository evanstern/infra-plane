// Spec 049 T003: the drill.propose job, the drill service (list, leftovers), the drill.leftover
// and backup.unproven inbox items, and the list_drills operation.
import { describe, expect, it } from "vitest";
import { createDrillProposeJob } from "../src/app/drills/job.js";
import { createDrillService } from "../src/app/drills/service.js";
import { INBOX_KINDS } from "../src/app/inbox/kinds.js";
import { listDrills } from "../src/app/operations/drills.js";
import { operationRegistry } from "../src/app/operations/index.js";
import {
  DEFAULT_AGENT_TOOL_SET,
  portFeatures,
  resolveToolSet,
} from "../src/app/operations/tool-sets.js";
import type { PlanRecord } from "../src/domain/plan.js";
import type { HypervisorBackup } from "../src/ports/hypervisor.js";
import { type Harness, makeHarness, opCaller, operator } from "./support/harness.js";
import {
  ago,
  backup,
  backupState,
  ctxOf,
  HOUR,
  proof,
  subjectState,
  vmSubject,
} from "./support/inbox-fixtures.js";
import { createStubDrill, stubDrillBackups } from "./support/stub-drill.js";

const hvBackup = (id: string): HypervisorBackup => ({
  id,
  vmid: 101,
  node: "node-a",
  storage: "store1",
  at: new Date("2025-12-31T00:00:00Z"),
  outcome: "ok",
  sizeBytes: 1,
  verification: null,
});

const setup = () => {
  const drill = createStubDrill();
  let h!: Harness;
  h = makeHarness({
    drill: {
      port: drill,
      checksFor: () => ({ checks: [{ kind: "boot" }, { kind: "agent" }], bootTimeoutSec: 60 }),
      backups: {
        state: () => stubDrillBackups(h.store, h.now).state(),
        recordDrillProof: (a, b, c) => stubDrillBackups(h.store, h.now).recordDrillProof(a, b, c),
      },
    },
  });
  h.hv.backupList = [hvBackup("store1:vzdump-101-a")];
  const service = createDrillService({
    store: h.store,
    port: drill,
    declarations: [
      { subject: "vm:101", bootTimeoutSec: 60, files: [{ path: "/etc/app.conf" }] },
      { subject: "vm:102", bootTimeoutSec: 60, files: [] },
    ],
    clock: h.now,
  });
  return { h, drill, service };
};

const web = vmSubject(101);
const db = vmSubject(102);
const stateWith = (flagged: boolean, subject = web) =>
  subjectState(
    subject,
    [backup("b1", subject, ago(HOUR))],
    flagged ? [] : [proof("p1", subject, ago(HOUR))],
  );

const jobOf = (
  h: Harness,
  flagged: Record<string, boolean>,
  service: ReturnType<typeof setup>["service"],
) =>
  createDrillProposeJob({
    gate: h.gate,
    drills: service,
    backups: {
      state: () =>
        backupState([
          stateWith(flagged["vm:101"] ?? false),
          stateWith(flagged["vm:102"] ?? false, db),
        ]),
    },
  });
const ctx = {
  now: new Date(),
  deadline: new Date(),
  signal: new AbortController().signal,
  clock: () => new Date(),
  sources: [],
};

describe("drill.propose", () => {
  it("is a record job", () => {
    const { h, service } = setup();
    expect(jobOf(h, {}, service).effect).toBe("record");
    expect(jobOf(h, {}, service).id).toBe("drill.propose");
  });

  it("proposes one plan per unproven declared subject, as the system, and never applies", async () => {
    const { h, drill, service } = setup();
    const web101 = h.hv.vms.get(101);
    if (web101) h.hv.vms.set(102, { ...web101, ref: { node: "node-a", vmid: 102 } });
    h.hv.backupList.push({ ...hvBackup("store1:vzdump-102-a"), vmid: 102 });
    const res = await jobOf(h, { "vm:101": true, "vm:102": true }, service).run(ctx, {});
    expect(res.outcome).toBe("succeeded");
    const plans = (await h.gate.listPlans({}, { limit: 10 })).items;
    expect(plans).toHaveLength(2);
    for (const p of plans) {
      expect(p.status).toBe("pending");
      expect(p.requestedBy).toEqual({ kind: "system" });
    }
    expect(res.summary).toContain("proposed 2: vm:101, vm:102");
    expect(drill.calls).toEqual([]);
  });

  it("skips a current subject, an open drill plan, and a refused plan, and names each", async () => {
    const { h, service } = setup();
    const job = jobOf(h, { "vm:101": true, "vm:102": false }, service);
    const first = await job.run(ctx, {});
    expect(first.summary).toContain("proposed 1: vm:101");
    expect(first.summary).toContain("vm:102 (proof is current)");
    // The plan is pending: the next run proposes nothing new for vm:101.
    const second = await job.run(ctx, {});
    expect(second.summary).toContain("proposed 0: none");
    expect(second.summary).toContain("vm:101 (a drill plan is already open)");
    expect((await h.gate.listPlans({}, { limit: 10 })).items).toHaveLength(1);
    // A subject the gate refuses (no VM 102 backups) is skipped by code word.
    const third = await jobOf(h, { "vm:101": false, "vm:102": true }, service).run(ctx, {});
    expect(third.summary).toMatch(/vm:102 \(refused: /);
  });

  it("the system actor cannot approve what it proposed", async () => {
    const { h, service } = setup();
    await jobOf(h, { "vm:101": true }, service).run(ctx, {});
    const [p] = (await h.gate.listPlans({}, { limit: 10 })).items;
    await expect(
      h.gate.approve({ kind: "system" }, "system", p?.id as string, p?.version as number),
    ).rejects.toMatchObject({ code: "not-operator" });
  });
});

describe("the drill service", () => {
  it("freezes boot, agent and the declared files; a subject without an entry gets boot and agent", () => {
    const { service } = setup();
    expect(service.checksFor("vm:101").checks).toEqual([
      { kind: "boot" },
      { kind: "agent" },
      { kind: "file", path: "/etc/app.conf" },
    ]);
    expect(service.checksFor("vm:999")).toEqual({
      checks: [{ kind: "boot" }, { kind: "agent" }],
      bootTimeoutSec: 300,
    });
  });

  it("lists drills with their proofs, per subject and for all", async () => {
    const { h, service } = setup();
    const p = await h.gate.planChange(opCaller, { action: "drill.run", vmid: 101 });
    const approved = await h.gate.approve(operator, "Op", p.id, p.version);
    await h.gate.applyChange(opCaller, approved.id, { waitSec: 5 });
    await h.gate.idle();
    const mine = await service.list("vm:101");
    expect(mine.drills).toHaveLength(1);
    expect(mine.drills[0]).toMatchObject({
      planId: p.id,
      subject: "vm:101",
      status: "applied",
      outcome: "succeeded",
      proof: { outcome: "passed" },
      failedChecks: [],
      teardownFailed: false,
    });
    expect((await service.list()).drills).toHaveLength(1);
    expect((await service.list("vm:102")).drills).toHaveLength(0);
    expect((await service.list("service:x")).drills).toEqual([]);
  });

  it("reports a failed teardown as a leftover, and drops it once cleaned up", async () => {
    const { h, drill, service } = setup();
    drill.failTeardown = true;
    const p = await h.gate.planChange(opCaller, { action: "drill.run", vmid: 101 });
    const approved = await h.gate.approve(operator, "Op", p.id, p.version);
    await h.gate.applyChange(opCaller, approved.id, { waitSec: 5 });
    await h.gate.idle();
    const left = await service.leftovers();
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ targetId: "9900", label: "drill-9900", planId: p.id });
    drill.failTeardown = false;
    await drill.teardown({ id: "9900", label: "drill-9900" });
    expect(await service.leftovers()).toEqual([]);
  });

  it("reports a pool target no plan owns, and not one an applying plan owns", async () => {
    const { h, drill, service } = setup();
    await drill.prepare(
      { kind: "hypervisor-vm", id: "x", vmid: 1, node: "n", storage: "s" },
      { planId: "z" },
    );
    const [l] = await service.leftovers();
    expect(l).toMatchObject({ targetId: "9900", planId: null });
    // A plan applying with that target claims it.
    const p = await h.gate.planChange(opCaller, { action: "drill.run", vmid: 101 });
    const stored = (await h.store.get<PlanRecord & { version: number }>(
      "plan",
      p.id,
    )) as PlanRecord & { version: number };
    await h.store.compareAndSet("plan", p.id, stored.version, {
      ...stored,
      version: stored.version + 1,
      status: "applying",
      steps: stored.steps.map((s, i) =>
        i === 0
          ? {
              ...s,
              status: "succeeded",
              message: JSON.stringify({ targetId: "9900", label: "drill-9900" }),
            }
          : s,
      ),
    } as never);
    expect(await service.leftovers()).toEqual([]);
  });
});

describe("inbox kinds", () => {
  const kindOf = (id: string) => {
    const k = INBOX_KINDS.find((x) => x.id === id);
    if (!k) throw new Error(id);
    return k;
  };

  it("drill.leftover is in Cannot wait with the clean-up action", async () => {
    const items = await kindOf("drill.leftover").collect(
      ctxOf({
        drillLeftovers: [
          { targetId: "9900", label: "drill-9900", planId: "plan-1", at: ago(HOUR) },
        ],
      }),
    );
    expect(kindOf("drill.leftover").group).toBe("cannot-wait");
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: "drill.leftover:9900",
      title: "A drill VM was left behind: drill-9900",
      group: "cannot-wait",
      action: { label: "Plan a drill clean-up" },
    });
    expect(items[0]?.action.href).toContain("targetId=9900");
    expect(await kindOf("drill.leftover").collect(ctxOf())).toEqual([]);
  });

  it("backup.unproven gains Plan a drill for a VM when drills are configured, not otherwise", async () => {
    const state = stateWith(true);
    const withDrills = await kindOf("backup.unproven").collect(
      ctxOf({ backups: backupState([state]), drillsConfigured: true }),
    );
    expect(withDrills[0]?.secondary).toEqual({
      label: "Plan a drill",
      href: "/estate/vms/101/backups?plan=drill.run#drills",
    });
    expect(withDrills[0]?.action.label).toBe("Record a restore proof");
    const without = await kindOf("backup.unproven").collect(
      ctxOf({ backups: backupState([state]) }),
    );
    expect(without[0]?.secondary).toBeNull();
  });
});

describe("list_drills", () => {
  it("is offered to agents only when drills are configured", () => {
    const base = { hypervisor: makeHarness().hv } as never;
    const without = resolveToolSet(operationRegistry, DEFAULT_AGENT_TOOL_SET, portFeatures(base));
    expect(without.map((o) => o.id)).not.toContain("list_drills");
    const { service } = setup();
    const withDrills = resolveToolSet(
      operationRegistry,
      DEFAULT_AGENT_TOOL_SET,
      portFeatures({ ...(base as object), drills: service } as never),
    );
    expect(withDrills.map((o) => o.id)).toContain("list_drills");
  });

  it("is a read operation, and names drill plans, proofs and leftovers", async () => {
    const { h, service } = setup();
    expect(listDrills.effect).toBe("read");
    const out = (await listDrills.run(
      { services: { drills: service } as never, actor: operator } as never,
      {},
    )) as { configured: boolean; declared: unknown[]; drills: unknown[]; leftovers: unknown[] };
    expect(out.configured).toBe(true);
    expect(out.declared).toHaveLength(2);
    expect(h).toBeDefined();
  });
});
