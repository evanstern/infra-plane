// Spec 040 T005 (AC #3): a `record` operation requested by the model does not run. The turn shows
// a confirmation listing every record; confirm writes with the reason in the audit entry, cancel
// writes nothing, undo runs the inverse. Proven with test-only record operations.
import { confirmationViewSchema } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { operationRegistry } from "../src/app/operations/index.js";
import {
  CHAT_BASE_TOOL_SET,
  OPERATOR_ONLY_OPERATIONS,
  toolSets,
} from "../src/app/operations/tool-sets.js";
import type { QaEvent } from "../src/app/qa.js";
import { createQaConfirmations } from "../src/app/qa-confirmations.js";
import { answerView } from "../src/app/qa-review.js";
import { agent, ask, operator, otherOperator, readAnswer } from "./support/qa-harness.js";
import { makeRecordOps } from "./support/record-ops.js";
import { callsOf, setupToolTurn } from "./support/tool-turn.js";

const snooze = { name: "test_snooze", arguments: { ids: ["a1", "a2"], until: "Monday 09:00" } };
const label = { name: "test_label", arguments: { id: "a1", label: "noisy" } };

const setup = async (
  call: { name: string; arguments: unknown } = snooze,
  extra: unknown[] = [],
) => {
  const ops = makeRecordOps();
  const t = setupToolTurn({
    script: [callsOf(call, ...(extra as { name: string; arguments: unknown }[]))],
    registry: ops.registry,
    toolSet: ops.toolSet,
  });
  let now = new Date();
  const svc = createQaConfirmations({
    store: t.h.store,
    registry: ops.registry,
    services: () => t.services,
    clock: () => now,
  });
  const out = await ask(t.h, "snooze those");
  const answerId = out.claim.answer.id;
  const rec = await readAnswer(t.h, answerId);
  const cid = rec.confirmation?.id ?? "missing";
  return { ...t, ops, svc, out, answerId, cid, setNow: (d: Date) => (now = d) };
};
const confirmationsOf = (events: readonly QaEvent[]) =>
  events.flatMap((e) => (e.type === "confirmation" ? [e.data] : []));
const auditOf = async (t: Awaited<ReturnType<typeof setup>>, tool: string) =>
  (await t.auditEntries()).filter((e) => e.tool === tool);

