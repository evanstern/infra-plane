// TASK-53 T004: the knowledge-capture operations (spec 072): preview, confirmation shape, inverse,
// operator-only, audit with the conversation id and the created URN or pull request URL.
import { diffPayloadSchema } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createAuditService } from "../src/app/audit-service.js";
import { createInboxService } from "../src/app/inbox/service.js";
import { operationRegistry } from "../src/app/operations/index.js";
import { invokeOperation } from "../src/app/operations/invoke.js";
import {
  CHAT_BASE_TOOL_SET,
  DEFAULT_AGENT_TOOL_SET,
  INVESTIGATOR_TOOL_SET,
  OPERATOR_ONLY_OPERATIONS,
} from "../src/app/operations/tool-sets.js";
import type { OperationServices } from "../src/app/operations/types.js";
import type { AuditEntry } from "../src/domain/audit.js";
import { knowledgeRecordSchema, knowledgeTypeOfUrn } from "../src/domain/knowledge.js";
import { agent, operator } from "./support/harness.js";
import { ago, backupState, HOUR, NOW } from "./support/inbox-fixtures.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubForge, createStubKnowledge } from "./support/stub-knowledge.js";

const CONVERSATION = "urn:infra-plane:conversation:0190c3a0-0000-7000-8000-000000000001";
const lessonInput = {
  conversationId: CONVERSATION,
  title: "Restart the relay after a certificate renewal",
  body: "The relay keeps the old certificate until it restarts. [S1: Relay notes](source:docs/relay.md)",
  tags: ["relay"],
  sources: [{ ref: "source:docs/relay.md", title: "Relay notes" }],
};
const decisionInput = {
  ...lessonInput,
  title: "Pin the image digest",
  context: "Two ways to publish.",
  options: ["Floating tag", "Pinned digest"],
  choice: "Pinned digest",
  reasons: ["Reproducible"],
};

const setup = (over: { knowledge?: boolean; readOnly?: boolean; forge?: boolean } = {}) => {
  const store = createMiniStore();
  const clock = () => NOW;
  const knowledge = createStubKnowledge(over.readOnly ? { readOnly: true } : {});
  const forge = createStubForge({
    "example/runbooks@main:docs/relay.md": "# Relay\n\n1. Check the log.\n2. Restart.\n",
  });
  const inbox = createInboxService({
    hypervisorLabel: "Test hypervisor",
    store,
    clock,
    backups: { state: () => backupState([]), refreshNow: async () => undefined },
    inventory: { snapshot: () => ({ nodes: [], vms: [], confirmedAt: ago(HOUR), stale: false }) },
  });
  const services = {
    store,
    audit: createAuditService(store, clock),
    clock,
    inbox,
    ...(over.knowledge === false ? {} : { knowledgeStore: knowledge }),
    ...(over.forge === false ? {} : { forgeChange: { port: forge, repos: ["example/runbooks"] } }),
  } as unknown as OperationServices;
  const call = (id: string, input: unknown, actor = operator) =>
    invokeOperation(operationRegistry, id, input, {
      services,
      actor,
      surface: "ui",
      via: "assistant",
      conversationId: CONVERSATION,
    });
  const audits = async (): Promise<AuditEntry[]> =>
    (await store.query<AuditEntry>("audit", {}, { limit: 100 })).items.sort(
      (a, b) => a.seq - b.seq,
    );
  const op = (id: string) => {
    const o = operationRegistry.get(id);
    if (!o) throw new Error(`no operation ${id}`);
    return o;
  };
  const ctx = { services, actor: operator };
  return { call, audits, knowledge, forge, store, op, ctx };
};

const KNOWLEDGE_OPS = [
  "knowledge_capture_lesson",
  "knowledge_capture_decision",
  "knowledge_undo_capture",
  "forge_open_runbook_change",
  "inbox_open_research",
];

