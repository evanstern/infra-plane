// Spec 066 T001: list_incidents and get_incident (reads, offered to agents) and the record writes
// of D6: operator only, each with a preview, an inverse that undoes it, and audited.
import { postmortemUrnOf } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  type AuditInput,
  DEFAULT_AGENT_TOOL_SET,
  INVESTIGATOR_TOOL_SET,
  invokeOperation,
  OPERATOR_ONLY_OPERATIONS,
  type OperationServices,
  operationRegistry,
  portFeatures,
  resolveToolSet,
} from "../src/index.js";
import { agent, CHECK_ITEM, operator, setupIncidents } from "./support/incidents.js";
import { createStubKnowledge } from "./support/stub-knowledge.js";

const WRITES = [
  "incident_declare",
  "incident_acknowledge",
  "incident_note_add",
  "incident_note_remove",
  "incident_members_set",
  "incident_plan_link",
  "incident_resolve",
  "incident_reopen",
  "incident_delete",
  "postmortem_edit",
  "postmortem_file",
  "postmortem_unfile",
];

const setup = (over: Parameters<typeof setupIncidents>[0] = {}) => {
  const s = setupIncidents({ llm: null, ...over });
  const entries: AuditInput[] = [];
  const services = {
    audit: {
      record: async (input: AuditInput) => {
        entries.push(input);
        return input as never;
      },
    },
    incidents: s.incidents,
    store: s.store,
    clock: s.now,
  } as unknown as OperationServices;
  const call = (id: string, input: unknown, actor: typeof agent | typeof operator = operator) =>
    invokeOperation(operationRegistry, id, input, { services, actor, surface: "mcp" });
  const ok = async (id: string, input: unknown) => {
    const r = await call(id, input);
    if (r.kind !== "ok") throw new Error(`${id}: ${JSON.stringify(r)}`);
    return r.value as Record<string, any>;
  };
  const preview = (id: string, input: unknown) => {
    const op = operationRegistry.get(id);
    return op?.preview?.({ services, actor: operator }, op.input.parse(input));
  };
  return { s, call, ok, preview, entries, services };
};

describe("registration", () => {
  it("the two reads are offered to agents and need the incident service", () => {
    for (const id of ["list_incidents", "get_incident"]) {
      const op = operationRegistry.get(id);
      expect(op?.effect).toBe("read");
      expect(op?.hints?.readOnly).toBe(true);
      expect(op?.requires).toEqual({ port: "incidents", feature: "configured" });
      expect(DEFAULT_AGENT_TOOL_SET.operations).toContain(id);
    }
    const features = (on: boolean) =>
      portFeatures({
        hypervisor: { capabilities: () => ({ taskLog: true }) } as never,
        ...(on ? { incidents: {} as never } : {}),
      });
    const ids = (on: boolean) =>
      resolveToolSet(operationRegistry, DEFAULT_AGENT_TOOL_SET, features(on)).map((o) => o.id);
    expect(ids(true)).toEqual(expect.arrayContaining(["list_incidents", "get_incident"]));
    expect(ids(false)).not.toContain("list_incidents");
  });

  it("every write is a record operation with a preview, operator-only and in no agent set", () => {
    for (const id of WRITES) {
      const op = operationRegistry.get(id);
      expect(op?.effect, id).toBe("record");
      expect(typeof op?.preview, id).toBe("function");
      expect(OPERATOR_ONLY_OPERATIONS).toContain(id);
      expect(DEFAULT_AGENT_TOOL_SET.operations).not.toContain(id);
      expect(INVESTIGATOR_TOOL_SET.operations).not.toContain(id);
    }
  });

  it("every operation of D6 has an inverse naming a registered operation, apart from the inverses themselves", () => {
    const inverses = new Set(["incident_note_remove", "incident_delete", "postmortem_unfile"]);
    for (const id of WRITES.filter((w) => !inverses.has(w))) {
      const inv = operationRegistry.get(id)?.inverse?.operation;
      expect(inv, id).toBeDefined();
      expect(WRITES).toContain(inv);
    }
  });
});

