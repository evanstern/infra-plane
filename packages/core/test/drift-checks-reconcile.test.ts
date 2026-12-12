// Spec 073 T006: the drift.check job kind and opt-in reconcile. A drifted, opted-in stack gets one
// stack.deploy plan through the gate (system actor, requester "drift.check", declared revision); a
// second run while it is open adds none; a stack not opted in gets none; only an operator switches
// reconcile; a stored setting wins over config; the job is a record job and never approves.
import type { DriftReport, StackDrift } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createDeployRunners } from "../src/app/deploy-runners.js";
import {
  createDriftCheckJob,
  createDriftCheckService,
  createReconciler,
  createReconcileSettingStore,
  DRIFT_CHECK_JOB_ID,
  RECONCILE_REQUESTER,
} from "../src/app/drift-checks/index.js";
import { createJobRegistry, type JobContext } from "../src/app/scheduler/jobs.js";
import { isGateError, isStackTarget } from "../src/domain/plan.js";
import { agent, makeHarness, operator } from "./support/harness.js";
import { createMemoryJournal, createStubDeployRunner } from "./support/stub-deploy.js";
import { createStubDesired, declared } from "./support/stub-desired.js";
import { createStubRuntime, workload } from "./support/stub-runtime.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const H = "docker-example-01";
const KEY = `${H}/shop`;

const stackOf = (name: string, running: "in-sync" | "drifted"): StackDrift => ({
  host: H,
  stack: name,
  declared: "in-sync",
  onHost: null,
  running,
  findings: [],
  units: [],
});

const setup = (over: { config?: string[]; stacks?: StackDrift[]; deployed?: string } = {}) => {
  const runner = createStubDeployRunner("runner-1");
  const desired = createStubDesired("repo", [declared("repo", H, "shop", [["web", "x"]])]);
  desired.revisions[KEY] = [
    { revision: "rev1", files: [{ path: "shop/compose.yaml", content: "a: 1\n" }] },
    { revision: "rev2", files: [{ path: "shop/compose.yaml", content: "a: 2\n" }] },
  ];
  const journal = createMemoryJournal();
  const runners = createDeployRunners([{ runner, stacks: [`${H}/*`] }]);
  const rt = createStubRuntime(H, [
    workload(H, "c1", { stack: "shop", image: { ref: "example.internal/web:1", digest: null } }),
  ]);
  const h = makeHarness({
    runtimes: new Map([[H, { port: rt, vmid: null }]]),
    stack: { runners, desired: [desired], journal },
  });
  const settings = createReconcileSettingStore(h.store);
  const reconciler = createReconciler({
    gate: h.gate,
    settings,
    config: over.config ?? [],
    clock: () => NOW,
  });
  const report: DriftReport = {
    stacks: over.stacks ?? [stackOf("shop", "drifted")],
    sources: [
      {
        id: "repo",
        adapter: "fake",
        role: "declared",
        ok: true,
        error: null,
        readAt: NOW.toISOString(),
      },
    ],
    readAt: NOW.toISOString(),
  };
  const svc = createDriftCheckService({
    store: h.store,
    clock: () => NOW,
    drift: { report: async () => report },
    runners,
    journal,
    reconcile: reconciler.hook,
  });
  return { h, runner, journal, reconciler, settings, svc };
};

const pending = async (h: ReturnType<typeof setup>["h"]) =>
  (await h.gate.listPlans({ status: "pending" }, { limit: 50 })).items;

describe("reconcile", () => {
  it("proposes one stack.deploy plan to the declared revision for an opted-in, drifted stack", async () => {
    const { h, svc } = setup({ config: [KEY] });
    const check = await svc.run();
    const plans = await pending(h);
    expect(plans).toHaveLength(1);
    const p = plans[0];
    expect(p?.action).toBe("stack.deploy");
    expect(p?.requestedBy).toEqual({ kind: "system" });
    expect(p?.params).toMatchObject({ revision: "rev2", requester: RECONCILE_REQUESTER });
    expect(p?.target && isStackTarget(p.target) && p.target.revision).toBe("rev2");
    expect(p?.steps[0]?.status).toBe("pending");
    expect(check.reconcile).toEqual([
      { stack: KEY, planId: p?.id, reason: "proposed a deploy plan" },
    ]);
  });

  it("adds no second plan while the first is open, and none for a stack not opted in", async () => {
    const { h, svc } = setup({ config: [KEY] });
    await svc.run();
    const second = await svc.run();
    expect(await pending(h)).toHaveLength(1);
    expect(second.reconcile[0]?.reason).toBe("a deploy plan is already open");
    expect(second.reconcile[0]?.planId).toBe((await pending(h))[0]?.id);

    const off = setup();
    const c = await off.svc.run();
    expect(await pending(off.h)).toHaveLength(0);
    expect(c.reconcile).toEqual([]);
  });

  it("does nothing for an opted-in stack that did not drift", async () => {
    const { h, svc } = setup({ config: [KEY], stacks: [stackOf("shop", "in-sync")] });
    const c = await svc.run();
    expect(await pending(h)).toHaveLength(0);
    expect(c.reconcile).toEqual([{ stack: KEY, planId: null, reason: "nothing to reconcile" }]);
  });

  it("redeploys the revision already deployed, to restore what drifted on the host", async () => {
    const { h, svc, journal } = setup({ config: [KEY] });
    const rec = await journal.begin({
      host: H,
      stack: "shop",
      revision: "rev2",
      previousRevision: null,
      runnerId: "runner-1",
      kind: "deploy",
      planId: "p0",
      actor: "operator",
      startedAt: NOW.toISOString(),
    });
    await journal.finish(rec.id, {
      outcome: "succeeded",
      finishedAt: NOW.toISOString(),
      eventCount: 0,
      lastEvents: [],
      message: "ok",
    });
    await svc.run();
    const [p] = await pending(h);
    expect(p?.params).toMatchObject({ revision: "rev2", redeploy: true });
  });

  it("refuses a plain deploy of the revision already deployed, as before", async () => {
    const { h, journal } = setup();
    const rec = await journal.begin({
      host: H,
      stack: "shop",
      revision: "rev2",
      previousRevision: null,
      runnerId: "runner-1",
      kind: "deploy",
      planId: "p0",
      actor: "operator",
      startedAt: NOW.toISOString(),
    });
    await journal.finish(rec.id, {
      outcome: "succeeded",
      finishedAt: NOW.toISOString(),
      eventCount: 0,
      lastEvents: [],
      message: "ok",
    });
    const err = await h.gate
      .planChange(
        { actor: operator, surface: "ui" },
        { action: "stack.deploy", host: H, stack: "shop", params: { redeploy: true } },
      )
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(err).toBeNull();
    const err2 = await h.gate
      .planChange(
        { actor: operator, surface: "ui" },
        { action: "stack.deploy", host: H, stack: "shop" },
      )
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(isGateError(err2) && err2.code).toBe("deploy.up_to_date");
  });

  it("names a refusal by its code and goes on", async () => {
    const { svc, h } = setup({ config: [`${H}/other`], stacks: [stackOf("other", "drifted")] });
    const c = await svc.run();
    expect(c.reconcile[0]?.planId).toBeNull();
    expect(c.reconcile[0]?.reason).toMatch(/^refused: /);
    expect(await pending(h)).toHaveLength(0);
  });

  it("never approves or applies what it proposes", async () => {
    const { h, svc, runner } = setup({ config: [KEY] });
    await svc.run();
    expect((await pending(h))[0]?.status).toBe("pending");
    expect(runner.deploys).toEqual([]);
  });
});