describe("registration", () => {
  it("are record operations, operator-only, and in no agent or chat tool set", () => {
    for (const id of KNOWLEDGE_OPS) {
      const op = operationRegistry.get(id);
      expect(op?.effect).toBe("record");
      expect(op?.preview).toBeTypeOf("function");
      expect(OPERATOR_ONLY_OPERATIONS).toContain(id);
      for (const set of [DEFAULT_AGENT_TOOL_SET, INVESTIGATOR_TOOL_SET, CHAT_BASE_TOOL_SET]) {
        expect(set.operations).not.toContain(id);
      }
    }
  });

  it("only the lesson and decision captures declare an inverse, and it is a registered delete", () => {
    for (const id of KNOWLEDGE_OPS) {
      const inverse = operationRegistry.get(id)?.inverse;
      if (id === "knowledge_capture_lesson" || id === "knowledge_capture_decision") {
        expect(inverse?.operation).toBe("knowledge_undo_capture");
        expect(operationRegistry.get(inverse?.operation ?? "")).toBeDefined();
      } else expect(inverse).toBeUndefined();
    }
  });
});

describe("knowledge_capture_lesson and _decision", () => {
  it("preview shows the exact entry and writes nothing", async () => {
    const t = setup();
    const p = await t.op("knowledge_capture_lesson").preview?.(t.ctx, lessonInput);
    expect(p?.entry).toEqual({
      type: "lesson",
      title: lessonInput.title,
      body: lessonInput.body,
      tags: ["relay"],
      sources: lessonInput.sources,
    });
    expect(p?.summary).toContain("stub-knowledge");
    expect(p?.records).toEqual([
      { kind: "lesson", id: "new", label: lessonInput.title, state: "new" },
    ]);
    expect(t.knowledge.held.size).toBe(0);
    const d = await t.op("knowledge_capture_decision").preview?.(t.ctx, decisionInput);
    expect(d?.entry).toMatchObject({ type: "decision", choice: "Pinned digest" });
  });

  it("writes a lesson, audits the conversation id and the new URN, and Undo deletes it", async () => {
    const t = setup();
    const out = await t.call("knowledge_capture_lesson", lessonInput);
    expect(out.kind).toBe("ok");
    if (out.kind !== "ok") return;
    const urn = out.value.urn as string;
    expect(knowledgeTypeOfUrn(urn)).toBe("lesson");
    const stored = t.knowledge.held.get(urn);
    expect(knowledgeRecordSchema.parse(stored)).toMatchObject({
      type: "lesson",
      conversationId: CONVERSATION,
      createdBy: "operator:https://idp.test|op-1",
      createdAt: NOW.toISOString(),
    });
    const entries = (await t.audits()).filter((e) => e.tool === "knowledge_capture_lesson");
    expect(entries.map((e) => e.outcome)).toEqual(["allowed", "succeeded"]);
    expect(entries[1]?.target).toEqual({ conversationId: CONVERSATION, urn });
    expect(entries[1]?.conversationId).toBe(CONVERSATION);

    const inverse = t.op("knowledge_capture_lesson").inverse;
    const undoInput = inverse?.input(lessonInput, out.value);
    expect(undoInput).toEqual({ urn });
    const undo = await t.call("knowledge_undo_capture", undoInput);
    expect(undo).toMatchObject({ kind: "ok", value: { urn, removed: true } });
    expect(t.knowledge.held.size).toBe(0);
  });

  it("writes a decision with its fields", async () => {
    const t = setup();
    const out = await t.call("knowledge_capture_decision", decisionInput);
    expect(out.kind).toBe("ok");
    const [r] = [...t.knowledge.held.values()];
    expect(r).toMatchObject({
      type: "decision",
      choice: "Pinned digest",
      reasons: ["Reproducible"],
    });
  });

  it("an agent is refused and audited, and nothing is written", async () => {
    const t = setup();
    const out = await t.call("knowledge_capture_lesson", lessonInput, agent);
    expect(out).toMatchObject({ kind: "refused", code: "forbidden" });
    expect(t.knowledge.held.size).toBe(0);
    expect((await t.audits()).map((e) => e.outcome)).toEqual(["allowed", "refused"]);
  });

  it("is unsupported with no store or a read-only store, in the preview as in the run", async () => {
    for (const over of [{ knowledge: false }, { readOnly: true }]) {
      const t = setup(over);
      await expect(
        t.op("knowledge_capture_lesson").preview?.(t.ctx, lessonInput),
      ).rejects.toMatchObject({
        code: "unsupported",
      });
      expect(await t.call("knowledge_capture_lesson", lessonInput)).toMatchObject({
        kind: "refused",
        code: "unsupported",
      });
    }
  });

  it("refuses input that is not a lesson (empty title, reserved tag)", async () => {
    const t = setup();
    expect((await t.call("knowledge_capture_lesson", { ...lessonInput, title: " " })).kind).toBe(
      "invalid",
    );
    expect(
      (await t.call("knowledge_capture_lesson", { ...lessonInput, tags: ["infra-plane:x"] })).kind,
    ).toBe("invalid");
  });

  it("the undo preview names the entry; an unknown URN is not-found", async () => {
    const t = setup();
    const out = await t.call("knowledge_capture_lesson", lessonInput);
    const urn = out.kind === "ok" ? (out.value.urn as string) : "";
    const p = await t.op("knowledge_undo_capture").preview?.(t.ctx, { urn });
    expect(p?.summary).toContain(lessonInput.title);
    await expect(
      t
        .op("knowledge_undo_capture")
        .preview?.(t.ctx, { urn: "urn:infra-plane:lesson:0190c3a0-0000-7000-8000-0000000000ff" }),
    ).rejects.toMatchObject({ code: "not-found" });
  });
});

