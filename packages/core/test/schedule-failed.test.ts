// TASK-38 T005: the schedule.failed inbox kind and the schedule-runs timeline source.
import { describe, expect, it } from "vitest";
import { scheduleFailed } from "../src/app/inbox/kinds/schedule-failed.js";
import type { Schedule, ScheduleRun } from "../src/app/scheduler/service.js";
import { createScheduleEventSource } from "../src/app/timeline-schedules.js";
import { operator } from "./support/harness.js";
import { ctxOf, NOW } from "./support/inbox-fixtures.js";
import { createMiniStore } from "./support/mini-store.js";

const at = (min: number) => new Date(NOW.getTime() + min * 60_000);

const schedule = (id: string, title: string, over: Partial<Schedule> = {}): Schedule => ({
  id,
  version: 1,
  createdAt: at(-1000),
  updatedAt: at(-1000).toISOString(),
  title,
  jobKind: "sources.check",
  input: {},
  cadence: { kind: "every", n: 15, unit: "minutes" },
  enabled: true,
  nextRunAt: at(10).toISOString(),
  lastRunId: null,
  createdBy: operator,
  deletedAt: null,
  ...over,
});

const run = (
  id: string,
  scheduleId: string,
  state: ScheduleRun["state"],
  min: number,
  over: Partial<ScheduleRun> = {},
): ScheduleRun => ({
  id,
  version: 3,
  createdAt: at(min),
  scheduleId,
  jobKind: "sources.check",
  state,
  trigger: "schedule",
  scheduledFor: at(min).toISOString(),
  startedAt: state === "skipped" ? null : at(min).toISOString(),
  finishedAt: at(min + 1).toISOString(),
  lateBy: 0,
  summary: state === "failed" ? "3 of 4 sources answered" : "4 of 4 sources answered",
  rows: [],
  errorCode: null,
  ...over,
});

const seeded = (schedules: Schedule[], runs: ScheduleRun[]) => {
  const store = createMiniStore();
  for (const s of schedules) store.seed("schedule", s);
  for (const r of runs) store.seed("schedule-run", r);
  return store;
};

describe("schedule.failed", () => {
  it("is a This week item with the run summary, start time and error code as evidence", async () => {
    const store = seeded(
      [schedule("s1", "Check sources")],
      [run("r1", "s1", "failed", -30, { errorCode: "timeout", summary: "timed out" })],
    );
    const items = await scheduleFailed.collect(ctxOf({ store }));
    expect(items).toHaveLength(1);
    const [item] = items;
    expect(item).toMatchObject({
      id: "schedule.failed:s1",
      kind: "schedule.failed",
      group: "this-week",
      title: "Check sources: last run failed",
      action: { label: "Open the schedule", href: "/agents#schedule-s1" },
      pill: { family: "Step", state: "failed" },
    });
    expect(item?.evidence.map((e) => e.fact)).toEqual([
      "Run summary: timed out",
      `Run started at ${at(-30).toISOString()}`,
      "Error code: timeout",
    ]);
  });

  it("ignores skipped runs, clears after a later success, and skips deleted schedules", async () => {
    const store = seeded(
      [
        schedule("s1", "Failing then skipped"),
        schedule("s2", "Recovered"),
        schedule("s3", "Deleted", { deletedAt: at(-5).toISOString() }),
        schedule("s4", "Never ran"),
      ],
      [
        run("a1", "s1", "failed", -40),
        run("a2", "s1", "skipped", -10),
        run("b1", "s2", "failed", -40),
        run("b2", "s2", "succeeded", -10),
        run("c1", "s3", "failed", -40),
      ],
    );
    const items = await scheduleFailed.collect(ctxOf({ store }));
    expect(items.map((i) => i.id)).toEqual(["schedule.failed:s1"]);
  });

  it("changes its fingerprint when a newer run fails", async () => {
    const one = seeded([schedule("s1", "x")], [run("r1", "s1", "failed", -30)]);
    const two = seeded(
      [schedule("s1", "x")],
      [run("r1", "s1", "failed", -30), run("r2", "s1", "failed", -10)],
    );
    const [a] = await scheduleFailed.collect(ctxOf({ store: one }));
    const [b] = await scheduleFailed.collect(ctxOf({ store: two }));
    expect(a?.fingerprint).not.toBe(b?.fingerprint);
  });

  it("collects nothing without a store", async () => {
    expect(await scheduleFailed.collect(ctxOf())).toEqual([]);
  });
});

describe("schedule-runs timeline source", () => {
  const store = seeded(
    [schedule("s1", "Check sources")],
    [
      run("r1", "s1", "succeeded", -50),
      run("r2", "s1", "failed", -40),
      run("r3", "s1", "skipped", -30),
      run("r4", "s1", "running", -20, { finishedAt: null, state: "running" }),
    ],
  );
  const source = createScheduleEventSource(store);

  it("is one schedule.run event per finished run, newest first, linked to the schedule", async () => {
    const { events } = await source.list({ limit: 10 });
    expect(events.map((e) => [e.id, e.outcome])).toEqual([
      ["schedule-run:r3", null],
      ["schedule-run:r2", "failed"],
      ["schedule-run:r1", "ok"],
    ]);
    expect(events[0]).toMatchObject({
      kind: "schedule.run",
      actor: { kind: "system" },
      entity: null,
      link: "/agents#schedule-s1",
      source: "schedule-runs",
      summary: "Check sources: run skipped",
    });
  });

  it("honours the time window, the cursor, the limit and the kind and actor filters", async () => {
    expect((await source.list({ limit: 1 })).events).toHaveLength(1);
    const win = await source.list({ limit: 10, from: at(-45), to: at(-35) });
    expect(win.events.map((e) => e.id)).toEqual(["schedule-run:r2"]);
    const before = await source.list({
      limit: 10,
      before: { at: at(-40 + 1).toISOString(), id: "schedule-run:r2" },
    });
    expect(before.events.map((e) => e.id)).toEqual(["schedule-run:r1"]);
    expect((await source.list({ limit: 10, kinds: ["backup.run"] })).events).toEqual([]);
    expect((await source.list({ limit: 10, actor: "operator:x" })).events).toEqual([]);
  });
});
