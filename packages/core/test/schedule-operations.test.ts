// TASK-38 T005: the schedule operations: effect classes, previews, inverses, operator-only
// posture, the audit trail of a write and refusals.
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createAuditService } from "../src/app/audit-service.js";
import { operationRegistry } from "../src/app/operations/index.js";
import { invokeOperation } from "../src/app/operations/invoke.js";
import { createRegistry } from "../src/app/operations/registry.js";
import {
  DEFAULT_AGENT_TOOL_SET,
  OPERATOR_ONLY_OPERATIONS,
} from "../src/app/operations/tool-sets.js";
import type { OperationServices } from "../src/app/operations/types.js";
import { createJobRegistry, type JobKind } from "../src/app/scheduler/jobs.js";
import { createSchedulerService } from "../src/app/scheduler/service.js";
import type { AuditEntry } from "../src/domain/audit.js";
import { operator } from "./support/harness.js";
import { createMiniStore } from "./support/mini-store.js";

const T0 = Date.parse("2026-03-10T10:00:00Z");
const WRITES = [
  "schedule_create",
  "schedule_update",
  "schedule_pause",
  "schedule_resume",
  "schedule_delete",
  "schedule_run_now",
];

const ok: JobKind = {
  id: "test.ok",
  title: "Always succeeds",
  input: z.object({}).strict(),
  effect: "read",
  run: async () => ({ outcome: "succeeded", summary: "fine" }),
};

const setup = () => {
  const store = createMiniStore();
  const clock = () => new Date(T0);
  const scheduler = createSchedulerService({
    store,
    clock,
    jobs: createJobRegistry({ kinds: [ok], sources: [] }),
    timeZone: "UTC",
  });
  const services = {
    store,
    audit: createAuditService(store, clock),
    clock,
    scheduler,
  } as unknown as OperationServices;
  const call = (id: string, input: unknown) =>
    invokeOperation(operationRegistry, id, input, { services, actor: operator, surface: "ui" });
  const audits = async (): Promise<AuditEntry[]> =>
    (await store.query<AuditEntry>("audit", {}, { limit: 100 })).items.sort(
      (a, b) => a.seq - b.seq,
    );
  return { call, audits, scheduler, services };
};

const body = {
  title: "Check sources",
  jobKind: "test.ok",
  cadence: { kind: "every", n: 15, unit: "minutes" },
};

describe("schedule operations: registration", () => {
  it("reads are read-effect and offered to agents; writes are record-effect and operator-only", () => {
    for (const id of ["schedule_list", "schedule_runs"]) {
      expect(operationRegistry.get(id)?.effect).toBe("read");
      expect(DEFAULT_AGENT_TOOL_SET.operations).toContain(id);
      expect(OPERATOR_ONLY_OPERATIONS).not.toContain(id);
    }
    for (const id of WRITES) {
      const op = operationRegistry.get(id);
      expect(op?.effect).toBe("record");
      expect(op?.preview).toBeTypeOf("function");
      expect(OPERATOR_ONLY_OPERATIONS).toContain(id);
      expect(DEFAULT_AGENT_TOOL_SET.operations).not.toContain(id);
    }
  });

  it("pause and resume undo each other; the others have no inverse", () => {
    expect(operationRegistry.get("schedule_pause")?.inverse?.operation).toBe("schedule_resume");
    expect(operationRegistry.get("schedule_resume")?.inverse?.operation).toBe("schedule_pause");
    for (const id of [
      "schedule_create",
      "schedule_update",
      "schedule_delete",
      "schedule_run_now",
    ]) {
      expect(operationRegistry.get(id)?.inverse).toBeUndefined();
    }
    expect(
      operationRegistry.get("schedule_pause")?.inverse?.input({ scheduleId: "s1" }, {}),
    ).toEqual({
      scheduleId: "s1",
    });
  });
});

