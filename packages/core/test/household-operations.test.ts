// Spec 133 SC5: set_status_note and clear_status_note are operator-only record operations,
// audited as changes, and no agent set offers them.
import { describe, expect, it } from "vitest";
import {
  type AuditInput,
  CHAT_BASE_TOOL_SET,
  createStatusNoteService,
  DEFAULT_AGENT_TOOL_SET,
  INVESTIGATOR_TOOL_SET,
  invokeOperation,
  OPERATOR_ONLY_OPERATIONS,
  type OperationServices,
  operationRegistry,
  portFeatures,
  resolveToolSet,
} from "../src/index.js";
import { createMiniStore } from "./support/mini-store.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;
const agent = { kind: "agent", keyId: "k1" } as const;
const IDS = ["set_status_note", "clear_status_note"];

const setup = () => {
  const entries: AuditInput[] = [];
  const statusNotes = createStatusNoteService({ store: createMiniStore(), clock: () => NOW });
  const services = {
    audit: {
      record: async (input: AuditInput) => {
        entries.push(input);
        return input as never;
      },
    },
    statusNotes,
  } as unknown as OperationServices;
  const call = (id: string, input: unknown, actor: typeof agent | typeof operator = operator) =>
    invokeOperation(operationRegistry, id, input, { services, actor, surface: "mcp" });
  return { call, entries, statusNotes };
};

describe("status note operations", () => {
  it("are record operations, operator only, in no agent, investigator or chat set", () => {
    for (const id of IDS) {
      const op = operationRegistry.get(id);
      expect(op?.effect, id).toBe("record");
      expect(op?.hints?.readOnly).toBe(false);
      expect(OPERATOR_ONLY_OPERATIONS).toContain(id);
      for (const set of [DEFAULT_AGENT_TOOL_SET, INVESTIGATOR_TOOL_SET, CHAT_BASE_TOOL_SET]) {
        expect(set.operations).not.toContain(id);
      }
    }
  });

  it("are offered only where the server holds the notes", () => {
    const hv = { capabilities: () => ({ taskLog: true }) } as never;
    const all = { id: "all", operations: operationRegistry.list.map((o) => o.id) };
    const ids = (notes: boolean) =>
      resolveToolSet(
        operationRegistry,
        all,
        portFeatures({ hypervisor: hv, ...(notes ? { statusNotes: {} as never } : {}) }),
      ).map((o) => o.id);
    for (const id of IDS) {
      expect(ids(true)).toContain(id);
      expect(ids(false)).not.toContain(id);
    }
  });

  it("an operator sets, replaces and clears a note, each audited as a change on the service", async () => {
    const { call, entries, statusNotes } = setup();
    const set = await call("set_status_note", { service: "shop", text: "Back at nine." });
    if (set.kind !== "ok") throw new Error(`expected ok, got ${set.kind}`);
    expect(set.value).toMatchObject({ service: "shop", text: "Back at nine.", expired: false });
    expect((await statusNotes.get("shop"))?.text).toBe("Back at nine.");
    const cleared = await call("clear_status_note", { service: "shop" });
    if (cleared.kind !== "ok") throw new Error("expected ok");
    expect(cleared.value).toMatchObject({ cleared: { text: "Back at nine." } });
    expect(await statusNotes.get("shop")).toBeNull();
    const written = entries.filter((e) => e.outcome === "succeeded");
    expect(written.map((e) => [e.tool, e.kind])).toEqual([
      ["set_status_note", "change"],
      ["clear_status_note", "change"],
    ]);
    expect(written[0]?.target).toEqual({ service: "shop" });
  });

  it("refuses an agent, a note that is too long, and a bad service name", async () => {
    const { call, entries, statusNotes } = setup();
    expect(await call("set_status_note", { service: "shop", text: "x" }, agent)).toMatchObject({
      kind: "refused",
      code: "not-operator",
    });
    expect(entries.at(-1)?.outcome).toBe("refused");
    expect(await statusNotes.get("shop")).toBeNull();
    expect((await call("set_status_note", { service: "shop", text: "x".repeat(281) })).kind).toBe(
      "invalid",
    );
    expect((await call("set_status_note", { service: "Bad Name", text: "x" })).kind).toBe(
      "invalid",
    );
    expect(await call("clear_status_note", { service: "shop" }, agent)).toMatchObject({
      kind: "refused",
      code: "not-operator",
    });
  });
});
