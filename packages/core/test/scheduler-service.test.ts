// TASK-38 T003: the scheduler service over the in-memory store: CRUD and validation, the claim
// race, catch-up once, overlap, timeout, recovery, and pause/resume/run-now semantics.
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { Cadence } from "../src/app/scheduler/cadence.js";
import { createJobRegistry, type JobKind } from "../src/app/scheduler/jobs.js";
import {
  createSchedulerService,
  type Schedule,
  type ScheduleRun,
  type SchedulerService,
} from "../src/app/scheduler/service.js";
import { isGateError } from "../src/domain/plan.js";
import type { RecordStorePort } from "../src/ports/record-store.js";
import { agent, operator } from "./support/harness.js";
import { createMiniStore } from "./support/mini-store.js";

const T0 = Date.parse("2026-03-10T10:00:00Z");
const MIN = 60_000;
const every = (n: number, unit: "minutes" | "hours" | "days" = "minutes"): Cadence => ({
  kind: "every",
  n,
  unit,
});

interface Gate {
  release(): void;
}

const setup = (
  over: { kinds?: JobKind[]; store?: RecordStorePort; clockMs?: { now: number } } = {},
) => {
  const time = over.clockMs ?? { now: T0 };
  const store = over.store ?? createMiniStore();
  const calls: { input: unknown }[] = [];
  const blockers: Gate[] = [];
  const ok: JobKind = {
    id: "test.ok",
    title: "Always succeeds",
    input: z.object({ label: z.string().optional() }).strict(),
    effect: "read",
    run: async (_ctx, input) => {
      calls.push({ input });
      return { outcome: "succeeded", summary: "fine", rows: [{ name: "x", result: "ok", ms: 1 }] };
    },
  };
  const bad: JobKind = {
    id: "test.fail",
    title: "Always fails",
    input: z.record(z.string(), z.unknown()),
    effect: "read",
    run: async () => ({ outcome: "failed", summary: "1 of 2 sources answered" }),
  };
  const blocking: JobKind = {
    id: "test.block",
    title: "Waits until released",
    input: z.object({}),
    effect: "read",
    run: () =>
      new Promise((resolve) => {
        blockers.push({ release: () => resolve({ outcome: "succeeded", summary: "done" }) });
      }),
  };
  const hang: JobKind = {
    id: "test.hang",
    title: "Never finishes",
    input: z.object({}),
    effect: "read",
    timeoutMs: 20,
    run: () => new Promise(() => undefined),
  };
  const boom: JobKind = {
    id: "test.boom",
    title: "Throws",
    input: z.object({}),
    effect: "read",
    run: async () => {
      throw new Error("secret token abc123 leaked");
    },
  };
  const jobs = createJobRegistry({
    kinds: over.kinds ?? [ok, bad, blocking, hang, boom],
    sources: [],
  });
  const make = (timeZone = "UTC"): SchedulerService =>
    createSchedulerService({ store, clock: () => new Date(time.now), jobs, timeZone });
  return { store, time, calls, blockers, make, svc: make() };
};

const flush = () => new Promise((r) => setTimeout(r, 0));
const advance = (time: { now: number }, ms: number) => {
  time.now += ms;
};

