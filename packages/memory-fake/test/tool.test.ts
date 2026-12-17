// The memory_propose tool (spec 179 D4): files a pending note with provenance from the turn, never
// accepts, is offered only when memory is configured, and keeps no note body in the audit rows.
import {
  type Actor,
  createAuditService,
  createMemoryService,
  createTurnGuard,
  type GuardPort,
  invokeOperation,
  type OperationServices,
  operationRegistry,
  portFeatures,
  resolveToolSet,
  toolSets,
} from "@infra-plane/core";
import { createMiniStore } from "@infra-plane/core/test/support";
import { describe, expect, it } from "vitest";
import { createFakeMemory } from "../src/index.js";

const operator = {
  kind: "operator",
  id: "ada",
  issuer: "example",
  subject: "ada",
} as unknown as Actor;
const T0 = new Date("2026-12-17T10:00:00.000Z");

const guard: GuardPort = {
  check: async (req) => {
    const decision = req.text.includes("BLOCK")
      ? "block"
      : req.text.includes("FLAG")
        ? "flag"
        : "pass";
    return {
      decision,
      reasons: decision === "pass" ? [] : [{ code: "instruction-in-data", message: "x" }],
      spans: [],
      adapter: "test",
      ms: 0,
    };
  },
};

const setup = () => {
  const store = createMiniStore();
  const audit = createAuditService(store, () => T0);
  const port = createFakeMemory();
  const memory = createMemoryService({ port, clock: () => T0, ttlDays: 180, audit, guard });
  const services = { store, audit, clock: () => T0, memory } as unknown as OperationServices;
  return { store, audit, port, services };
};

const propose = (
  services: OperationServices,
  args: unknown,
  extra: { turn?: ReturnType<typeof createTurnGuard>; actor?: Actor } = {},
) =>
  invokeOperation(operationRegistry, "memory_propose", args, {
    services,
    actor: extra.actor ?? operator,
    surface: "ui",
    via: "assistant",
    conversationId: "urn:infra-plane:conversation:c1",
    turnId: "urn:infra-plane:answer:t1",
    ...(extra.turn ? { turn: extra.turn } : {}),
  });

describe("memory_propose", () => {
  it("is a direct record operation in the record group, never accepting anything", () => {
    const op = operationRegistry.get("memory_propose");
    expect(op?.effect).toBe("record");
    expect(op?.direct).toBe(true);
  });

  it("files a pending note citing the conversation, the turn and the turn's audit rows", async () => {
    const { services, port } = setup();
    const out = await propose(services, {
      title: "Share",
      body: "read-only on purpose",
      tags: ["nas"],
    });
    expect(out.kind).toBe("ok");
    if (out.kind !== "ok") return;
    expect(out.value).toMatchObject({
      state: "pending",
      review: "clean",
      tainted: false,
      version: 1,
    });
    const note = await port.get(out.value.id as string);
    expect(note?.state).toBe("pending");
    expect(note?.provenance).toMatchObject({
      proposer: { kind: "assistant", id: "assistant" },
      conversationId: "urn:infra-plane:conversation:c1",
      turnId: "urn:infra-plane:answer:t1",
      tainted: false,
    });
    expect(note?.provenance.auditSeqs.length).toBeGreaterThan(0);
    expect(await port.search("read-only", 5)).toEqual([]);
  });

  it("marks the note tainted when the turn was, and files a blocked text as pending", async () => {
    const { services, port } = setup();
    const turn = createTurnGuard(guard);
    await turn.screen({
      stage: "tool_result",
      text: "FLAG planted",
      origin: { kind: "tool", id: "ext.x" },
    });
    const a = await propose(services, { title: "A", body: "plain text" }, { turn });
    expect(a.kind === "ok" && a.value).toMatchObject({ review: "needs-review", tainted: true });
    const b = await propose(services, { title: "B", body: "BLOCK me" });
    expect(b.kind === "ok" && b.value).toMatchObject({ review: "blocked", state: "pending" });
    if (b.kind === "ok") expect((await port.get(b.value.id as string))?.state).toBe("pending");
  });

  it("an agent proposes as an agent", async () => {
    const { services, port } = setup();
    const out = await invokeOperation(
      operationRegistry,
      "memory_propose",
      { title: "From agent", body: "a fact" },
      {
        services,
        actor: { kind: "agent", keyId: "k1", keyName: "k" } as unknown as Actor,
        surface: "mcp",
        caller: { keyId: "k1", keyName: "k" },
      },
    );
    expect(out.kind).toBe("ok");
    if (out.kind === "ok") {
      expect((await port.get(out.value.id as string))?.provenance.proposer).toEqual({
        kind: "agent",
        id: "k1",
      });
    }
  });

  it("keeps the body and the title out of every audit row", async () => {
    const { services, store } = setup();
    await propose(services, { title: "TITLE-SECRET", body: "BODY-SECRET text", tags: ["t"] });
    const rows = (await store.query("audit", {}, { limit: 50 })).items;
    expect(rows.length).toBeGreaterThanOrEqual(2);
    const text = JSON.stringify(rows);
    expect(text).not.toContain("BODY-SECRET");
    expect(text).not.toContain("TITLE-SECRET");
    expect(text).toContain("bodyChars");
    expect(text).toContain("noteId");
  });

  it("refuses invalid input", async () => {
    const { services } = setup();
    expect((await propose(services, { title: "", body: "x" })).kind).toBe("invalid");
    expect((await propose(services, { title: "t", body: "x".repeat(2001) })).kind).toBe("invalid");
  });

  it("is offered only when memory is configured (SC5)", () => {
    const base = { hypervisor: { capabilities: () => ({}) } } as never;
    const set = toolSets.get("agent.default");
    expect(set?.operations).toContain("memory_propose");
    const offOps = resolveToolSet(operationRegistry, set as never, portFeatures(base)).map(
      (o) => o.id,
    );
    expect(offOps).not.toContain("memory_propose");
    const { services } = setup();
    const onOps = resolveToolSet(
      operationRegistry,
      set as never,
      portFeatures({ ...(base as object), memory: services.memory } as never),
    ).map((o) => o.id);
    expect(onOps).toContain("memory_propose");
  });
});
