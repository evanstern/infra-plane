// TASK-98 T007: the Inbox operations: effect classes, the audit trail of a write, refusals.
import { describe, expect, it } from "vitest";
import { createAuditService } from "../src/app/audit-service.js";
import { createInboxService } from "../src/app/inbox/service.js";
import {
  inboxDismiss,
  inboxItem,
  inboxList,
  inboxSnooze,
  inboxUndo,
} from "../src/app/operations/inbox.js";
import { invokeOperation } from "../src/app/operations/invoke.js";
import { createRegistry } from "../src/app/operations/registry.js";
import type { OperationContext, OperationServices } from "../src/app/operations/types.js";
import type { AuditEntry } from "../src/domain/audit.js";
import { agent, operator } from "./support/harness.js";
import {
  ago,
  backup,
  backupState,
  HOUR,
  NOW,
  subjectState,
  vmSubject,
} from "./support/inbox-fixtures.js";
import { createMiniStore } from "./support/mini-store.js";

const ID = "backup.verification-failed:vm:101";

const setup = () => {
  const store = createMiniStore();
  const clock = () => NOW;
  const web = vmSubject(101, "web-01");
  const backups = backupState([
    subjectState(web, [
      backup("b1", web, ago(2 * HOUR), {
        verification: { state: "failed", reason: "bad", checkedAt: ago(HOUR) },
      }),
    ]),
  ]);
  const inbox = createInboxService({
    store,
    clock,
    hypervisorLabel: "Test hypervisor",
    backups: { state: () => backups, refreshNow: async () => undefined },
    inventory: {
      snapshot: () => ({ nodes: [], vms: [], confirmedAt: ago(HOUR), stale: false }),
    },
  });
  const services = {
    store,
    audit: createAuditService(store, clock),
    clock,
    inbox,
  } as unknown as OperationServices;
  const registry = createRegistry([inboxList, inboxItem, inboxSnooze, inboxDismiss, inboxUndo]);
  const call = (id: string, input: unknown, actor = operator) =>
    invokeOperation(registry, id, input, { services, actor, surface: "mcp" });
  const audits = async (): Promise<AuditEntry[]> =>
    (await store.query<AuditEntry>("audit", {}, { limit: 100 })).items.sort(
      (a, b) => a.seq - b.seq,
    );
  return { call, audits, store, services };
};

describe("inbox operations", () => {
  it("are registered with their effect classes", () => {
    expect([inboxList, inboxItem].map((o) => [o.id, o.effect])).toEqual([
      ["inbox_list", "read"],
      ["inbox_item", "read"],
    ]);
    expect([inboxSnooze, inboxDismiss, inboxUndo].map((o) => [o.id, o.effect])).toEqual([
      ["inbox_snooze", "record"],
      ["inbox_dismiss", "record"],
      ["inbox_undo", "record"],
    ]);
  });

  it("inbox_list and inbox_item serve the contract bodies", async () => {
    const { call } = setup();
    const list = await call("inbox_list", {});
    expect(list.kind).toBe("ok");
    if (list.kind === "ok") {
      expect(Object.keys(list.value).sort()).toEqual(["counts", "groups", "hidden"]);
      expect((list.value.counts as { total: number }).total).toBe(2);
    }
    const one = await call("inbox_item", { itemId: ID });
    expect(one.kind).toBe("ok");
    if (one.kind === "ok") {
      expect((one.value.item as { id: string }).id).toBe(ID);
      expect(one.value.disposition).toBeNull();
    }
  });

  it("a snooze records the actor and item in the audit trail, and undo reverses it", async () => {
    const { call, audits, store } = setup();
    const until = new Date(NOW.getTime() + 2 * HOUR).toISOString();
    const r = await call("inbox_snooze", { itemId: ID, reason: "window on Friday", until }, agent);
    expect(r.kind).toBe("ok");
    const entries = (await audits()).filter((e) => e.tool === "inbox_snooze");
    expect(entries.map((e) => e.outcome)).toEqual(["allowed", "succeeded"]);
    for (const e of entries) {
      expect(e.actor).toEqual(agent);
      expect(e.target).toEqual({ itemId: ID });
      expect(e.args).toMatchObject({ itemId: ID, reason: "window on Friday" });
    }
    expect(await store.get("inbox-disposition", ID)).not.toBeNull();
    const list = await call("inbox_list", {});
    if (list.kind === "ok") expect((list.value.counts as { total: number }).total).toBe(1);
    const undo = await call("inbox_undo", { itemId: ID });
    expect(undo.kind).toBe("ok");
    const after = await call("inbox_list", {});
    if (after.kind === "ok") expect((after.value.counts as { total: number }).total).toBe(2);
  });

  it("refuses bad input: no reason, past time, unknown item, undo of a shown item", async () => {
    const { call, store } = setup();
    expect((await call("inbox_dismiss", { itemId: ID, reason: "" })).kind).toBe("invalid");
    const past = new Date(NOW.getTime() - HOUR).toISOString();
    expect(await call("inbox_snooze", { itemId: ID, reason: "r", until: past })).toMatchObject({
      kind: "refused",
      code: "bad-input",
    });
    expect(await call("inbox_dismiss", { itemId: "nope:1", reason: "r" })).toMatchObject({
      kind: "refused",
      code: "not-found",
    });
    expect(await call("inbox_undo", { itemId: ID })).toMatchObject({
      kind: "refused",
      code: "bad-input",
    });
    expect(await store.get("inbox-disposition", ID)).toBeNull();
  });

  it("record previews name the one disposition record, read-only, with the reason flag", async () => {
    const t = setup();
    const ctx = { services: t.services, actor: operator } as unknown as OperationContext;
    const until = new Date(NOW.getTime() + 2 * HOUR).toISOString();
    const snooze = await inboxSnooze.preview?.(ctx, { itemId: ID, reason: "r", until });
    const dismiss = await inboxDismiss.preview?.(ctx, { itemId: ID, reason: "r" });
    const undo = await inboxUndo.preview?.(ctx, { itemId: ID });
    expect([snooze?.reasonRequired, dismiss?.reasonRequired, undo?.reasonRequired]).toEqual([
      true,
      true,
      false,
    ]);
    for (const p of [snooze, dismiss, undo]) {
      expect(p?.records).toHaveLength(1);
      expect(p?.records[0]).toMatchObject({ kind: "inbox-disposition", id: ID, state: "shown" });
    }
    expect(snooze?.summary).toBe(`Snooze ${snooze?.records[0]?.label} until ${until}`);
    expect(dismiss?.summary).toBe(`Dismiss ${dismiss?.records[0]?.label}`);
    expect(undo?.summary).toBe(`Return ${undo?.records[0]?.label} to its group`);
    // Nothing was written by previewing.
    expect(await t.store.get("inbox-disposition", ID)).toBeNull();
    // Snooze and dismiss undo through inbox_undo with the item id.
    const result = {} as never;
    expect(inboxSnooze.inverse).toMatchObject({ operation: "inbox_undo" });
    expect(inboxSnooze.inverse?.input({ itemId: ID, reason: "r", until }, result)).toEqual({
      itemId: ID,
    });
    expect(inboxDismiss.inverse?.operation).toBe("inbox_undo");
    expect(inboxDismiss.inverse?.input({ itemId: ID, reason: "r" }, result)).toEqual({
      itemId: ID,
    });
    expect(inboxUndo.inverse).toBeUndefined();
  });
});
