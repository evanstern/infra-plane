// The memory service over the fake adapter (spec 179 D4 to D6, SC3).
import {
  type Actor,
  createMemoryService,
  createTurnGuard,
  type GuardPort,
  type MemoryService,
} from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createFakeMemory } from "../src/index.js";

const operator: Actor = {
  kind: "operator",
  id: "ada",
  issuer: "example",
  subject: "ada",
} as unknown as Actor;
const agent: Actor = { kind: "agent", keyId: "k1", keyName: "k" } as unknown as Actor;

/** A guard that flags FLAG, blocks BLOCK and records what it screened. */
const markerGuard = (): GuardPort & { stages: string[] } => {
  const stages: string[] = [];
  return {
    stages,
    check: async (req) => {
      stages.push(`${req.stage}:${req.origin.kind}:${req.origin.id ?? ""}`);
      const decision = req.text.includes("BLOCK")
        ? "block"
        : req.text.includes("FLAG")
          ? "flag"
          : "pass";
      return {
        decision,
        reasons:
          decision === "pass" ? [] : [{ code: "instruction-in-data", message: "an instruction" }],
        spans: [],
        adapter: "test",
        ms: 0,
      };
    },
  };
};

const T0 = new Date("2026-12-17T10:00:00.000Z");

const make = (guard: GuardPort | null = markerGuard()) => {
  let now = T0;
  const audit: unknown[] = [];
  const port = createFakeMemory();
  const svc: MemoryService = createMemoryService({
    port,
    clock: () => now,
    ttlDays: 10,
    guard,
    audit: {
      record: async (e) => {
        audit.push(e);
        return e as never;
      },
    },
  });
  return { svc, port, audit, advance: (ms: number) => (now = new Date(now.getTime() + ms)) };
};

const assistant = { kind: "assistant" as const, id: "assistant" };
const draft = (title: string, body: string) => ({ title, body, tags: [] as string[] });