describe("forge_open_runbook_change", () => {
  const input = {
    conversationId: CONVERSATION,
    repo: "example/runbooks",
    path: "docs/relay.md",
    content: "# Relay\n\n1. Check the log.\n2. Restart the relay.\n3. Confirm the certificate.\n",
    title: "Relay runbook: confirm the certificate",
    body: "Found in a conversation.",
  };

  it("previews a diff the display block accepts, with no inverse and a note that the forge closes it", async () => {
    const t = setup();
    const op = t.op("forge_open_runbook_change");
    const parsed = op.input.parse(input);
    const p = await op.preview?.(t.ctx, parsed);
    expect(diffPayloadSchema.safeParse(p?.diff).success).toBe(true);
    expect(p?.diff?.lines.map((l) => l.text)).toEqual([
      "- 2. Restart.",
      "+ 2. Restart the relay.",
      "+ 3. Confirm the certificate.",
    ]);
    expect(p?.diff?.unchanged).toBe(3);
    expect(p?.note).toContain("close the pull request on the forge");
    expect(op.inverse).toBeUndefined();
    expect(t.forge.opened).toEqual([]);
  });

  it("a new file previews as all additions", async () => {
    const t = setup();
    const op = t.op("forge_open_runbook_change");
    const p = await op.preview?.(t.ctx, op.input.parse({ ...input, path: "docs/new.md" }));
    expect(p?.summary).toContain("adds docs/new.md");
    expect(p?.diff?.lines.every((l) => l.sign === "+")).toBe(true);
    expect(p?.diff?.left.label).toContain("no such file");
  });

  it("opens one draft pull request, links the conversation, and audits the URL", async () => {
    const t = setup();
    const out = await t.call("forge_open_runbook_change", input);
    expect(out.kind).toBe("ok");
    if (out.kind !== "ok") return;
    expect(out.value).toMatchObject({
      repo: "example/runbooks",
      number: 1,
      url: "https://forge.example.internal/example/runbooks/pull/1",
      conversationId: CONVERSATION,
    });
    const [pr] = t.forge.opened;
    expect(pr).toMatchObject({
      base: "main",
      draft: true,
      files: [{ path: "docs/relay.md", content: input.content }],
    });
    expect(pr?.body).toContain(CONVERSATION);
    expect(pr?.branch).toMatch(/^infra-plane\/runbook-[0-9a-f]{10}$/);
    const done = (await t.audits()).find(
      (e) => e.tool === "forge_open_runbook_change" && e.outcome === "succeeded",
    );
    expect(done?.target).toMatchObject({
      conversationId: CONVERSATION,
      prUrl: "https://forge.example.internal/example/runbooks/pull/1",
    });
  });

  it("refuses a repository outside the list, no forge, and an agent", async () => {
    const t = setup();
    expect(
      await t.call("forge_open_runbook_change", { ...input, repo: "example/other" }),
    ).toMatchObject({
      kind: "refused",
      code: "bad-input",
    });
    expect(await t.call("forge_open_runbook_change", input, agent)).toMatchObject({
      kind: "refused",
      code: "forbidden",
    });
    const none = setup({ forge: false });
    expect(await none.call("forge_open_runbook_change", input)).toMatchObject({
      kind: "refused",
      code: "unsupported",
    });
    expect(t.forge.opened).toEqual([]);
  });

  it("rejects a path that leaves the repository", async () => {
    const t = setup();
    expect(
      (await t.call("forge_open_runbook_change", { ...input, path: "../etc/passwd" })).kind,
    ).toBe("invalid");
  });
});