describe("create, read, update, delete", () => {
  it("creates a schedule with its next run computed from now", async () => {
    const { svc } = setup();
    const s = await svc.create(operator, {
      title: "Check sources every 15 minutes",
      jobKind: "test.ok",
      cadence: every(15),
    });
    expect(s.title).toBe("Check sources every 15 minutes");
    expect(s.enabled).toBe(true);
    expect(s.nextRunAt).toBe(new Date(T0 + 15 * MIN).toISOString());
    expect(s.lastRunId).toBeNull();
    expect(s.createdBy).toEqual(operator);
    expect(s.version).toBe(1);
    expect(await svc.get(s.id)).toEqual(s);
    expect(await svc.list()).toEqual([s]);
  });

  it("computes a daily cadence in the configured zone", async () => {
    const { make } = setup();
    const svc = make("Asia/Tokyo");
    const s = await svc.create(operator, {
      title: "Morning",
      jobKind: "test.ok",
      cadence: { kind: "daily", at: "09:00" },
    });
    expect(s.nextRunAt).toBe("2026-03-11T00:00:00.000Z");
  });

  it("refuses bad input with bad-input and a field message", async () => {
    const { svc } = setup();
    const refusal = async (body: unknown) => {
      try {
        await svc.create(operator, body as never);
      } catch (e) {
        expect(isGateError(e)).toBe(true);
        expect(isGateError(e) && e.code).toBe("bad-input");
        return (e as Error).message;
      }
      throw new Error("expected a refusal");
    };
    expect(await refusal({ title: "x", jobKind: "nope", cadence: every(15) })).toMatch(/jobKind/);
    expect(await refusal({ title: "x", jobKind: "test.ok", cadence: every(4) })).toMatch(
      /at least 5 minutes/,
    );
    expect(await refusal({ title: "x", jobKind: "test.ok", cadence: every(4) })).toMatch(/cadence/);
    expect(
      await refusal({ title: "x", jobKind: "test.ok", input: { extra: 1 }, cadence: every(15) }),
    ).toMatch(/input/);
    expect(await refusal({ title: "  ", jobKind: "test.ok", cadence: every(15) })).toMatch(/title/);
    expect(
      await refusal({ title: "x", jobKind: "test.ok", cadence: { kind: "daily", at: "25:00" } }),
    ).toMatch(/cadence/);
    expect(await svc.list()).toEqual([]);
  });

  it("lets only an operator or an agent key write", async () => {
    const { svc } = setup();
    for (const actor of [{ kind: "anonymous" as const }, { kind: "system" as const }]) {
      await expect(
        svc.create(actor, { title: "x", jobKind: "test.ok", cadence: every(15) }),
      ).rejects.toMatchObject({ code: "not-operator" });
    }
    await expect(
      svc.create(agent, { title: "x", jobKind: "test.ok", cadence: every(15) }),
    ).resolves.toBeDefined();
  });

  it("says not-found for an unknown id", async () => {
    const { svc } = setup();
    await expect(svc.get("urn:infra-plane:schedule:missing")).rejects.toMatchObject({
      code: "not-found",
    });
    await expect(svc.pause(operator, "urn:infra-plane:schedule:missing")).rejects.toMatchObject({
      code: "not-found",
    });
  });

  it("updates title and input without moving the next run", async () => {
    const { svc, time } = setup();
    const s = await svc.create(operator, { title: "a", jobKind: "test.ok", cadence: every(60) });
    advance(time, 10 * MIN);
    const u = await svc.update(operator, s.id, { title: "b", input: { label: "z" } });
    expect(u.title).toBe("b");
    expect(u.input).toEqual({ label: "z" });
    expect(u.nextRunAt).toBe(s.nextRunAt);
    expect(u.version).toBe(2);
  });

  it("recomputes the next run from now when the cadence changes", async () => {
    const { svc, time } = setup();
    const s = await svc.create(operator, { title: "a", jobKind: "test.ok", cadence: every(60) });
    advance(time, 10 * MIN);
    const u = await svc.update(operator, s.id, { cadence: every(30) });
    expect(u.cadence).toEqual(every(30));
    expect(u.nextRunAt).toBe(new Date(time.now + 30 * MIN).toISOString());
  });

  it("validates an update, including the input against a changed job kind", async () => {
    const { svc } = setup();
    const s = await svc.create(operator, {
      title: "a",
      jobKind: "test.ok",
      input: { label: "x" },
      cadence: every(60),
    });
    await expect(svc.update(operator, s.id, { cadence: every(2) })).rejects.toMatchObject({
      code: "bad-input",
    });
    await expect(svc.update(operator, s.id, { jobKind: "nope" })).rejects.toMatchObject({
      code: "bad-input",
    });
    // test.fail ignores extra keys, but test.ok is strict: moving to it with a stray key is refused.
    const loose = await svc.create(operator, {
      title: "b",
      jobKind: "test.fail",
      input: { stray: 1 },
      cadence: every(60),
    });
    await expect(svc.update(operator, loose.id, { jobKind: "test.ok" })).rejects.toMatchObject({
      code: "bad-input",
    });
  });

  it("refuses a stale version", async () => {
    const { svc } = setup();
    const s = await svc.create(operator, { title: "a", jobKind: "test.ok", cadence: every(60) });
    await svc.update(operator, s.id, { title: "b" });
    await expect(svc.update(operator, s.id, { title: "c", version: 1 })).rejects.toMatchObject({
      code: "stale-version",
    });
  });

  it("deletes: the schedule leaves the list and cannot be read, past runs stay", async () => {
    const { svc, time } = setup();
    const s = await svc.create(operator, { title: "a", jobKind: "test.ok", cadence: every(5) });
    advance(time, 5 * MIN);
    await svc.tick();
    await svc.delete(operator, s.id);
    expect(await svc.list()).toEqual([]);
    await expect(svc.get(s.id)).rejects.toMatchObject({ code: "not-found" });
    await expect(svc.delete(operator, s.id)).rejects.toMatchObject({ code: "not-found" });
    await expect(svc.runNow(operator, s.id)).rejects.toMatchObject({ code: "not-found" });
    const runs = await svc.runs(s.id);
    expect(runs.items).toHaveLength(1);
    // A deleted schedule never runs again.
    advance(time, 60 * MIN);
    expect(await svc.tick()).toEqual([]);
  });
});