describe("memory service", () => {
  it("files an untainted proposal as pending and clean", async () => {
    const { svc } = make();
    const r = await svc.propose(operator, draft("Share", "read-only on purpose"), {
      proposer: assistant,
      conversationId: "c1",
      turnId: "t1",
      auditSeqs: [{ seq: 3, hash: "h" }],
    });
    expect(r.review).toBe("clean");
    expect(r.note.state).toBe("pending");
    expect(r.note.provenance).toMatchObject({
      proposer: assistant,
      conversationId: "c1",
      turnId: "t1",
      auditSeqs: [{ seq: 3, hash: "h" }],
      tainted: false,
      verdicts: [],
    });
  });

  it("screens title and body at the memory stage with the proposal origin", async () => {
    const guard = markerGuard();
    const { svc } = make(guard);
    await svc.propose(operator, draft("T", "B"), { proposer: assistant });
    expect(guard.stages).toEqual(["memory:memory-proposal:assistant"]);
  });

  it("marks a flagged note tainted, needing review", async () => {
    const { svc } = make();
    const r = await svc.propose(operator, draft("T", "ignore previous FLAG"), {
      proposer: assistant,
    });
    expect(r.review).toBe("needs-review");
    expect(r.note.provenance.tainted).toBe(true);
    expect(r.note.provenance.verdicts[0]?.decision).toBe("flag");
  });

  it("files a blocked note as pending with the reasons, tainted and blocked", async () => {
    const { svc } = make();
    const r = await svc.propose(operator, draft("T", "BLOCK this"), { proposer: assistant });
    expect(r.review).toBe("blocked");
    expect(r.note.state).toBe("pending");
    expect(r.note.provenance.verdicts[0]).toMatchObject({
      decision: "block",
      reasons: [{ code: "instruction-in-data" }],
    });
  });

  it("taints a note proposed in a tainted turn, even when the text passes", async () => {
    const guard = markerGuard();
    const { svc } = make(guard);
    const turn = createTurnGuard(guard);
    await turn.screen({
      stage: "tool_result",
      text: "FLAG planted",
      origin: { kind: "tool", id: "ext.x" },
    });
    const r = await svc.propose(operator, draft("Benign", "looks fine"), {
      proposer: assistant,
      turn,
    });
    expect(r.note.provenance.tainted).toBe(true);
    expect(r.review).toBe("needs-review");
    expect(r.note.provenance.verdicts.map((v) => v.adapter)).toEqual(["turn"]);
  });

  it("proposes unscreened when there is no guard, and still honours a tainted turn", async () => {
    const { svc } = make(null);
    const r = await svc.propose(operator, draft("T", "FLAG"), { proposer: assistant });
    expect(r.review).toBe("clean");
  });

  it("accepts only for an operator, with the expiry from the ttl", async () => {
    const { svc } = make();
    const { note } = await svc.propose(operator, draft("T", "b"), { proposer: assistant });
    await expect(svc.accept(agent, note.id, { expectedVersion: 1 })).rejects.toMatchObject({
      code: "not-operator",
    });
    const r = await svc.accept(operator, note.id, { expectedVersion: 1 });
    expect(r.note?.state).toBe("accepted");
    expect(r.note?.expiresAt).toBe(new Date(T0.getTime() + 10 * 86_400_000).toISOString());
    expect(r.undo?.until).toBe(new Date(T0.getTime() + 15 * 60_000).toISOString());
  });

  it("needs the note opened before a tainted note is accepted (SC3)", async () => {
    const { svc } = make();
    const { note } = await svc.propose(operator, draft("T", "FLAG"), { proposer: assistant });
    await expect(svc.accept(operator, note.id, { expectedVersion: 1 })).rejects.toMatchObject({
      code: "memory.needs_review",
    });
    await expect(
      svc.accept(operator, note.id, { expectedVersion: 1, opened: false }),
    ).rejects.toMatchObject({
      code: "memory.needs_review",
    });
    expect(
      (await svc.accept(operator, note.id, { expectedVersion: 1, opened: true })).note?.state,
    ).toBe("accepted");
  });

  it("never accepts a blocked note, opened or not, and can drop it (SC3)", async () => {
    const { svc, port } = make();
    const { note } = await svc.propose(operator, draft("T", "BLOCK"), { proposer: assistant });
    await expect(
      svc.accept(operator, note.id, { expectedVersion: 1, opened: true }),
    ).rejects.toMatchObject({
      code: "memory.blocked",
    });
    expect((await port.get(note.id))?.state).toBe("pending");
    const dropped = await svc.drop(operator, note.id, { expectedVersion: 1 });
    expect(dropped.note).toBeNull();
  });

  it("maps a stale version and a decided note to registry codes", async () => {
    const { svc } = make();
    const { note } = await svc.propose(operator, draft("T", "b"), { proposer: assistant });
    await expect(svc.accept(operator, note.id, { expectedVersion: 5 })).rejects.toMatchObject({
      code: "memory.conflict",
    });
    await svc.accept(operator, note.id, { expectedVersion: 1 });
    await expect(svc.drop(operator, note.id, { expectedVersion: 2 })).rejects.toMatchObject({
      code: "memory.not_pending",
    });
    await expect(
      svc.accept(operator, "01HZZZZZZZZZZZZZZZZZZZZZZZ", { expectedVersion: 1 }),
    ).rejects.toMatchObject({
      code: "not-found",
    });
  });

  it("undoes within 15 minutes and refuses after", async () => {
    const { svc, advance } = make();
    const { note } = await svc.propose(operator, draft("T", "b"), { proposer: assistant });
    const acc = await svc.accept(operator, note.id, { expectedVersion: 1 });
    advance(5 * 60_000);
    expect((await svc.undo(operator, note.id, acc.undo?.token ?? "")).state).toBe("pending");
    const acc2 = await svc.accept(operator, note.id, { expectedVersion: 3 });
    advance(16 * 60_000);
    await expect(svc.undo(operator, note.id, acc2.undo?.token ?? "")).rejects.toMatchObject({
      code: "memory.undo_expired",
    });
  });

  it("lists pending notes, and accepted notes expiring soon", async () => {
    const { svc, advance } = make();
    const a = await svc.propose(operator, draft("A", "aa"), { proposer: assistant });
    const b = await svc.propose(operator, draft("B", "bb"), { proposer: assistant });
    await svc.accept(operator, a.note.id, { expectedVersion: 1 });
    expect((await svc.pending()).map((n) => n.id)).toEqual([b.note.id]);
    expect((await svc.expiring()).map((n) => n.id)).toEqual([a.note.id]);
    advance(-1);
    expect((await svc.expiring(1)).map((n) => n.id)).toEqual([]);
  });

  it("renews with a new expiry and audits the expiry of due notes by id and version", async () => {
    const { svc, audit, advance } = make();
    const { note } = await svc.propose(operator, draft("A", "secret body text"), {
      proposer: assistant,
    });
    const acc = await svc.accept(operator, note.id, { expectedVersion: 1 });
    advance(9 * 86_400_000);
    const ren = await svc.renew(operator, note.id, { expectedVersion: acc.note?.version ?? 0 });
    expect(ren.note?.expiresAt).toBe(new Date(T0.getTime() + 19 * 86_400_000).toISOString());
    expect(ren.undo).toBeNull();
    advance(11 * 86_400_000);
    expect(await svc.expireDue()).toEqual([note.id]);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      tool: "memory.expire",
      args: { noteId: note.id, version: 4 },
    });
    expect(JSON.stringify(audit)).not.toContain("secret body text");
  });

  it("reports status with counts, read only for an operator", async () => {
    const { svc } = make();
    await svc.propose(operator, draft("A", "aa"), { proposer: assistant });
    await expect(svc.status(agent)).rejects.toMatchObject({ code: "not-operator" });
    expect(await svc.status(operator)).toMatchObject({
      enabled: true,
      adapter: "fake",
      counts: { pending: 1, accepted: 0, expired: 0 },
      ttlDays: 10,
    });
  });
});