describe("inbox_open_research", () => {
  const input = {
    conversationId: CONVERSATION,
    question: "Why does the coffee machine reboot nightly?",
    sourcesSearched: ["akashic", "forge history"],
    abstainReason: "no-hits",
  };

  it("opens a research.open item with the question, sources and reason, once however often asked", async () => {
    const t = setup();
    const a = await t.call("inbox_open_research", input);
    const b = await t.call("inbox_open_research", input);
    expect(a.kind).toBe("ok");
    expect(b.kind).toBe("ok");
    if (a.kind !== "ok" || b.kind !== "ok") return;
    expect(a.value.itemId).toBe(b.value.itemId);
    expect(String(a.value.itemId)).toMatch(/^research\.open:urn:infra-plane:research:/);
    const list = await t.call("inbox_list", {});
    if (list.kind !== "ok") throw new Error("list");
    const groups = list.value.groups as {
      group: string;
      items: { id: string; kind: string; title: string; evidence: { fact: string }[] }[];
    }[];
    const items = groups.flatMap((g) => g.items).filter((i) => i.kind === "research.open");
    expect(items).toHaveLength(1);
    expect(groups.find((g) => g.items.some((i) => i.kind === "research.open"))?.group).toBe(
      "when-you-can",
    );
    expect(items[0]?.evidence.map((e) => e.fact)).toEqual([
      "Asked: Why does the coffee machine reboot nightly?",
      "Sources searched: akashic, forge history",
      "Abstained: no-hits",
    ]);
    const entry = (await t.audits()).find(
      (e) => e.tool === "inbox_open_research" && e.outcome === "succeeded",
    );
    expect(entry?.target).toMatchObject({ conversationId: CONVERSATION, itemId: a.value.itemId });
  });

  it("can be dismissed like any other item, and an agent is refused", async () => {
    const t = setup();
    const a = await t.call("inbox_open_research", input);
    if (a.kind !== "ok") throw new Error("open");
    const dismissed = await t.call("inbox_dismiss", {
      itemId: a.value.itemId,
      reason: "not worth it",
    });
    expect(dismissed.kind).toBe("ok");
    expect(await t.call("inbox_open_research", input, agent)).toMatchObject({
      kind: "refused",
      code: "forbidden",
    });
  });

  it("refuses an abstain reason that is not one", async () => {
    const t = setup();
    expect((await t.call("inbox_open_research", { ...input, abstainReason: "because" })).kind).toBe(
      "invalid",
    );
  });
});