describe("tick", () => {
  it("runs a due schedule once, records the outcome, and advances the cadence", async () => {
    const { svc, time, calls } = setup();
    const s = await svc.create(operator, {
      title: "a",
      jobKind: "test.ok",
      input: { label: "hi" },
      cadence: every(15),
    });
    expect(await svc.tick()).toEqual([]);
    advance(time, 15 * MIN);
    const started = await svc.tick();
    expect(started).toHaveLength(1);
    const run = started[0] as ScheduleRun;
    expect(run.state).toBe("succeeded");
    expect(run.summary).toBe("fine");
    expect(run.rows).toEqual([{ name: "x", result: "ok", ms: 1 }]);
    expect(run.scheduleId).toBe(s.id);
    expect(run.jobKind).toBe("test.ok");
    expect(run.scheduledFor).toBe(s.nextRunAt);
    expect(run.lateBy).toBe(0);
    expect(run.trigger).toBe("schedule");
    expect(calls).toEqual([{ input: { label: "hi" } }]);

    const after = await svc.get(s.id);
    expect(after.nextRunAt).toBe(new Date(time.now + 15 * MIN).toISOString());
    expect(after.lastRunId).toBe(run.id);
    expect(await svc.tick()).toEqual([]);
    const listed = await svc.runs(s.id);
    expect(listed.items.map((r) => r.id)).toEqual([run.id]);
  });

  it("records a failed outcome from the job", async () => {
    const { svc, time } = setup();
    await svc.create(operator, { title: "a", jobKind: "test.fail", cadence: every(5) });
    advance(time, 5 * MIN);
    const [run] = await svc.tick();
    expect(run?.state).toBe("failed");
    expect(run?.summary).toBe("1 of 2 sources answered");
  });

  it("records a thrown job as failed without storing the error text", async () => {
    const { svc, time } = setup();
    await svc.create(operator, { title: "a", jobKind: "test.boom", cadence: every(5) });
    advance(time, 5 * MIN);
    const [run] = await svc.tick();
    expect(run?.state).toBe("failed");
    expect(JSON.stringify(run)).not.toMatch(/abc123/);
  });

  it("does not run a paused schedule", async () => {
    const { svc, time } = setup();
    const s = await svc.create(operator, { title: "a", jobKind: "test.ok", cadence: every(5) });
    await svc.pause(operator, s.id);
    advance(time, 60 * MIN);
    expect(await svc.tick()).toEqual([]);
  });

  it("claim race: two services over one store run 100 due slots exactly 100 times", async () => {
    const { make, time, calls, store } = setup();
    const a = make();
    const b = make();
    for (let i = 0; i < 100; i++) {
      await a.create(operator, { title: `s${i}`, jobKind: "test.ok", cadence: every(5) });
    }
    advance(time, 5 * MIN);
    const [ra, rb] = await Promise.all([a.tick(), b.tick()]);
    expect(ra.length + rb.length).toBe(100);
    expect(calls).toHaveLength(100);
    const all = await store.query("schedule-run", {}, { limit: 500 });
    expect(all.items).toHaveLength(100);
    expect(new Set(all.items.map((r) => r.scheduleId)).size).toBe(100);
    // Nothing is left due.
    expect([...(await a.tick()), ...(await b.tick())]).toEqual([]);
  });

  it("catch-up: an outage of 12 slots runs once and records how late", async () => {
    const { svc, time, calls } = setup();
    const s = await svc.create(operator, { title: "a", jobKind: "test.ok", cadence: every(5) });
    advance(time, 12 * 5 * MIN + 2 * MIN);
    const runs = await svc.tick();
    expect(runs).toHaveLength(1);
    expect(runs[0]?.lateBy).toBe(12 * 5 * MIN + 2 * MIN - 5 * MIN);
    expect(runs[0]?.scheduledFor).toBe(s.nextRunAt);
    expect(calls).toHaveLength(1);
    expect(await svc.tick()).toEqual([]);
    const after = await svc.get(s.id);
    expect(Date.parse(after.nextRunAt)).toBeGreaterThan(time.now);
  });

  it("overlap: a due slot while the last run is still running is recorded as skipped", async () => {
    const { svc, time, blockers } = setup();
    const s = await svc.create(operator, { title: "a", jobKind: "test.block", cadence: every(5) });
    advance(time, 5 * MIN);
    const first = svc.tick();
    await flush();
    expect(blockers).toHaveLength(1);
    advance(time, 5 * MIN);
    const second = await svc.tick();
    expect(second).toHaveLength(1);
    expect(second[0]?.state).toBe("skipped");
    expect(second[0]?.summary).toBe("skipped: the previous run is still running");
    expect(second[0]?.startedAt).toBeNull();
    expect(blockers).toHaveLength(1);
    blockers[0]?.release();
    const [done] = await first;
    expect(done?.state).toBe("succeeded");
    const runs = await svc.runs(s.id);
    expect(runs.items.map((r) => r.state).sort()).toEqual(["skipped", "succeeded"]);
  });

  it("timeout: a run past its job kind's timeout is failed, timed out", async () => {
    const { svc, time } = setup();
    await svc.create(operator, { title: "a", jobKind: "test.hang", cadence: every(5) });
    advance(time, 5 * MIN);
    const [run] = await svc.tick();
    expect(run?.state).toBe("failed");
    expect(run?.summary).toBe("timed out");
    expect(run?.errorCode).toBe("timeout");
    expect(run?.finishedAt).not.toBeNull();
  });

  it("delete while running lets the run finish and record its outcome", async () => {
    const { svc, time, blockers } = setup();
    const s = await svc.create(operator, { title: "a", jobKind: "test.block", cadence: every(5) });
    advance(time, 5 * MIN);
    const pending = svc.tick();
    await flush();
    await svc.delete(operator, s.id);
    blockers[0]?.release();
    const [run] = await pending;
    expect(run?.state).toBe("succeeded");
    expect((await svc.runs(s.id)).items[0]?.state).toBe("succeeded");
  });
});

