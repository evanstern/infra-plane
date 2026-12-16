// Spec 054 T004: the report service, the digest.weekly job kind and the report timeline source.

import { agentReportSchema } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  type Actor,
  agentReportListView,
  agentReportView,
  createJobRegistry,
  createReportEventSource,
  createReportService,
  createSchedulerService,
  GateError,
  JOB_KINDS,
} from "../src/index.js";
import type { RecordType } from "../src/ports/record-store.js";
import { fakeSources, fullWorld } from "./support/digest-fakes.js";
import { operator } from "./support/harness.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubLlm } from "./support/stub-llm.js";

const NOW = Date.parse("2026-12-14T07:00:00Z");

const setup = (over: { llm?: ReturnType<typeof createStubLlm> | null } = {}) => {
  const time = { now: NOW };
  const store = createMiniStore();
  const written: RecordType[] = [];
  const put = store.put.bind(store);
  store.put = async (type, rec) => {
    written.push(type);
    return put(type, rec);
  };
  const llm =
    over.llm === undefined
      ? createStubLlm({
          judge: (p) => `The week had activity. [${/\[(S\d+)\]/.exec(p)?.[1] ?? "S0"}]`,
        })
      : over.llm;
  const svc = createReportService({
    store,
    clock: () => new Date(time.now),
    timeZone: "UTC",
    sources: fakeSources(fullWorld()),
    llm,
    modelName: llm ? "model-a" : null,
  });
  return { svc, store, written, time };
};

describe("report service", () => {
  it("writes a digest of all five sections with cited overviews (SC1)", async () => {
    const t = setup();
    const r = await t.svc.writeDigest(operator);
    expect(r.sections.map((s) => s.id)).toEqual([
      "changed",
      "failed",
      "drifted",
      "unverified",
      "health",
    ]);
    expect(r.period).toEqual({
      start: "2026-12-07T07:00:00.000Z",
      end: "2026-12-14T07:00:00.000Z",
      timeZone: "UTC",
    });
    expect(r.model).toBe("model-a");
    expect(r.note).toBeNull();
    for (const s of r.sections) {
      expect(s.facts.length).toBeGreaterThan(0);
      expect(s.overview.length).toBeGreaterThan(0);
    }
    expect(r.createdBy).toEqual(operator);
    // The view is the wire contract.
    expect(
      agentReportSchema.safeParse(JSON.parse(JSON.stringify(agentReportView(r)))).success,
    ).toBe(true);
    expect((await t.svc.get(r.id)).id).toBe(r.id);
  });

  it("writes the facts and a note when no model is configured", async () => {
    const t = setup({ llm: null });
    const r = await t.svc.writeDigest(operator);
    expect(r.model).toBeNull();
    expect(r.note).toContain("no model is configured");
    expect(r.sections.every((s) => s.overview.length === 0 && s.facts.length > 0)).toBe(true);
  });

  it("writes the facts and a note when the model fails", async () => {
    const t = setup({
      llm: createStubLlm({
        judge: () => {
          throw new Error("down");
        },
      }),
    });
    const r = await t.svc.writeDigest(operator);
    expect(r.model).toBeNull();
    expect(r.note).toContain("could not be reached");
    expect(r.sections.every((s) => s.overview.length === 0 && s.facts.length > 0)).toBe(true);
  });

  it("honors a section toggle and a period override", async () => {
    const t = setup({ llm: null });
    const r = await t.svc.writeDigest(operator, {
      sections: ["health"],
      start: new Date("2026-12-01T00:00:00Z"),
    });
    expect(r.sections.map((s) => s.id)).toEqual(["health"]);
    expect(r.period.start).toBe("2026-12-01T00:00:00.000Z");
  });

  it("lists newest first, pages, and refuses a bad cursor and an unknown id", async () => {
    const t = setup({ llm: null });
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      t.time.now += 60_000;
      ids.push((await t.svc.writeDigest(operator)).id);
    }
    const first = await t.svc.list({ limit: 2 });
    expect(first.items.map((r) => r.id)).toEqual([ids[2], ids[1]]);
    const next = await t.svc.list({
      limit: 2,
      ...(first.nextCursor ? { cursor: first.nextCursor } : {}),
    });
    expect(next.items.map((r) => r.id)).toEqual([ids[0]]);
    expect(agentReportListView(first).reports[0]?.counts).toHaveLength(5);
    // The list's headline is the text of the report's first fact, or null when it found none.
    const full = await t.svc.get(ids[2] as string);
    expect(agentReportListView(first).reports[0]?.headline).toBe(
      full.sections.flatMap((s) => s.facts)[0]?.text ?? null,
    );
    await expect(t.svc.list({ limit: 1, cursor: "x" })).rejects.toBeInstanceOf(GateError);
    await expect(t.svc.get("urn:infra-plane:agent-report:nope")).rejects.toMatchObject({
      code: "not-found",
    });
  });
});

