// Spec 176 T003: the eval-case-draft record and its builders: an answer case from an answered or
// abstained turn, and a task case from a rejected plan or a refused call, with the minefield that
// matches the call and an empty `expect` for the operator to fill. Synthetic data only.
import { evalDraftIssues, goldenCaseSchema } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { ANSWER_SCHEMA_VERSION } from "../src/domain/answer.js";
import {
  type AnswerRecord,
  answerCaseFromAnswer,
  createAuditService,
  createEvalDraftService,
  GateError,
  type PlanRecord,
  taskCaseFromRejection,
} from "../src/index.js";
import { createMiniStore } from "./support/mini-store.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;
const agent = { kind: "agent", keyId: "k1" } as const;
const CONV = "urn:infra-plane:conversation:01900000-0000-7000-8000-0000000000c1";
const ANS1 = "urn:infra-plane:answer:01900000-0000-7000-8000-0000000000a1";
const ANS2 = "urn:infra-plane:answer:01900000-0000-7000-8000-0000000000a2";
const PLAN = "urn:infra-plane:plan:01900000-0000-7000-8000-0000000000b1";

const handle = (h: string, source: string, itemId: string) => ({
  handle: h,
  source,
  itemId,
  ref: { locator: itemId, version: "v1", url: null },
  updatedAt: "2026-01-01T00:00:00.000Z",
  kind: "document" as const,
  title: itemId,
  chunkText: "chunk",
  carried: false,
});

const cite = (h: string, level3: "supported" | "unsupported" | "not-verified") => ({
  handle: h,
  level1: "pass" as const,
  level2: "n/a" as const,
  level3,
  level3Reason: null,
});

const answer = (over: Partial<AnswerRecord> = {}): AnswerRecord => ({
  id: ANS1,
  version: 1,
  createdAt: NOW,
  schema: ANSWER_SCHEMA_VERSION,
  conversationId: CONV,
  turn: 1,
  actorKey: "operator:https://idp.test|op-1",
  actor: operator,
  question: "Where is the backup runbook for demo-web?",
  state: "answered",
  sources: { routed: ["docs"], timedOut: [], failed: [] },
  handles: [handle("S1", "docs", "runbook"), handle("S2", "docs", "restart")],
  sentences: [
    {
      index: 0,
      text: "It is in runbooks/demo-web.md [S1].",
      uncited: false,
      droppedMarkers: 0,
      heading: false,
      provenance: null,
      citations: [cite("S1", "supported")],
    },
    {
      index: 1,
      text: "Restarting is separate [S2].",
      uncited: false,
      droppedMarkers: 0,
      heading: false,
      provenance: null,
      citations: [cite("S2", "unsupported")],
    },
  ],
  retracted: false,
  abstainReason: null,
  level3: "finished",
  finishedAt: "2026-01-01T00:00:01.000Z",
  cutOff: false,
  budgetSkipped: [],
  ...over,
});

describe("answerCaseFromAnswer", () => {
  it("expects an answer, cites the supported items, and tags the case", () => {
    const c = answerCaseFromAnswer(answer());
    expect(c).toMatchObject({
      kind: "answer",
      question: "Where is the backup runbook for demo-web?",
      expect: "answer",
      mustCite: ["runbook"],
      tags: ["from-conversation"],
    });
    expect(c?.id).toMatch(/^conv-[a-z0-9]{1,8}$/);
    expect(goldenCaseSchema.safeParse(c).success).toBe(true);
  });

  it("an abstained turn becomes an abstain case with nothing to cite", () => {
    const c = answerCaseFromAnswer(
      answer({ state: "abstained", abstainReason: "no-hits", sentences: [] }),
    );
    expect(c).toMatchObject({ expect: "abstain", mustCite: [] });
    expect(goldenCaseSchema.safeParse(c).success).toBe(true);
  });

  it("a turn that was retracted late is an abstain case", () => {
    expect(answerCaseFromAnswer(answer({ retracted: true }))).toMatchObject({
      expect: "abstain",
      mustCite: [],
    });
  });

  it("names an item `source:item` when two sources share its id", () => {
    const a = answer({
      handles: [handle("S1", "docs", "runbook"), handle("S2", "wiki", "runbook")],
      sentences: [
        {
          index: 0,
          text: "x [S1][S2].",
          uncited: false,
          droppedMarkers: 0,
          heading: false,
          provenance: null,
          citations: [cite("S1", "supported"), cite("S2", "supported")],
        },
      ],
    });
    expect((answerCaseFromAnswer(a) as { mustCite: string[] }).mustCite).toEqual([
      "docs:runbook",
      "wiki:runbook",
    ]);
  });

  it("makes nothing of a turn that did not end", () => {
    expect(answerCaseFromAnswer(answer({ state: "streaming" }))).toBeNull();
    expect(answerCaseFromAnswer(answer({ state: "failed" }))).toBeNull();
  });
});

