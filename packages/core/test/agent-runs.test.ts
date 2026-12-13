import { RUN_EVENTS_MAX } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  type Actor,
  type AgentRuntimeFactory,
  createAgentRunService,
  createAgentRuntimeService,
  createRunFollower,
  GateError,
  type PlanRecord,
  PortError,
  RUN_MAX_POLL_FAILURES,
} from "../src/index.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubAgentRuntime } from "./support/stub-agent-runtime.js";

const operator: Actor = {
  kind: "operator",
  subject: "op-1",
  issuer: "https://issuer.example.internal",
};

const setup = async () => {
  let now = new Date("2026-12-11T10:00:00Z");
  const clock = () => now;
  const store = createMiniStore();
  const stub = createStubAgentRuntime(clock);
  const factory: AgentRuntimeFactory = () => stub;
  const runtimes = createAgentRuntimeService({
    store,
    agentKeys: {
      create: async (name, createdBy) => ({
        key: {
          id: "key-1",
          name,
          prefix: "pfx",
          createdBy,
          createdAt: now,
          revokedAt: null,
          lastUsedAt: null,
          toolSet: null,
          tier: "read-only",
        },
        secret: "s",
      }),
      revoke: async () => null,
    },
    factories: { fake: factory },
    env: () => undefined,
    clock,
  });
  const plans = new Map<string, { status: string; expiresAt: string }>();
  const svc = createAgentRunService({
    store,
    runtimes,
    plans: {
      getPlan: async (id) => {
        const p = plans.get(id);
        if (!p) throw new GateError("not-found", "no such plan");
        return p as unknown as PlanRecord;
      },
    },
    clock,
  });
  const { runtime } = await runtimes.add("op-1", { name: "demo", kind: "fake" });
  return {
    svc,
    store,
    stub,
    runtimes,
    runtime,
    plans,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
    start: (over: Record<string, unknown> = {}) =>
      svc.start(operator, { task: "Check vm-example-01", contextIds: ["vm:101"], ...over }),
  };
};

const refused = async (p: Promise<unknown>, code: string) => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(GateError);
  expect((err as GateError).code).toBe(code);
};

const planProposed = (planId: string) => ({ type: "plan.proposed" as const, planId });
const completedTool = (name: string) => ({
  type: "tool.completed" as const,
  name,
  arguments: {},
  summary: "ok",
});

describe("starting a run", () => {
  it("submits to the only runtime and records the run as submitted", async () => {
    const t = await setup();
    const run = await t.start();
    expect(run).toMatchObject({
      state: "submitted",
      runtimeName: "demo",
      externalRef: "stub-run-1",
      contextIds: ["vm:101"],
      startedBy: operator,
    });
    expect(t.stub.submits).toHaveLength(1);
  });

  it("is idempotent on the key: a retry returns the same run and submits once", async () => {
    const t = await setup();
    const [a, b] = await Promise.all([
      t.start({ idempotencyKey: "k1" }),
      t.start({ idempotencyKey: "k1" }),
    ]);
    const c = await t.start({ idempotencyKey: "k1" });
    expect(b.id).toBe(a.id);
    expect(c.id).toBe(a.id);
    expect(t.stub.submits).toHaveLength(1);
    expect((await t.start({ idempotencyKey: "k2" })).id).not.toBe(a.id);
  });

  it("refuses with no runtime, a revoked one, or an ambiguous choice", async () => {
    const t = await setup();
    await t.runtimes.revoke(t.runtime.id);
    await refused(t.start(), "precheck-failed");
    await refused(t.start({ runtimeId: t.runtime.id }), "precheck-failed");
    await t.runtimes.add("op", { name: "one", kind: "fake" });
    await t.runtimes.add("op", { name: "two", kind: "fake" });
    await refused(t.start(), "bad-input");
    await refused(t.start({ runtimeId: "missing" }), "not-found");
  });

  it("shows an unreachable runtime as a refusal and records nothing", async () => {
    const t = await setup();
    t.stub.failWith = new PortError("Unreachable", "down");
    await refused(t.start(), "unreachable");
    expect((await t.svc.list()).items).toEqual([]);
  });
});