describe("the request", () => {
  it("shows a confirmation listing every record; nothing is written or audited", async () => {
    const t = await setup();
    const [c] = confirmationsOf(t.out.events);
    expect(confirmationViewSchema.safeParse(c).success).toBe(true);
    expect(c).toMatchObject({
      operation: "test_snooze",
      summary: "Snooze 2 test records until Monday 09:00?",
      reasonRequired: true,
      state: "pending",
      reason: null,
      canUndo: false,
      settledAt: null,
      records: [
        { kind: "test-record", id: "a1", label: "Record a1", state: "open" },
        { kind: "test-record", id: "a2", label: "Record a2", state: "open" },
      ],
    });
    expect(t.ops.stored.size).toBe(0);
    expect(await auditOf(t, "test_snooze")).toEqual([]);
    const rec = await readAnswer(t.h, t.answerId);
    expect(answerView(rec).confirmation).toEqual(c);
    expect(rec.confirmation?.input).toEqual(snooze.arguments);
    // 15 minutes, from the request.
    expect(Date.parse(c?.expiresAt ?? "") - Date.parse(rec.confirmation?.requestedAt ?? "")).toBe(
      15 * 60_000,
    );
    // The wire view never carries the input.
    expect(JSON.stringify(c)).not.toContain('Monday 09:00"');
    const step = rec.toolCalls?.find((s) => s.operation === "test_snooze");
    expect(step).toMatchObject({ state: "succeeded" });
    expect(step?.summary).toContain("awaiting confirmation");
  });

  it("runs a direct record operation at once: no confirmation, audited without the input (spec 179)", async () => {
    const t = await setup({ name: "test_direct", arguments: { text: "PLAIN-SECRET" } });
    expect(confirmationsOf(t.out.events)).toEqual([]);
    expect(t.ops.stored.has("direct:PLAIN-SECRET")).toBe(true);
    const rows = await auditOf(t, "test_direct");
    expect(rows.map((e) => e.outcome)).toEqual(["allowed", "succeeded"]);
    expect(JSON.stringify(rows)).not.toContain("PLAIN-SECRET");
    expect(rows[0]?.args).toEqual({ chars: 12 });
  });

  it("stops the tool phase: calls after the request in the round do not run", async () => {
    const t = await setup(snooze, [{ name: "list_vms", arguments: {} }]);
    expect(t.h.llm.toolRequests).toHaveLength(1);
    const rec = await readAnswer(t.h, t.answerId);
    expect(rec.toolCalls?.map((s) => s.operation)).toEqual(["test_snooze"]);
  });

  it("a turn with no record call carries no confirmation key and sends no event", async () => {
    const ops = makeRecordOps();
    const t = setupToolTurn({
      script: [callsOf({ name: "list_vms", arguments: {} })],
      registry: ops.registry,
      toolSet: ops.toolSet,
    });
    const out = await ask(t.h, "which VMs?");
    expect(confirmationsOf(out.events)).toEqual([]);
    const rec = await readAnswer(t.h, out.claim.answer.id);
    expect("confirmation" in rec).toBe(false);
    expect("confirmation" in answerView(rec)).toBe(false);
  });

  it("a record operation with no preview is refused and audited", async () => {
    const t = await setup({ name: "test_no_preview", arguments: {} });
    expect(confirmationsOf(t.out.events)).toEqual([]);
    const rec = await readAnswer(t.h, t.answerId);
    expect(rec.toolCalls?.[0]?.state).toBe("refused");
    expect((await auditOf(t, "test_no_preview")).map((e) => e.outcome)).toEqual(["refused"]);
    expect(t.ops.stored.size).toBe(0);
  });

  it("the production record operations are the operator-only inbox, schedule, knowledge capture, start_investigation, update_service, host_access and gateway_upstream writes, each with a preview", () => {
    const records = operationRegistry.list.filter(
      (o) => o.effect === "record" && OPERATOR_ONLY_OPERATIONS.includes(o.id),
    );
    expect(records.map((o) => o.id).sort()).toEqual([
      "audit_export_reset",
      "audit_export_set",
      "backup_skip_remove",
      "backup_skip_set",
      "clear_status_note",
      "expiry_windows_set",
      "forge_open_runbook_change",
      "gateway_upstream_disable",
      "gateway_upstream_enable",
      "gateway_upstream_reset",
      "gateway_upstream_set",
      "host_access_disable",
      "host_access_enable",
      "host_access_reset",
      "host_access_set",
      "image_open_bump_pr",
      "inbox_dismiss",
      "inbox_open_research",
      "inbox_snooze",
      "inbox_undo",
      "incident_acknowledge",
      "incident_declare",
      "incident_delete",
      "incident_members_set",
      "incident_note_add",
      "incident_note_remove",
      "incident_plan_link",
      "incident_reopen",
      "incident_resolve",
      "knowledge_capture_decision",
      "knowledge_capture_lesson",
      "knowledge_undo_capture",
      "model_local_only_set",
      "model_provider_remove",
      "model_provider_set",
      "model_role_set",
      "postmortem_edit",
      "postmortem_file",
      "postmortem_unfile",
      "runbook_run_step",
      "runbook_skip_step",
      "runbook_start_run",
      "schedule_create",
      "schedule_delete",
      "schedule_pause",
      "schedule_resume",
      "schedule_run_now",
      "schedule_update",
      "set_status_note",
      "start_investigation",
      "update_service",
      "vm_propose",
      "wiki_remove",
      "wiki_set",
    ]);
    for (const op of records) {
      // start_investigation is a record write marked "starts a run" (spec 053 D3).
      if (op.id === "start_investigation") expect(op.mark).toBe("run");
      // update_service is settled by the web form (CSRF, its own 409 check), not the chat
      // confirmation flow, so it carries no preview (deviation D24).
      if (op.id.startsWith("inbox_")) expect(op.preview).toBeTypeOf("function");
      expect(OPERATOR_ONLY_OPERATIONS).toContain(op.id);
    }
    // No record operation is reachable by an agent or chat.base; the inbox and inbox.item assist
    // profiles carry snooze and dismiss (spec 042, assist-profiles.test.ts).
    const offered = [CHAT_BASE_TOOL_SET, ...toolSets.values()].flatMap((s) => s.operations);
    for (const op of records) expect(offered).not.toContain(op.id);
    // The one record write an agent key can make is report_hypothesis, on the investigator set.
    const agentWrites = operationRegistry.list
      .filter((o) => o.effect === "record" && !OPERATOR_ONLY_OPERATIONS.includes(o.id))
      .map((o) => o.id);
    // memory_propose (spec 179) files a pending note for an operator to accept: a direct record.
    expect(agentWrites).toEqual(["report_hypothesis", "forge_open_fix_pr", "memory_propose"]);
    expect(toolSets.get("agent.default")?.operations).not.toContain("report_hypothesis");
    expect(CHAT_BASE_TOOL_SET.operations).not.toContain("report_hypothesis");
  });
});