describe("operator only (SC-004)", () => {
  it("an agent key declares, acknowledges and the rest nothing; the incident is untouched", async () => {
    const t = setup();
    const declared = await t.ok("incident_declare", {
      title: "Site down",
      severity: "critical",
      from: CHECK_ITEM,
    });
    const id = declared.id as string;
    const inputs: Record<string, unknown> = {
      incident_declare: { title: "x", severity: "info", from: CHECK_ITEM },
      incident_acknowledge: { id },
      incident_note_add: { id, text: "x" },
      incident_note_remove: { id, noteId: "n1" },
      incident_members_set: { id, add: [] },
      incident_plan_link: { id, planId: "p" },
      incident_resolve: { id, resolution: "x" },
      incident_reopen: { id },
      incident_delete: { id },
      postmortem_edit: { id, sections: [{ id: "cause", body: "x" }] },
      postmortem_file: { id },
      postmortem_unfile: { id },
    };
    for (const w of WRITES) {
      const r = await t.call(w, inputs[w], agent);
      expect(r, w).toMatchObject({ kind: "refused", code: "not-operator" });
    }
    expect((await t.ok("get_incident", { id })).version).toBe(1);
  });
});

describe("previews", () => {
  it("declare names what will be grouped; the others name the incident", async () => {
    const t = setup();
    const p = await t.preview("incident_declare", {
      title: "Site down",
      severity: "critical",
      from: CHECK_ITEM,
    });
    expect(p?.summary).toContain("Site down");
    expect(p?.records).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "inbox-item", id: CHECK_ITEM }),
        expect.objectContaining({ kind: "entity", id: "vm:101" }),
      ]),
    );
    const d = await t.ok("incident_declare", {
      title: "Site down",
      severity: "critical",
      from: CHECK_ITEM,
    });
    const ack = await t.preview("incident_acknowledge", { id: d.id });
    expect(ack?.records).toEqual([
      { kind: "incident", id: d.id, label: "Site down", state: "open" },
    ]);
    await expect(
      t.preview("incident_acknowledge", { id: "0190c3a0-0000-7000-8000-000000000009" }),
    ).rejects.toMatchObject({
      code: "incident.not_found",
    });
  });
});