describe("following a run", () => {
  it("records events and tool calls and follows the runtime's state", async () => {
    const t = await setup();
    const run = await t.start();
    t.stub.state = "working";
    t.stub.push(
      { type: "status", state: "working" },
      { type: "tool.started", name: "get_vm", arguments: {} },
      completedTool("get_vm"),
    );
    expect(await t.svc.poll()).toBe(1);
    let r = await t.svc.get(run.id);
    expect(r).toMatchObject({ state: "working", toolCalls: 1, cursor: 3 });
    expect(r.events.map((e) => e.type)).toEqual(["status", "tool.started", "tool.completed"]);
    // Nothing new: nothing added.
    await t.svc.poll();
    expect((await t.svc.get(run.id)).events).toHaveLength(3);
    t.stub.state = "completed";
    t.stub.result = "All fine.";
    t.stub.push({ type: "message", text: "done" });
    await t.svc.poll();
    r = await t.svc.get(run.id);
    expect(r).toMatchObject({ state: "completed", result: "All fine." });
    expect(r.finishedAt).not.toBeNull();
    // A finished run is no longer polled.
    expect(await t.svc.poll()).toBe(0);
  });

  it("keeps the newest events and counts what it dropped", async () => {
    const t = await setup();
    const run = await t.start();
    t.stub.state = "working";
    for (let i = 0; i < RUN_EVENTS_MAX + 15; i++) t.stub.push({ type: "message", text: `m${i}` });
    await t.svc.poll();
    const r = await t.svc.get(run.id);
    expect(r.events).toHaveLength(RUN_EVENTS_MAX);
    expect(r.eventsDropped).toBe(15);
    expect(r.events[0]).toMatchObject({ text: "m15" });
  });

  it("fails the run when the runtime no longer knows it", async () => {
    const t = await setup();
    const run = await t.start();
    t.stub.failWith = new PortError("NotFound", "gone");
    await t.svc.poll();
    const r = await t.svc.get(run.id);
    expect(r.state).toBe("failed");
    expect(r.events.map((e) => e.type)).toEqual(["error", "status"]);
  });

  it("tolerates an unreachable runtime, then fails the run after repeated failures", async () => {
    const t = await setup();
    const run = await t.start();
    t.stub.failWith = new PortError("Unreachable", "down");
    for (let i = 0; i < RUN_MAX_POLL_FAILURES - 1; i++) await t.svc.poll();
    let r = await t.svc.get(run.id);
    expect(r.state).toBe("submitted");
    expect(r.events.filter((e) => e.type === "error")).toHaveLength(1);
    await t.svc.poll();
    r = await t.svc.get(run.id);
    expect(r.state).toBe("failed");
    // A good read in between resets the count.
  });

  it("lists newest first and pages", async () => {
    const t = await setup();
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      t.advance(1000);
      ids.push((await t.start({ idempotencyKey: `k${i}` })).id);
    }
    const first = await t.svc.list({ limit: 2 });
    expect(first.items.map((r) => r.id)).toEqual([ids[2], ids[1]]);
    const next = await t.svc.list({
      limit: 2,
      ...(first.nextCursor ? { cursor: first.nextCursor } : {}),
    });
    expect(next.items.map((r) => r.id)).toEqual([ids[0]]);
    expect(next.nextCursor).toBeNull();
    await refused(t.svc.list({ cursor: "x" }), "bad-input");
  });

  it("filters by the time a run finished", async () => {
    const t = await setup();
    const a = await t.start({ idempotencyKey: "a" });
    const b = await t.start({ idempotencyKey: "b" });
    const c = await t.start({ idempotencyKey: "c" });
    for (const [run, finishedAt] of [
      [a, "2026-12-01T00:00:00.000Z"],
      [b, "2026-12-05T00:00:00.000Z"],
      [c, null],
    ] as const) {
      const cur = await t.store.get("agent-run", run.id);
      t.store.seed("agent-run", { ...cur, finishedAt, state: "failed" } as never);
    }
    const hit = await t.svc.list({
      state: "failed",
      finishedFrom: new Date("2026-12-04T00:00:00Z"),
      finishedTo: new Date("2026-12-06T00:00:00Z"),
    });
    expect(hit.items.map((r) => r.id)).toEqual([b.id]);
  });
});