describe("schedule operations: behaviour", () => {
  it("creates, lists, pauses, resumes, runs now and deletes, auditing each write", async () => {
    const { call, audits, scheduler } = setup();
    const created = await call("schedule_create", body);
    expect(created.kind).toBe("ok");
    const id = (created.kind === "ok" ? created.value.id : "") as string;
    expect(id).toMatch(/^urn:infra-plane:schedule:/);

    const list = await call("schedule_list", {});
    expect(
      list.kind === "ok" && (list.value.schedules as { id: string }[]).map((s) => s.id),
    ).toEqual([id]);
    expect(list.kind === "ok" && list.value.jobKinds).toEqual([
      { id: "test.ok", title: "Always succeeds", effect: "read" },
    ]);

    const paused = await call("schedule_pause", { scheduleId: id });
    expect(paused.kind === "ok" && paused.value.enabled).toBe(false);
    const resumed = await call("schedule_resume", { scheduleId: id });
    expect(resumed.kind === "ok" && resumed.value.enabled).toBe(true);

    const run = await call("schedule_run_now", { scheduleId: id });
    expect(run.kind === "ok" && run.value.state).toBe("running");
    await scheduler.idle();
    const runs = await call("schedule_runs", { scheduleId: id });
    expect(runs.kind === "ok" && (runs.value.runs as unknown[]).length).toBe(1);

    const updated = await call("schedule_update", { scheduleId: id, title: "Renamed" });
    expect(updated.kind === "ok" && updated.value.title).toBe("Renamed");

    expect(await call("schedule_delete", { scheduleId: id })).toMatchObject({
      kind: "ok",
      value: { deleted: true, id },
    });
    const after = await call("schedule_list", {});
    expect(after.kind === "ok" && after.value.schedules).toEqual([]);

    const writes = (await audits()).filter((e) => WRITES.includes(e.tool));
    expect(writes.map((e) => [e.tool, e.outcome])).toEqual([
      ["schedule_create", "allowed"],
      ["schedule_create", "succeeded"],
      ["schedule_pause", "allowed"],
      ["schedule_pause", "succeeded"],
      ["schedule_resume", "allowed"],
      ["schedule_resume", "succeeded"],
      ["schedule_run_now", "allowed"],
      ["schedule_run_now", "succeeded"],
      ["schedule_update", "allowed"],
      ["schedule_update", "succeeded"],
      ["schedule_delete", "allowed"],
      ["schedule_delete", "succeeded"],
    ]);
    expect(writes.at(-1)?.target).toEqual({ scheduleId: id });
  });

  it("refuses bad input with bad-input and not-found with not-found, audited as refused", async () => {
    const { call, audits } = setup();
    const bad = await call("schedule_create", {
      ...body,
      cadence: { kind: "every", n: 1, unit: "minutes" },
    });
    expect(bad.kind).toBe("invalid");
    const unknown = await call("schedule_create", { ...body, jobKind: "nope" });
    expect(unknown).toMatchObject({ kind: "refused", code: "bad-input" });
    const missing = await call("schedule_pause", { scheduleId: "urn:infra-plane:schedule:none" });
    expect(missing).toMatchObject({ kind: "refused", code: "not-found" });
    const refused = (await audits()).filter((e) => e.outcome === "refused");
    expect(refused.map((e) => e.tool)).toEqual(["schedule_create", "schedule_pause"]);
  });

  it("previews name the one schedule record and write nothing", async () => {
    const { scheduler, services } = setup();
    const s = await scheduler.create(operator, {
      title: "Check sources",
      jobKind: "test.ok",
      cadence: { kind: "every", n: 15, unit: "minutes" },
    });
    const ctx = { services, actor: operator };
    const preview = await operationRegistry
      .get("schedule_pause")
      ?.preview?.(ctx, { scheduleId: s.id });
    expect(preview).toEqual({
      summary: "Pause the schedule Check sources",
      reasonRequired: false,
      records: [{ kind: "schedule", id: s.id, label: "Check sources", state: "enabled" }],
    });
    expect((await scheduler.get(s.id)).enabled).toBe(true);
    const del = await operationRegistry
      .get("schedule_delete")
      ?.preview?.(ctx, { scheduleId: s.id });
    expect(del?.summary).toBe("Delete the schedule Check sources?");
    await expect(
      operationRegistry
        .get("schedule_pause")
        ?.preview?.(ctx, { scheduleId: "urn:infra-plane:schedule:none" }),
    ).rejects.toMatchObject({ code: "not-found" });
    const create = await operationRegistry.get("schedule_create")?.preview?.(ctx, body);
    expect(create?.records[0]).toMatchObject({ kind: "schedule", label: "Check sources" });
  });

  it("a registry of only the agent set cannot reach a write", async () => {
    const { services } = setup();
    const agentRegistry = createRegistry(
      DEFAULT_AGENT_TOOL_SET.operations.flatMap((id) => {
        const op = operationRegistry.get(id);
        return op ? [op] : [];
      }),
    );
    const res = await invokeOperation(agentRegistry, "schedule_create", body, {
      services,
      actor: { kind: "agent", keyId: "k1" },
      surface: "mcp",
    });
    expect(res.kind).toBe("unknown-operation");
  });
});