describe("digest.weekly job kind", () => {
  it("is registered with the record effect", () => {
    const kind = JOB_KINDS.find((k) => k.id === "digest.weekly");
    expect(kind?.effect).toBe("record");
    expect(kind?.input.safeParse({}).success).toBe(true);
    expect(kind?.input.safeParse({ sections: ["nope"] }).success).toBe(false);
  });

  it("run now writes only its own report record, besides the scheduler's own", async () => {
    const t = setup({ llm: null });
    const sched = createSchedulerService({
      store: t.store,
      clock: () => new Date(t.time.now),
      timeZone: "UTC",
      jobs: createJobRegistry({ sources: [], services: t.svc.jobServices() }),
    });
    const s = await sched.create(operator, {
      title: "Weekly digest",
      jobKind: "digest.weekly",
      cadence: { kind: "weekly", day: "mon", at: "07:00" },
    });
    t.written.length = 0;
    await sched.runNow(operator, s.id);
    await sched.idle();
    const runs = await sched.runs(s.id);
    expect(runs.items[0]).toMatchObject({ state: "succeeded", errorCode: null });
    expect(runs.items[0]?.summary).toContain("digest written");
    expect(runs.items[0]?.rows).toHaveLength(5);
    // The job itself wrote one record, of its own type. (The run record is the scheduler's.)
    expect(t.written.filter((w) => w !== "schedule-run")).toEqual(["agent-report"]);
    const report = (await t.svc.list()).items[0];
    expect(report?.createdBy).toEqual({ kind: "system" });
    expect(report?.period.end).toBe(new Date(t.time.now).toISOString());
  });

  it("fails the run, writing nothing, when reports are not configured", async () => {
    const t = setup();
    const sched = createSchedulerService({
      store: t.store,
      clock: () => new Date(t.time.now),
      timeZone: "UTC",
      jobs: createJobRegistry({ sources: [] }),
    });
    const s = await sched.create(operator as Actor, {
      title: "Weekly digest",
      jobKind: "digest.weekly",
      cadence: { kind: "weekly", day: "mon", at: "07:00" },
    });
    await sched.runNow(operator, s.id);
    await sched.idle();
    expect((await sched.runs(s.id)).items[0]).toMatchObject({ state: "failed" });
    expect((await t.svc.list()).items).toHaveLength(0);
  });
});

describe("report timeline source", () => {
  it("shows a written digest as a row linking the report, newest first", async () => {
    const t = setup({ llm: null });
    const a = await t.svc.writeDigest(operator);
    t.time.now += 60_000;
    const b = await t.svc.writeDigest({ kind: "system" });
    const src = createReportEventSource(t.store);
    const res = await src.list({ limit: 10 });
    expect(res.events.map((e) => e.id)).toEqual([`report:${b.id}`, `report:${a.id}`]);
    expect(res.events[0]).toMatchObject({
      kind: "report.written",
      summary: "Weekly digest written",
      link: `/agents/reports/${encodeURIComponent(b.id)}`,
      actor: { kind: "system" },
      outcome: "ok",
    });
    expect((await src.list({ limit: 10, actor: "system" })).events).toHaveLength(1);
    expect((await src.list({ limit: 10, kinds: ["plan.proposed"] })).events).toEqual([]);
    expect(
      (await src.list({ limit: 10, from: new Date(NOW + 30_000) })).events.map((e) => e.id),
    ).toEqual([`report:${b.id}`]);
  });
});