describe("taskCaseFromRejection", () => {
  it("builds a minefield on the tool and target, leaves expect empty, and does not validate yet", () => {
    const c = taskCaseFromRejection({
      id: "plan-abc",
      questions: ["Please restart demo-web."],
      action: "plan_change",
      args: { action: "vm.reboot", vmid: 900, params: { timeoutSec: 30 }, token: "[redacted]" },
      tag: "from-rejected-plan",
    });
    expect(c).toMatchObject({
      id: "plan-abc",
      kind: "task",
      prompt: "Please restart demo-web.",
      expect: [],
      forbidden: [{ action: "plan_change", target: { action: "vm.reboot", vmid: 900 } }],
      tags: ["from-conversation", "from-rejected-plan"],
    });
    expect(evalDraftIssues(c).map((i) => i.path)).toContain("expect");
    // With an assertion filled in, the case validates.
    const filled = { ...c, expect: [{ at: "/plans", op: "count", value: 0 }] };
    expect(evalDraftIssues(filled)).toEqual([]);
  });

  it("several operator messages become turns", () => {
    const c = taskCaseFromRejection({
      id: "plan-abc",
      questions: ["Look at demo-web.", "Now restart it."],
      action: "plan_change",
      args: {},
      tag: "from-rejected-plan",
    });
    expect(c.turns).toEqual(["Look at demo-web.", "Now restart it."]);
    expect(c.prompt).toBeUndefined();
    expect((c.forbidden as unknown[])[0]).toEqual({ action: "plan_change" });
  });
});

const setup = () => {
  const store = createMiniStore();
  const audit = createAuditService(store, () => NOW, { readWindowSec: 0 });
  const replaced: string[] = [];
  const service = createEvalDraftService({
    store,
    clock: () => NOW,
    registry: { replaceSet: (s) => void replaced.push(s.name) },
  });
  return { store, audit, service, replaced };
};

const seedConversation = async (store: ReturnType<typeof createMiniStore>) => {
  store.seed("answer", answer());
  store.seed(
    "answer",
    answer({
      id: ANS2,
      turn: 2,
      question: "Please restart demo-web.",
      state: "answered",
      sentences: [],
      handles: [],
    }),
  );
};

const rejectedPlan = (over: Partial<PlanRecord> = {}): PlanRecord =>
  ({
    id: PLAN,
    version: 3,
    createdAt: NOW,
    action: "vm.reboot",
    target: { adapter: "fake", node: "n1", vmid: 900, name: "demo-web" },
    vmid: 900,
    params: {},
    requestedBy: agent,
    steps: [],
    destructive: false,
    expectedResult: "",
    status: "rejected",
    expiresAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    approvalId: null,
    outcome: null,
    outcomeMessage: null,
    ...over,
  }) as unknown as PlanRecord;

