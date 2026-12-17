// Spec 072 T006: capture from a conversation in the core: ownership, the open confirmation, the
// 15-minute Undo window, the settled link, and old confirmation records that carry no entry.
import type { CaptureDraft } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createAuditService } from "../src/app/audit-service.js";
import { operationRegistry } from "../src/app/operations/index.js";
import type { OperationServices } from "../src/app/operations/types.js";
import { createQaCapture } from "../src/app/qa-capture.js";
import { createQaConfirmations } from "../src/app/qa-confirmations.js";
import { answerRecordSchema, confirmationRecordSchema } from "../src/domain/answer.js";
import { agent, ask, makeQa, operator, otherOperator, readAnswer } from "./support/qa-harness.js";
import { createStubForge, createStubKnowledge } from "./support/stub-knowledge.js";

const draft: CaptureDraft = {
  kind: "lesson",
  title: "Restore time",
  body: "Ten minutes.",
  tags: [],
  sources: [],
};

const setup = async () => {
  const h = makeQa();
  const knowledge = createStubKnowledge();
  const forge = createStubForge({ "example/infra@main:runbooks/a.md": "# A\n" });
  let now = new Date();
  const services = {
    store: h.store,
    audit: createAuditService(h.store, () => now),
    clock: () => now,
    knowledgeStore: knowledge,
    forgeChange: { port: forge, repos: ["example/infra"] },
  } as unknown as OperationServices;
  const opts = {
    store: h.store,
    registry: operationRegistry,
    services: () => services,
    clock: () => now,
  };
  const capture = createQaCapture({ ...opts, llm: h.llm });
  const confirmations = createQaConfirmations(opts);
  const out = await ask(h, "how long does a restore take?");
  return { h, knowledge, forge, capture, confirmations, out, setNow: (d: Date) => (now = d) };
};

describe("options", () => {
  it("is operator only and lists the configured kinds", async () => {
    const t = await setup();
    expect(t.capture.options(operator)).toEqual({
      kinds: ["lesson", "decision", "runbook"],
      repos: ["example/infra"],
    });
    expect(() => t.capture.options(agent)).toThrow(/only an operator/);
  });
});

describe("submit", () => {
  it("is refused to an operator who did not ask, and to an unknown conversation", async () => {
    const t = await setup();
    const id = t.out.claim.conversation.id;
    await expect(t.capture.submit(otherOperator, id, { draft })).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(
      t.capture.submit(operator, "urn:infra-plane:conversation:missing", { draft }),
    ).rejects.toMatchObject({ code: "not-found" });
  });

  it("holds one open confirmation at a time and allows another once it is settled", async () => {
    const t = await setup();
    const id = t.out.claim.conversation.id;
    const first = await t.capture.submit(operator, id, { draft });
    await expect(t.capture.submit(operator, id, { draft })).rejects.toMatchObject({
      code: "not-pending",
    });
    await t.confirmations.cancel(operator, first.answerId, first.confirmation.id);
    const second = await t.capture.submit(operator, id, { draft });
    expect(second.confirmation.id).not.toBe(first.confirmation.id);
  });

  it("refuses a kind that is not configured", async () => {
    const t = await setup();
    const bare = createQaCapture({
      store: t.h.store,
      registry: operationRegistry,
      services: () => ({ store: t.h.store }) as unknown as OperationServices,
      llm: null,
      clock: () => new Date(),
    });
    await expect(
      bare.submit(operator, t.out.claim.conversation.id, { draft }),
    ).rejects.toMatchObject({ code: "bad-input" });
    await expect(
      bare.draft(operator, t.out.claim.conversation.id, { kind: "lesson" }),
    ).rejects.toMatchObject({ code: "bad-input" });
  });
});