describe("recover", () => {
  it("closes runs left running (or pending) as failed, interrupted by a restart", async () => {
    const { svc, time, blockers, make } = setup();
    const s = await svc.create(operator, { title: "a", jobKind: "test.block", cadence: every(5) });
    advance(time, 5 * MIN);
    void svc.tick();
    await flush();
    expect(blockers).toHaveLength(1);
    expect((await svc.runs(s.id)).items[0]?.state).toBe("running");

    advance(time, 3 * MIN);
    const restarted = make();
    expect(await restarted.recover()).toBe(1);
    const [run] = (await restarted.runs(s.id)).items;
    expect(run?.state).toBe("failed");
    expect(run?.summary).toBe("interrupted by a restart");
    expect(run?.errorCode).toBe("interrupted");
    expect(run?.finishedAt).toBe(new Date(time.now).toISOString());
    expect(await restarted.recover()).toBe(0);
  });

  it("after recovery the overlap rule no longer blocks the schedule", async () => {
    const { svc, time, blockers, make } = setup();
    await svc.create(operator, { title: "a", jobKind: "test.block", cadence: every(5) });
    advance(time, 5 * MIN);
    void svc.tick();
    await flush();
    const restarted = make();
    await restarted.recover();
    advance(time, 5 * MIN);
    const next = restarted.tick();
    await flush();
    expect(blockers).toHaveLength(2);
    blockers[1]?.release();
    const [run] = await next;
    expect(run?.state).toBe("succeeded");
  });
});