describe("confirm", () => {
  it("needs a reason when the preview says so; nothing is written without it", async () => {
    const t = await setup();
    await expect(t.svc.confirm(operator, t.answerId, t.cid, {})).rejects.toMatchObject({
      code: "bad-input",
    });
    await expect(
      t.svc.confirm(operator, t.answerId, t.cid, { reason: "  " }),
    ).rejects.toMatchObject({ code: "bad-input" });
    expect(t.ops.stored.size).toBe(0);
    expect((await readAnswer(t.h, t.answerId)).confirmation?.state).toBe("pending");
  });

  it("writes once, with the reason in the audit entry, as the operator via assistant", async () => {
    const t = await setup();
    const view = await t.svc.confirm(operator, t.answerId, t.cid, { reason: "weekend freeze" });
    expect(view).toMatchObject({ state: "confirmed", reason: "weekend freeze", canUndo: true });
    expect([...t.ops.stored].sort()).toEqual(["a1", "a2"]);
    const entries = await auditOf(t, "test_snooze");
    expect(entries.map((e) => e.outcome)).toEqual(["allowed", "succeeded"]);
    for (const e of entries) {
      expect(e).toMatchObject({
        actor: operator,
        surface: "ui",
        via: "assistant",
        reason: "weekend freeze",
        conversationId: t.out.claim.conversation.id,
        turnId: t.answerId,
      });
    }
    await expect(
      t.svc.confirm(operator, t.answerId, t.cid, { reason: "again" }),
    ).rejects.toMatchObject({ code: "not-pending" });
    expect(await auditOf(t, "test_snooze")).toHaveLength(2);
  });

  it("a write with no reason requirement confirms without one and has no undo", async () => {
    const t = await setup(label);
    const view = await t.svc.confirm(operator, t.answerId, t.cid);
    expect(view).toMatchObject({ state: "confirmed", reason: null, canUndo: false });
    expect([...t.ops.stored]).toEqual(["a1:noisy"]);
    await expect(t.svc.undo(operator, t.answerId, t.cid)).rejects.toMatchObject({
      code: "not-pending",
    });
  });

  it("a run-marked write shows the mark and, once confirmed, links the new run (spec 053)", async () => {
    const t = await setup({ name: "test_run", arguments: { subject: "check.down:vm-example-01" } });
    const [pending] = confirmationsOf(t.out.events);
    expect(pending).toMatchObject({ operation: "test_run", mark: "run", state: "pending" });
    expect(pending?.link).toBeUndefined();
    expect(confirmationViewSchema.safeParse(pending).success).toBe(true);
    const view = await t.svc.confirm(operator, t.answerId, t.cid);
    expect(view).toMatchObject({
      state: "confirmed",
      mark: "run",
      link: { href: "/agents/runs/run_test", label: "Open the run" },
    });
    // A plain record write carries neither.
    const plain = await setup(label);
    const done = await plain.svc.confirm(operator, plain.answerId, plain.cid);
    expect(done.mark).toBeUndefined();
    expect(done.link).toBeUndefined();
  });

  it("only the operator who asked may confirm", async () => {
    const t = await setup();
    for (const who of [otherOperator, agent]) {
      await expect(t.svc.confirm(who, t.answerId, t.cid, { reason: "x" })).rejects.toMatchObject({
        code: "forbidden",
      });
      await expect(t.svc.cancel(who, t.answerId, t.cid)).rejects.toMatchObject({
        code: "forbidden",
      });
    }
    expect(t.ops.stored.size).toBe(0);
    await expect(
      t.svc.confirm(operator, t.answerId, "nope", { reason: "x" }),
    ).rejects.toMatchObject({ code: "not-found" });
  });

  it("is refused after 15 minutes", async () => {
    const t = await setup();
    t.setNow(new Date(Date.now() + 15 * 60_000 + 1000));
    await expect(
      t.svc.confirm(operator, t.answerId, t.cid, { reason: "late" }),
    ).rejects.toMatchObject({ code: "expired" });
    expect(t.ops.stored.size).toBe(0);
  });
});

describe("cancel", () => {
  it("writes nothing, audits nothing, and cannot be confirmed afterwards", async () => {
    const t = await setup();
    const view = await t.svc.cancel(operator, t.answerId, t.cid);
    expect(view).toMatchObject({ state: "cancelled", canUndo: false });
    expect(t.ops.stored.size).toBe(0);
    expect(await auditOf(t, "test_snooze")).toEqual([]);
    await expect(t.svc.confirm(operator, t.answerId, t.cid, { reason: "x" })).rejects.toMatchObject(
      { code: "not-pending" },
    );
  });
});

describe("undo", () => {
  it("runs the inverse once; both writes are in the audit log", async () => {
    const t = await setup();
    await t.svc.confirm(operator, t.answerId, t.cid, { reason: "freeze" });
    const view = await t.svc.undo(operator, t.answerId, t.cid);
    expect(view).toMatchObject({ state: "undone", canUndo: false });
    expect(t.ops.stored.size).toBe(0);
    expect((await auditOf(t, "test_snooze")).map((e) => e.outcome)).toEqual([
      "allowed",
      "succeeded",
    ]);
    const undone = await auditOf(t, "test_unsnooze");
    expect(undone.map((e) => e.outcome)).toEqual(["allowed", "succeeded"]);
    expect(undone[0]).toMatchObject({ via: "assistant", turnId: t.answerId });
    await expect(t.svc.undo(operator, t.answerId, t.cid)).rejects.toMatchObject({
      code: "not-pending",
    });
  });

  it("only the asking operator may undo; a pending confirmation has nothing to undo", async () => {
    const t = await setup();
    await expect(t.svc.undo(operator, t.answerId, t.cid)).rejects.toMatchObject({
      code: "not-pending",
    });
    await t.svc.confirm(operator, t.answerId, t.cid, { reason: "freeze" });
    await expect(t.svc.undo(otherOperator, t.answerId, t.cid)).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(t.ops.stored.size).toBe(2);
  });
});
