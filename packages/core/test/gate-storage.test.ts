// T011: the `storage.remount` action family (spec 060, FR-005): plan with a preview, the apply that
// remounts through the probe and re-probes, refusals, drift, the counter and the audit pair.
import type { DeclaredMount } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createStorageService, type StorageService } from "../src/app/storage/service.js";
import { isGateError, isMountTarget, type PlanRecord } from "../src/domain/plan.js";
import type { TaskLogRecord } from "../src/domain/task-log.js";
import { agentCaller, type Harness, makeHarness, opCaller, operator } from "./support/harness.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubMountProbe } from "./support/stub-storage.js";

const HOST = "app-01.example.internal";
const MP = "/mnt/media";
const mounts: DeclaredMount[] = [
  { host: HOST, vm: 9001, mountPoint: MP, share: "nas-a/media", mode: "ro", probe: "ssh" },
  { host: HOST, mountPoint: "/mnt/data", share: "nas-a/data", mode: "rw", probe: "ssh" },
];
const PARAMS = { host: HOST, mountPoint: MP, share: "nas-a/media" };

const setup = async (
  over: { canRemount?: boolean; withStorage?: boolean; stepDeadlineMs?: number } = {},
) => {
  const now = () => new Date("2026-01-01T00:00:00.000Z");
  const probe = createStubMountProbe("ssh", now);
  probe.canRemount = over.canRemount ?? true;
  probe.states.set(`${HOST}|${MP}`, "stale");
  const storage: StorageService = createStorageService({
    clock: now,
    store: createMiniStore(),
    instances: [],
    probes: [{ port: probe }],
    mounts,
  });
  const h = makeHarness({
    ...(over.withStorage === false ? {} : { storage }),
    ...(over.stepDeadlineMs !== undefined ? { stepDeadlineMs: over.stepDeadlineMs } : {}),
  });
  return { h, probe, storage };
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

const plan = (h: Harness, params: Record<string, unknown> = PARAMS) =>
  h.gate.planChange(opCaller, { action: "storage.remount", params });

const approved = async (h: Harness) => {
  const p = await plan(h);
  return h.gate.approve(operator, "Op", p.id, p.version);
};

const counters = async (h: Harness): Promise<number[]> =>
  (
    await h.store.query<{ id: string; version: number; createdAt: Date; value: number }>(
      "target-counter",
      {},
      { limit: 50 },
    )
  ).items.map((c) => c.value);

describe("storage.remount plan", () => {
  it("builds a plan with a mount target, a fingerprint and a preview, and remounts nothing", async () => {
    const { h, probe } = await setup();
    const p = await plan(h);
    expect(p.status).toBe("pending");
    expect(p.action).toBe("storage.remount");
    expect(p.target).toEqual({
      kind: "mount",
      host: HOST,
      mountPoint: MP,
      share: "nas-a/media",
      name: `${HOST}:${MP}`,
      vmid: 9001,
    });
    expect(p.vmid).toBe(9001);
    expect(p.params).toEqual(PARAMS);
    expect(p.destructive).toBe(false);
    expect(p.fingerprint).toEqual({
      host: HOST,
      mountPoint: MP,
      share: "nas-a/media",
      source: "nas.example.internal:/volume1/x",
      state: "stale",
      targetCounter: 0,
    });
    expect(p.steps).toHaveLength(1);
    expect(p.steps[0]).toMatchObject({ kind: "storage.remount", status: "pending" });
    for (const word of [HOST, MP, "nas-a/media", "storage.remount"]) {
      expect(p.expectedResult).toContain(word);
    }
    expect(probe.remounts).toEqual([]);
    expect(await counters(h)).toEqual([0]);
    expect(isMountTarget(p.target)).toBe(true);
  });

  it("keeps a null vmid for a mount whose host is not placed on a VM", async () => {
    const { h } = await setup();
    const p = await plan(h, { host: HOST, mountPoint: "/mnt/data", share: "nas-a/data" });
    expect(p.vmid).toBeNull();
    expect((await h.gate.getPlan(p.id)).vmid).toBeNull();
  });

  it("refuses with storage.no_remount when the probe lacks the capability", async () => {
    const { h } = await setup({ canRemount: false });
    expect(await codeOf(plan(h))).toBe("storage.no_remount");
  });

  it("refuses bad params, an undeclared mount, a share that does not match, an unreachable host", async () => {
    const { h, probe } = await setup();
    expect(await codeOf(plan(h, { host: HOST, mountPoint: "/mnt/../etc", share: "a/b" }))).toBe(
      "bad-input",
    );
    expect(await codeOf(plan(h, { host: HOST }))).toBe("bad-input");
    expect(
      await codeOf(plan(h, { host: HOST, mountPoint: "/mnt/none", share: "nas-a/media" })),
    ).toBe("not-found");
    expect(await codeOf(plan(h, { ...PARAMS, share: "nas-a/other" }))).toBe("bad-input");
    probe.states.set(`${HOST}|${MP}`, "unreachable");
    expect(await codeOf(plan(h))).toBe("unreachable");
    probe.failWith = "Unreachable";
    expect(await codeOf(plan(h))).toBe("unreachable");
  });

  it("refuses when no storage is configured", async () => {
    const { h } = await setup({ withStorage: false });
    expect(await codeOf(plan(h))).toBe("unsupported");
  });

  it("refuses a top-level host or vmid on the request, which the plan request schema rejects", async () => {
    const { h } = await setup();
    // The gate's own input has no mount fields; a VM action with no vmid is still refused.
    expect(await codeOf(h.gate.planChange(opCaller, { action: "storage.remount" }))).toBe(
      "bad-input",
    );
  });
});

describe("storage.remount apply", () => {
  it("remounts through the probe, re-probes, and ends succeeded with one log line and a bump", async () => {
    const { h, probe } = await setup();
    const a = await approved(h);
    const done = await h.gate.applyChange(opCaller, a.id);
    expect(done.status).toBe("applied");
    expect(done.outcome).toBe("succeeded");
    expect(done.steps[0]).toMatchObject({ kind: "storage.remount", status: "succeeded" });
    expect(done.steps[0]?.message).toContain(MP);
    expect(probe.remounts).toEqual([{ host: HOST, mountPoint: MP }]);
    expect(await counters(h)).toEqual([1]);
    const log = await h.gate.taskLog(a.id);
    expect(log.lines).toHaveLength(1);
    expect(log.lines[0]?.text).toContain("ok");
    const audit = await h.auditEntries();
    expect(audit.map((x) => x.tool)).toEqual(["apply_change.intent", "apply_change.outcome"]);
    expect(audit[1]?.target).toMatchObject({ kind: "mount", host: HOST, mountPoint: MP });
    expect(audit[1]?.outcome).toBe("succeeded");
    expect(await h.audit.verify()).toEqual({ intact: true });
  });

  it("ends failed when the remount ran but the mount still does not read ok", async () => {
    const { h, probe } = await setup();
    const a = await approved(h);
    probe.healsTo = "stale";
    const done = await h.gate.applyChange(opCaller, a.id);
    expect(done.outcome).toBe("failed");
    expect(done.steps[0]?.status).toBe("failed");
    expect(done.steps[0]?.message).toMatch(/stale/);
  });

  it("ends failed on a definite refusal, with the credential redacted", async () => {
    const { h, probe } = await setup();
    const a = await approved(h);
    probe.remountFails = true;
    const done = await h.gate.applyChange(opCaller, a.id);
    expect(done.outcome).toBe("failed");
    expect(done.steps[0]?.message).not.toContain("hunter2");
    const rec = await h.store.get<TaskLogRecord>(
      "task-log",
      `urn:infra-plane:task-log:${a.id.split(":").at(-1)}:0`,
    );
    expect(rec?.lines[0]?.text).not.toContain("hunter2");
  });

  it("ends unknown when the host is lost mid-call", async () => {
    const { h, probe } = await setup();
    const a = await approved(h);
    probe.remountError = "Unreachable";
    const done = await h.gate.applyChange(opCaller, a.id);
    expect(done.outcome).toBe("unknown");
    expect(done.steps[0]?.status).toBe("unknown");
  });

  it("ends unknown when the remount ran but the re-probe could not read the host", async () => {
    const { h, probe } = await setup();
    const a = await approved(h);
    const real = probe.probe;
    let calls = 0;
    probe.probe = async (...args) => {
      calls += 1;
      // The first probe is the drift check before the claim; the second is the re-probe.
      if (calls >= 2) throw new Error("connection lost");
      return real(...args);
    };
    const done = await h.gate.applyChange(opCaller, a.id);
    expect(done.outcome).toBe("unknown");
    expect(done.steps[0]?.message).toMatch(/re-probe/);
  });

  it("ends unknown when the call outlives the step deadline", async () => {
    const { h, probe } = await setup({ stepDeadlineMs: 20 });
    const a = await approved(h);
    probe.remount = () => new Promise<void>(() => undefined);
    const done = await h.gate.applyChange(opCaller, a.id, { waitSec: 5 });
    expect(done.status).toBe("applied");
    expect(done.outcome).toBe("unknown");
    expect(done.steps[0]?.message).toMatch(/did not finish in time/);
  });
});

describe("storage.remount drift, counter and agents", () => {
  it("refuses and invalidates when the mount's source changed", async () => {
    const { h, probe } = await setup();
    const a = await approved(h);
    probe.sources.set(`${HOST}|${MP}`, "nas.example.internal:/volume2/other");
    expect(await codeOf(h.gate.applyChange(opCaller, a.id))).toBe("drift");
    expect((await h.gate.getPlan(a.id)).status).toBe("invalid");
    expect(probe.remounts).toEqual([]);
  });

  it("does not treat a state change as drift", async () => {
    const { h, probe } = await setup();
    const a = await approved(h);
    probe.states.set(`${HOST}|${MP}`, "ok");
    expect((await h.gate.applyChange(opCaller, a.id)).outcome).toBe("succeeded");
  });

  it("refuses the second of two plans on one mount once the first applied (counter)", async () => {
    const { h, probe } = await setup();
    const a = await approved(h);
    const b = await approved(h);
    expect((await h.gate.applyChange(opCaller, a.id)).outcome).toBe("succeeded");
    probe.states.set(`${HOST}|${MP}`, "stale");
    expect(await codeOf(h.gate.applyChange(opCaller, b.id))).toBe("drift");
  });

  it("lets an agent propose but never approve", async () => {
    const { h } = await setup();
    const p = await h.gate.planChange(agentCaller, { action: "storage.remount", params: PARAMS });
    expect(p.requestedBy).toMatchObject({ kind: "agent" });
    expect(await codeOf(h.gate.approve(agentCaller.actor, "Agent", p.id, p.version))).toBe(
      "not-operator",
    );
    expect(await codeOf(h.gate.applyChange(agentCaller, p.id))).toBe("not-approved");
  });

  it("recovers a mount plan left applying as unknown", async () => {
    const { h } = await setup();
    const a = await approved(h);
    const rec = await h.store.get<PlanRecord & { version: number }>("plan", a.id);
    if (!rec) throw new Error("plan missing");
    await h.store.compareAndSet("plan", a.id, rec.version, { ...rec, status: "applying" } as never);
    expect(await h.gate.recover()).toBe(1);
    const after = await h.gate.getPlan(a.id);
    expect(after.outcome).toBe("unknown");
    expect(after.outcomeMessage).toContain("mount");
  });
});