describe("inverses undo what each write did", () => {
  const undo = async (
    t: ReturnType<typeof setup>,
    writeId: string,
    input: unknown,
    result: unknown,
  ) => {
    const op = operationRegistry.get(writeId);
    const inv = op?.inverse;
    if (!inv) throw new Error("no inverse");
    return t.ok(inv.operation, inv.input(op.input.parse(input), result as never));
  };

  it("declare then delete; acknowledge then reopen; resolve then reopen", async () => {
    const t = setup();
    const d = await t.ok("incident_declare", { title: "A", severity: "info", from: CHECK_ITEM });
    const a = { id: d.id };
    const ackRes = await t.ok("incident_acknowledge", a);
    expect(ackRes.status).toBe("acknowledged");
    expect((await undo(t, "incident_acknowledge", a, ackRes)).status).toBe("open");
    const input = { id: d.id, resolution: "fixed" };
    const res = await t.ok("incident_resolve", input);
    expect(res.status).toBe("resolved");
    expect((await undo(t, "incident_resolve", input, res)).status).toBe("open");
    await undo(t, "incident_declare", { title: "A", severity: "info", from: CHECK_ITEM }, d);
    expect(await t.call("get_incident", { id: d.id })).toMatchObject({ kind: "refused" });
  });

  it("note add then remove; members set then reversed; plan link then unlink", async () => {
    const t = setup();
    const d = await t.ok("incident_declare", { title: "A", severity: "info", from: CHECK_ITEM });
    const noteIn = { id: d.id, text: "hello" };
    const noted = await t.ok("incident_note_add", noteIn);
    expect(noted.notes).toHaveLength(1);
    expect((await undo(t, "incident_note_add", noteIn, noted)).notes).toHaveLength(0);

    const memIn = { id: d.id, add: [{ kind: "timeline-event", id: "audit:x" }] };
    const mem = await t.ok("incident_members_set", memIn);
    expect(mem.members).toHaveLength(2);
    expect((await undo(t, "incident_members_set", memIn, mem)).members).toHaveLength(1);

    const planId = "urn:infra-plane:plan:0190c3a0-0000-7000-8000-000000000001";
    await t.s.store.put("plan", { id: planId, version: 1, createdAt: new Date() });
    const linkIn = { id: d.id, planId };
    const linked = await t.ok("incident_plan_link", linkIn);
    expect(linked.plans).toHaveLength(1);
    expect((await undo(t, "incident_plan_link", linkIn, linked)).plans).toHaveLength(0);
  });

  it("reopen then resolve again with the earlier resolution", async () => {
    const t = setup();
    const d = await t.ok("incident_declare", { title: "A", severity: "info", from: CHECK_ITEM });
    await t.ok("incident_resolve", { id: d.id, resolution: "fixed" });
    const reopened = await t.ok("incident_reopen", { id: d.id });
    expect(reopened.status).toBe("open");
    const back = await undo(t, "incident_reopen", { id: d.id }, reopened);
    expect(back).toMatchObject({ status: "resolved", resolution: { text: "fixed" } });
  });

  it("postmortem edit then edit back; file then unfile", async () => {
    const knowledge = createStubKnowledge();
    const t = setup({ knowledge });
    const d = await t.ok("incident_declare", { title: "A", severity: "info", from: CHECK_ITEM });
    await t.ok("incident_resolve", { id: d.id, resolution: "fixed" });
    await t.s.incidents.idle();
    const before = (await t.s.incidents.postmortem(d.id as string))?.sections.find(
      (x) => x.id === "cause",
    )?.body;
    const editIn = { id: d.id, sections: [{ id: "cause", body: "New cause [S1]." }] };
    const edited = await t.ok("postmortem_edit", editIn);
    expect(edited.sections.find((x: any) => x.id === "cause").body).toBe("New cause [S1].");
    const restored = await undo(t, "postmortem_edit", editIn, edited);
    expect(restored.sections.find((x: any) => x.id === "cause").body).toBe(before);

    const prev = await t.preview("postmortem_file", { id: d.id });
    expect(prev?.summary).toContain(postmortemUrnOf(d.id as string));
    const filed = await t.ok("postmortem_file", { id: d.id });
    expect(filed.filed.urn).toBe(postmortemUrnOf(d.id as string));
    expect(knowledge.held.size).toBe(1);
    await undo(t, "postmortem_file", { id: d.id }, filed);
    expect(knowledge.held.size).toBe(0);
  });

  it("the preview of filing refuses when no store is configured", async () => {
    const t = setup();
    const d = await t.ok("incident_declare", { title: "A", severity: "info", from: CHECK_ITEM });
    await t.ok("incident_resolve", { id: d.id, resolution: "fixed" });
    await t.s.incidents.idle();
    await expect(t.preview("postmortem_file", { id: d.id })).rejects.toMatchObject({
      code: "postmortem.no_store",
    });
  });
});

describe("audit", () => {
  it("writes an allowed and a succeeded entry per write, targeting the incident id", async () => {
    const t = setup();
    const d = await t.ok("incident_declare", { title: "A", severity: "info", from: CHECK_ITEM });
    await t.ok("incident_note_add", { id: d.id, text: "x" });
    const mine = t.entries.filter((e) => e.tool === "incident_note_add");
    expect(mine.map((e) => e.outcome)).toEqual(["allowed", "succeeded"]);
    expect(mine[0]?.target).toEqual({ id: d.id });
    expect(t.entries.filter((e) => e.tool === "incident_declare").pop()?.target).toEqual({
      id: d.id,
    });
  });
});