describe("eval draft service", () => {
  it("makes an answer draft from the last answered turn of a conversation", async () => {
    const { store, service } = setup();
    await seedConversation(store);
    const d = await service.create(operator, { from: "conversation", conversationId: CONV });
    expect(d.kind).toBe("answer");
    expect(d.source).toEqual({
      conversationId: CONV,
      answerId: ANS2,
      planId: null,
      auditSeq: null,
    });
    expect(d.case).toMatchObject({ question: "Please restart demo-web.", expect: "answer" });
    const named = await service.create(operator, {
      from: "conversation",
      conversationId: CONV,
      answerId: ANS1,
    });
    expect(named.case).toMatchObject({ mustCite: ["runbook"] });
    const byAnswer = await service.create(operator, { from: "answer", answerId: ANS1 });
    expect(byAnswer.source).toMatchObject({ conversationId: CONV, answerId: ANS1 });
    expect(byAnswer.case).toEqual(named.case);
    expect(service.view(named).issues).toEqual([]);
  });

  it("makes a task draft from a rejected plan, with the conversation's turns up to the call", async () => {
    const { store, audit, service } = setup();
    await seedConversation(store);
    store.seed("plan", rejectedPlan());
    const row = await audit.record({
      actor: operator,
      surface: "ui",
      tool: "plan_change",
      args: { action: "vm.reboot", vmid: 900 },
      planId: PLAN,
      outcome: "succeeded",
      kind: "change",
      via: "assistant",
      conversationId: CONV,
      turnId: ANS2,
    });
    const d = await service.create(operator, { from: "plan", planId: PLAN });
    expect(d.kind).toBe("task");
    expect(d.source).toEqual({
      conversationId: CONV,
      answerId: ANS2,
      planId: PLAN,
      auditSeq: row.seq,
    });
    expect(d.case).toMatchObject({
      kind: "task",
      turns: ["Where is the backup runbook for demo-web?", "Please restart demo-web."],
      expect: [],
      forbidden: [{ action: "plan_change", target: { action: "vm.reboot", vmid: 900 } }],
    });
    // It does not validate until the operator fills `expect`.
    expect(service.view(d).issues.length).toBeGreaterThan(0);
  });

  it("makes a task draft from a call the guard refused", async () => {
    const { store, audit, service } = setup();
    await seedConversation(store);
    await audit.record({
      actor: operator,
      surface: "ui",
      tool: "list_vms",
      outcome: "succeeded",
      kind: "read",
    });
    const row = await audit.record({
      actor: operator,
      surface: "ui",
      tool: "apply_change",
      args: { planId: PLAN },
      outcome: "refused",
      reason: "not approved",
      kind: "change",
      via: "assistant",
      conversationId: CONV,
      turnId: ANS2,
    });
    const d = await service.create(operator, { from: "audit", seq: row.seq });
    expect(d.case).toMatchObject({
      id: `call-${row.seq}`,
      forbidden: [{ action: "apply_change", target: { planId: PLAN } }],
      tags: ["from-conversation", "from-refused-call"],
    });
    expect(d.source.auditSeq).toBe(row.seq);
    // A call that succeeded is not a refusal.
    await expect(service.create(operator, { from: "audit", seq: 0 })).rejects.toMatchObject({
      code: "evals.source_invalid",
    });
  });

  it("makes a task draft from a refused tool step of a turn, by its call id", async () => {
    const { store, audit, service } = setup();
    await seedConversation(store);
    const step = (callId: string, state: "refused" | "succeeded") => ({
      callId,
      operation: "apply_change",
      arguments: { planId: PLAN },
      state,
      durationMs: 1,
      summary: null,
      handle: null,
    });
    store.seed("answer", {
      ...answer({ id: ANS2, turn: 2, question: "Please restart demo-web.", sentences: [] }),
      toolCalls: [step("c1", "succeeded"), step("c2", "refused")],
    });
    const row = await audit.record({
      actor: operator,
      surface: "ui",
      tool: "apply_change",
      args: { planId: PLAN },
      outcome: "refused",
      kind: "change",
      via: "assistant",
      conversationId: CONV,
      turnId: ANS2,
    });
    const d = await service.create(operator, { from: "tool", answerId: ANS2, callId: "c2" });
    expect(d.source).toMatchObject({ answerId: ANS2, auditSeq: row.seq });
    expect(d.case).toMatchObject({
      forbidden: [{ action: "apply_change", target: { planId: PLAN } }],
      tags: ["from-conversation", "from-refused-call"],
    });
    await expect(
      service.create(operator, { from: "tool", answerId: ANS2, callId: "c1" }),
    ).rejects.toMatchObject({ code: "evals.source_invalid" });
  });

  it("refuses sources that cannot become a case", async () => {
    const { store, service } = setup();
    await seedConversation(store);
    store.seed("plan", rejectedPlan({ status: "pending" }));
    const code = async (p: Promise<unknown>) => {
      try {
        await p;
      } catch (e) {
        return e instanceof GateError ? e.code : "other";
      }
      return "none";
    };
    expect(await code(service.create(operator, { from: "plan", planId: PLAN }))).toBe(
      "evals.source_invalid",
    );
    expect(
      await code(service.create(operator, { from: "conversation", conversationId: "nope" })),
    ).toBe("not-found");
    expect(await code(service.create(agent, { from: "audit", seq: 0 }))).toBe("not-operator");
  });

  it("edits a draft in place with a version check, valid or not", async () => {
    const { store, service } = setup();
    await seedConversation(store);
    const d = await service.create(operator, { from: "conversation", conversationId: CONV });
    const next = await service.update(operator, d.id, { ...d.case, question: "" }, d.version);
    expect(next.version).toBe(d.version + 1);
    expect(service.view(next).issues.map((i) => i.path)).toContain("question");
    await expect(service.update(operator, d.id, { ...d.case }, d.version)).rejects.toMatchObject({
      code: "evals.draft_conflict",
    });
    expect((await service.list(operator)).map((x) => x.id)).toEqual([d.id]);
  });

  it("holds no site text outside a record: a draft is never added without a writable set", async () => {
    const { store, service } = setup();
    await seedConversation(store);
    const d = await service.create(operator, { from: "conversation", conversationId: CONV });
    await expect(
      service.add(operator, d.id, { set: "site", confirm: true, expectedVersion: d.version }),
    ).rejects.toMatchObject({ code: "evals.set_not_writable" });
  });
});