describe("reconcile setting", () => {
  it("is switched by an operator, wins over config and says where it comes from", async () => {
    const { reconciler } = setup({ config: [KEY] });
    expect(await reconciler.view(KEY)).toMatchObject({
      effective: true,
      source: "config",
      setting: null,
    });
    const off = await reconciler.set(operator, KEY, false);
    expect(off).toMatchObject({ effective: false, source: "setting" });
    expect(off.setting).toMatchObject({ enabled: false, setBy: "operator:https://idp.test|op-1" });
    const on = await reconciler.set(operator, `${H}/web`, true);
    expect(on).toMatchObject({ effective: true, source: "setting" });
    expect(await reconciler.view(`${H}/api`)).toMatchObject({ effective: false, source: "off" });
  });

  it("refuses an agent, the system and a bad key", async () => {
    const { reconciler } = setup();
    for (const actor of [agent, { kind: "system" } as const, { kind: "anonymous" } as const]) {
      const e = await reconciler.set(actor, KEY, true).then(
        () => null,
        (x: unknown) => x,
      );
      expect(isGateError(e) && e.code).toBe("not-operator");
    }
    const bad = await reconciler.set(operator, "no-slash", true).then(
      () => null,
      (x: unknown) => x,
    );
    expect(isGateError(bad) && bad.code).toBe("bad-input");
  });

  it("lets a stored off setting stop a configured opt-in", async () => {
    const { h, svc, reconciler } = setup({ config: [KEY] });
    await reconciler.set(operator, KEY, false);
    await svc.run();
    expect(await pending(h)).toHaveLength(0);
  });

  it("refuses a malformed configured key at construction", () => {
    const { h, settings } = setup();
    expect(() =>
      createReconciler({ gate: h.gate, settings, config: ["bad"], clock: () => NOW }),
    ).toThrow(/host\/stack/);
  });
});

describe("drift.check job", () => {
  const ctx = (runId?: string): JobContext => ({
    ...(runId ? { runId } : {}),
    now: NOW,
    deadline: new Date(NOW.getTime() + 600_000),
    signal: new AbortController().signal,
    clock: () => NOW,
    sources: [],
  });

  it("is a record job, registers, and stores the schedule run id", async () => {
    const { svc } = setup({ config: [KEY] });
    const job = createDriftCheckJob(svc);
    expect(job.id).toBe(DRIFT_CHECK_JOB_ID);
    expect(job.effect).toBe("record");
    expect(job.input.safeParse({}).success).toBe(true);
    expect(job.input.safeParse({ x: 1 }).success).toBe(false);
    const reg = createJobRegistry({ kinds: [job], sources: [] });
    expect(reg.get("drift.check")?.timeoutMs).toBeGreaterThan(0);

    const res = await job.run(ctx("run-7"), {});
    expect(res.outcome).toBe("succeeded");
    expect(res.summary).toMatch(/checked 1 stacks: 1 drifted/);
    expect(res.summary).toMatch(/1 plans proposed/);
    expect(res.rows).toEqual(
      expect.arrayContaining([
        { subject: KEY, kind: "stack", result: "drifted", detail: "stack" },
        {
          subject: KEY,
          kind: "reconcile",
          result: "proposed a deploy plan",
          detail: expect.any(String),
        },
      ]),
    );
    expect((await svc.latest())?.scheduleRunId).toBe("run-7");
  });

  it("fails the run when every source failed", async () => {
    const svc = createDriftCheckService({
      store: setup().h.store,
      clock: () => NOW,
      drift: {
        report: async () => {
          throw new Error("down");
        },
      },
    });
    const res = await createDriftCheckJob(svc).run(ctx(), {});
    expect(res.outcome).toBe("failed");
    expect(res.summary).toBe("down");
  });
});