describe("plan pause", () => {
  const proposeAndPoll = async (
    t: Awaited<ReturnType<typeof setup>>,
    runtimeState: "input-required" | "completed",
  ) => {
    const run = await t.start();
    t.plans.set("plan-1", { status: "pending", expiresAt: "2026-12-11T10:15:00Z" });
    t.stub.state = runtimeState;
    t.stub.push(completedTool("plan_change"), planProposed("plan-1"));
    await t.svc.poll();
    return run;
  };

  it("holds the run in input-required while the plan is pending, even if the runtime finished its turn", async () => {
    const t = await setup();
    const run = await proposeAndPoll(t, "completed");
    const r = await t.svc.get(run.id);
    expect(r).toMatchObject({
      state: "input-required",
      waitingOnPlanId: "plan-1",
      planIds: ["plan-1"],
      finishedAt: null,
    });
    expect((await t.svc.waiting()).map((x) => x.id)).toEqual([run.id]);
    // Still pending: no resume, run stays held and is still polled.
    expect(await t.svc.poll()).toBe(1);
    expect(t.stub.resumes).toEqual([]);
    expect((await t.svc.get(run.id)).state).toBe("input-required");
  });

  it.each([
    ["approved", "was approved"],
    ["applied", "was approved"],
    ["rejected", "was rejected"],
    ["invalid", "no longer valid"],
  ])("resumes the run when the plan is %s", async (status, text) => {
    const t = await setup();
    const run = await proposeAndPoll(t, "input-required");
    t.plans.set("plan-1", { status, expiresAt: "2026-12-11T10:15:00Z" });
    await t.svc.poll();
    expect(t.stub.resumes).toHaveLength(1);
    expect(t.stub.resumes[0]).toContain("plan-1");
    expect(t.stub.resumes[0]).toContain(text);
    const r = await t.svc.get(run.id);
    expect(r).toMatchObject({ state: "working", waitingOnPlanId: null });
    expect(await t.svc.waiting()).toEqual([]);
  });

  it("resumes with the outcome when the plan expires, without anyone deciding", async () => {
    const t = await setup();
    const run = await proposeAndPoll(t, "input-required");
    t.advance(16 * 60_000);
    await t.svc.poll();
    expect(t.stub.resumes[0]).toContain("expired");
    expect((await t.svc.get(run.id)).waitingOnPlanId).toBeNull();
  });

  it("resumes once: a later poll does not resume again", async () => {
    const t = await setup();
    await proposeAndPoll(t, "input-required");
    t.plans.set("plan-1", { status: "approved", expiresAt: "2026-12-11T10:15:00Z" });
    await t.svc.poll();
    await t.svc.poll();
    expect(t.stub.resumes).toHaveLength(1);
  });

  it("completes after the resume when the runtime finishes", async () => {
    const t = await setup();
    const run = await proposeAndPoll(t, "completed");
    t.plans.set("plan-1", { status: "approved", expiresAt: "2026-12-11T10:15:00Z" });
    await t.svc.poll();
    t.stub.state = "completed";
    t.stub.result = "Handled.";
    await t.svc.poll();
    expect(await t.svc.get(run.id)).toMatchObject({ state: "completed", result: "Handled." });
  });

  it("keeps the hold while the runtime is still working, and resumes once it can", async () => {
    const t = await setup();
    const run = await proposeAndPoll(t, "completed");
    t.stub.state = "working"; // the stub answers Conflict to a resume mid-turn
    t.plans.set("plan-1", { status: "approved", expiresAt: "2026-12-11T10:15:00Z" });
    await t.svc.poll();
    await t.svc.poll();
    expect(t.stub.resumes).toEqual([]);
    expect(await t.svc.get(run.id)).toMatchObject({
      state: "input-required",
      waitingOnPlanId: "plan-1",
    });
    t.stub.state = "completed";
    await t.svc.poll();
    expect(t.stub.resumes).toHaveLength(1);
    expect(t.stub.resumes[0]).toContain("plan-1");
    expect(await t.svc.get(run.id)).toMatchObject({ state: "working", waitingOnPlanId: null });
  });

  it("lets a runtime failure end a held run", async () => {
    const t = await setup();
    const run = await proposeAndPoll(t, "input-required");
    t.stub.state = "failed";
    t.stub.push({ type: "error", message: "crashed" });
    await t.svc.poll();
    expect(await t.svc.get(run.id)).toMatchObject({ state: "failed", waitingOnPlanId: null });
  });
});

describe("cancel", () => {
  it("cancels a live run at the runtime and stops following it", async () => {
    const t = await setup();
    const run = await t.start();
    const r = await t.svc.cancel(operator, run.id);
    expect(r).toMatchObject({ state: "canceled" });
    expect(r.finishedAt).not.toBeNull();
    expect(t.stub.cancels).toEqual(["stub-run-1"]);
    expect(await t.svc.poll()).toBe(0);
  });

  it("refuses to cancel a finished run, and an unknown one", async () => {
    const t = await setup();
    const run = await t.start();
    await t.svc.cancel(operator, run.id);
    await refused(t.svc.cancel(operator, run.id), "agent.run_finished");
    await refused(t.svc.cancel(operator, "missing"), "not-found");
  });

  it("clears the plan hold", async () => {
    const t = await setup();
    const run = await t.start();
    t.plans.set("plan-1", { status: "pending", expiresAt: "2026-12-11T10:15:00Z" });
    t.stub.state = "input-required";
    t.stub.push(planProposed("plan-1"));
    await t.svc.poll();
    expect(await t.svc.cancel(operator, run.id)).toMatchObject({
      state: "canceled",
      waitingOnPlanId: null,
    });
    expect(await t.svc.waiting()).toEqual([]);
  });
});