describe("pause, resume, run now", () => {
  it("pause and resume toggle enabled; resume recomputes the next run from now", async () => {
    const { svc, time } = setup();
    const s = await svc.create(operator, { title: "a", jobKind: "test.ok", cadence: every(15) });
    const paused = await svc.pause(operator, s.id);
    expect(paused.enabled).toBe(false);
    expect(paused.nextRunAt).toBe(s.nextRunAt);
    advance(time, 3 * 60 * MIN);
    const resumed = await svc.resume(operator, s.id);
    expect(resumed.enabled).toBe(true);
    expect(resumed.nextRunAt).toBe(new Date(time.now + 15 * MIN).toISOString());
    // No catch-up run for the time spent paused.
    expect(await svc.tick()).toEqual([]);
  });

  it("run now starts a run at once without moving the cadence", async () => {
    const { svc, time, calls } = setup();
    const s = await svc.create(operator, { title: "a", jobKind: "test.ok", cadence: every(60) });
    advance(time, 10 * MIN);
    const run = await svc.runNow(operator, s.id);
    expect(run.state).toBe("running");
    expect(run.trigger).toBe("manual");
    expect(run.lateBy).toBe(0);
    await svc.idle();
    expect(calls).toHaveLength(1);
    const finished = (await svc.runs(s.id)).items[0];
    expect(finished).toMatchObject({ id: run.id, state: "succeeded" });
    const after = await svc.get(s.id);
    expect(after.nextRunAt).toBe(s.nextRunAt);
    expect(after.lastRunId).toBe(run.id);
  });

  it("run now works on a paused schedule and stays paused", async () => {
    const { svc } = setup();
    const s = await svc.create(operator, { title: "a", jobKind: "test.ok", cadence: every(60) });
    await svc.pause(operator, s.id);
    const run = await svc.runNow(operator, s.id);
    expect(run.state).toBe("running");
    await svc.idle();
    expect((await svc.runs(s.id)).items[0]?.state).toBe("succeeded");
    expect((await svc.get(s.id)).enabled).toBe(false);
  });

  it("run now while a run is running records a skipped run", async () => {
    const { svc, blockers } = setup();
    const s = await svc.create(operator, { title: "a", jobKind: "test.block", cadence: every(60) });
    const first = await svc.runNow(operator, s.id);
    expect(first.state).toBe("running");
    await flush();
    const second = await svc.runNow(operator, s.id);
    expect(second.state).toBe("skipped");
    blockers[0]?.release();
    await svc.idle();
    const runs = (await svc.runs(s.id)).items;
    expect(runs.find((r) => r.id === first.id)?.state).toBe("succeeded");
  });

  it("run now returns at once while the job is still running", async () => {
    const { svc, blockers } = setup();
    const s = await svc.create(operator, { title: "a", jobKind: "test.block", cadence: every(60) });
    const run = await svc.runNow(operator, s.id);
    await flush();
    expect(run.state).toBe("running");
    expect((await svc.runs(s.id)).items[0]?.state).toBe("running");
    blockers[0]?.release();
    await svc.idle();
    expect((await svc.runs(s.id)).items[0]?.state).toBe("succeeded");
  });
});