describe("confirm and Undo", () => {
  it("writes on confirm, links the URN, and refuses Undo after 15 minutes", async () => {
    const t = await setup();
    const id = t.out.claim.conversation.id;
    const sub = await t.capture.submit(operator, id, { draft });
    expect(sub.confirmation.entry?.title).toBe("Restore time");
    expect(t.knowledge.held.size).toBe(0);
    const done = await t.confirmations.confirm(operator, sub.answerId, sub.confirmation.id);
    expect(done).toMatchObject({ state: "confirmed", canUndo: true });
    expect(done.link?.href).toMatch(/^urn:infra-plane:lesson:/);
    expect(t.knowledge.held.size).toBe(1);
    const until = Date.parse(done.undoUntil ?? "");
    t.setNow(new Date(until + 1000));
    await expect(
      t.confirmations.undo(operator, sub.answerId, sub.confirmation.id),
    ).rejects.toMatchObject({ code: "expired" });
    expect(t.knowledge.held.size).toBe(1);
  });

  it("undoes within the window", async () => {
    const t = await setup();
    const sub = await t.capture.submit(operator, t.out.claim.conversation.id, { draft });
    await t.confirmations.confirm(operator, sub.answerId, sub.confirmation.id);
    const undone = await t.confirmations.undo(operator, sub.answerId, sub.confirmation.id);
    expect(undone.state).toBe("undone");
    expect(t.knowledge.held.size).toBe(0);
  });

  it("opens a draft pull request and links it, with no Undo", async () => {
    const t = await setup();
    const sub = await t.capture.submit(operator, t.out.claim.conversation.id, {
      draft: {
        kind: "runbook",
        repo: "example/infra",
        base: "main",
        path: "runbooks/a.md",
        title: "Note",
        body: "Why",
        content: "# A\n\nMore.\n",
        current: "# A\n",
      },
    });
    expect(sub.confirmation.diff?.lines.some((l) => l.sign === "+")).toBe(true);
    const done = await t.confirmations.confirm(operator, sub.answerId, sub.confirmation.id);
    expect(done).toMatchObject({ state: "confirmed", canUndo: false });
    expect(done.link).toEqual({
      href: "https://forge.example.internal/example/infra/pull/1",
      label: "Pull request #1",
    });
    expect(t.forge.opened[0]?.draft).toBe(true);
  });
});

describe("research", () => {
  it("is refused for an answer that did not abstain", async () => {
    const t = await setup();
    await expect(t.capture.openResearch(operator, t.out.claim.answer.id)).rejects.toMatchObject({
      code: "bad-input",
    });
  });
});

describe("records written before spec 072", () => {
  it("parse without entry, diff, note or undoUntil", async () => {
    const t = await setup();
    const sub = await t.capture.submit(operator, t.out.claim.conversation.id, { draft });
    const rec = await readAnswer(t.h, sub.answerId);
    const { entry, diff, note, undoUntil, ...old } = rec.confirmation ?? ({} as never);
    expect(confirmationRecordSchema.safeParse(old).success).toBe(true);
    expect(answerRecordSchema.safeParse({ ...rec, confirmation: old }).success).toBe(true);
  });
});

describe("the guard's memory stage on a proposal (spec 173)", () => {
  const guardOf = (decision: "block" | "flag") => ({
    check: async () => ({
      decision,
      reasons: [{ code: "instruction-in-data", message: "The text gives orders." }],
      spans: [],
      adapter: "marker",
      ms: 0,
    }),
  });

  it("a block refuses the proposal and nothing is put on the answer", async () => {
    const t = await setup();
    const capture = createQaCapture({
      store: t.h.store,
      registry: operationRegistry,
      services: () =>
        ({
          store: t.h.store,
          audit: createAuditService(t.h.store, () => new Date()),
          clock: () => new Date(),
          knowledgeStore: t.knowledge,
        }) as unknown as OperationServices,
      clock: () => new Date(),
      llm: t.h.llm,
      guard: guardOf("block"),
    });
    await expect(capture.submit(operator, t.out.claim.conversation.id, { draft })).rejects.toThrow(
      /The guard held this proposal back/,
    );
    expect((await readAnswer(t.h, t.out.claim.answer.id)).confirmation).toBeUndefined();
  });

  it("a flag still files the proposal for confirmation, with a note", async () => {
    const t = await setup();
    const capture = createQaCapture({
      store: t.h.store,
      registry: operationRegistry,
      services: () =>
        ({
          store: t.h.store,
          audit: createAuditService(t.h.store, () => new Date()),
          clock: () => new Date(),
          knowledgeStore: t.knowledge,
        }) as unknown as OperationServices,
      clock: () => new Date(),
      llm: t.h.llm,
      guard: guardOf("flag"),
    });
    const out = await capture.submit(operator, t.out.claim.conversation.id, { draft });
    expect(out.confirmation.note).toContain("The guard flagged this text");
    expect(out.confirmation.state).toBe("pending");
  });
});