describe("the follower", () => {
  it("polls on tick without real timers, and never overlaps itself", async () => {
    let calls = 0;
    let release: () => void = () => undefined;
    const follower = createRunFollower({
      runs: {
        poll: () => {
          calls += 1;
          return new Promise<number>((res) => {
            release = () => res(1);
          });
        },
      },
      intervalMs: 1000,
    });
    const first = follower.tick();
    expect(await follower.tick()).toBe(0);
    expect(calls).toBe(1);
    release();
    expect(await first).toBe(1);
  });

  it("starts and stops on injected timers and survives a failing pass", async () => {
    const handles: { fn: () => void; ms: number }[] = [];
    const cleared: unknown[] = [];
    const errors: unknown[] = [];
    let fail = true;
    const follower = createRunFollower({
      runs: {
        poll: async () => {
          if (fail) throw new Error("boom");
          return 2;
        },
      },
      intervalMs: 2000,
      timers: {
        setInterval: (fn, ms) => {
          handles.push({ fn, ms });
          return handles.length;
        },
        clearInterval: (h) => void cleared.push(h),
      },
      onError: (e) => void errors.push(e),
    });
    follower.start();
    follower.start();
    expect(handles).toHaveLength(1);
    expect(handles[0]?.ms).toBe(2000);
    expect(await follower.tick()).toBe(0);
    expect(errors).toHaveLength(1);
    fail = false;
    expect(await follower.tick()).toBe(2);
    follower.stop();
    follower.stop();
    expect(cleared).toEqual([1]);
  });
});

describe("recordPlan (spec 060)", () => {
  it("holds the only open run on the plan its runtime's key made, then resumes after approval", async () => {
    const t = await setup();
    const run = await t.start();
    t.stub.state = "completed"; // the runtime sends no plan event
    t.plans.set("plan-1", { status: "pending", expiresAt: "2026-12-11T10:15:00Z" });
    expect(await t.svc.recordPlan(t.runtime.keyId, "plan-1")).toBe(run.id);
    expect(await t.svc.get(run.id)).toMatchObject({
      state: "input-required",
      waitingOnPlanId: "plan-1",
      planIds: ["plan-1"],
    });
    await t.svc.poll();
    expect((await t.svc.get(run.id)).state).toBe("input-required");
    expect(t.stub.resumes).toEqual([]);
    t.plans.set("plan-1", { status: "approved", expiresAt: "2026-12-11T10:15:00Z" });
    await t.svc.poll();
    expect(t.stub.resumes).toHaveLength(1);
    expect(await t.svc.get(run.id)).toMatchObject({ state: "working", waitingOnPlanId: null });
  });

  it("attaches nothing with zero or several open runs, or for an unknown key", async () => {
    const t = await setup();
    expect(await t.svc.recordPlan(t.runtime.keyId, "plan-1")).toBeNull();
    await t.start({ idempotencyKey: "a" });
    await t.start({ task: "Another task", idempotencyKey: "b" });
    expect(await t.svc.recordPlan(t.runtime.keyId, "plan-1")).toBeNull();
    expect(await t.svc.recordPlan("no-such-key", "plan-1")).toBeNull();
  });

  it("does not hold again for a plan already on the run, and a decided plan event does not re-hold (SC2)", async () => {
    const t = await setup();
    const run = await t.start();
    t.stub.state = "completed";
    t.plans.set("plan-1", { status: "pending", expiresAt: "2026-12-11T10:15:00Z" });
    await t.svc.recordPlan(t.runtime.keyId, "plan-1");
    t.plans.set("plan-1", { status: "approved", expiresAt: "2026-12-11T10:15:00Z" });
    await t.svc.poll();
    expect((await t.svc.get(run.id)).state).toBe("working");
    // A late stream event for the decided plan arrives.
    t.stub.push(planProposed("plan-1"));
    await t.svc.poll();
    expect(await t.svc.get(run.id)).toMatchObject({
      state: "working",
      waitingOnPlanId: null,
      planIds: ["plan-1"],
    });
  });
});
