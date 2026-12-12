// Knowledge-capture operations (spec 072, ADR-0051). A lesson or decision is written to the
// knowledge store after one confirmation that shows the exact entry; Undo deletes it. A runbook
// change opens a draft pull request after a diff confirmation; the forge's review is the gate and
// closing the pull request is done there. A research item is the operator's own inbox write.
//
// All of them are `record` operations and operator-only: no agent key is offered them (the tool
// sets leave them out), and a run refuses an agent actor besides. The conversation id rides on the
// input, so the audit entry keeps it with the URN or pull request URL the call created.
import { createHash } from "node:crypto";
import { ABSTAIN_REASONS } from "@infra-plane/contracts";
import { z } from "zod";
import { type Actor, actorKeyOf } from "../../domain/audit.js";
import {
  decisionDraftSchema,
  type KnowledgeDraft,
  knowledgeTypeOfUrn,
  lessonDraftSchema,
  newKnowledgeUrn,
  recordFromDraft,
} from "../../domain/knowledge.js";
import { isGateError } from "../../domain/plan.js";
import { RESEARCH_QUESTION_MAX, RESEARCH_SOURCES_MAX } from "../../domain/research.js";
import { forgePathSchema } from "../../ports/forge-change.js";
import { forgeRepoSchema } from "../../ports/forge-history.js";
import { inboxItemDetailJson } from "../inbox/views.js";
import { fileDiffPayload } from "../text-diff.js";
import { defineOperation } from "./registry.js";
import {
  type KnowledgePreviewEntry,
  type OperationContext,
  OperationRefusal,
  type OperationServices,
  type RecordPreview,
  refusalOf,
} from "./types.js";

export const CAPTURE_LESSON_OPERATION_ID = "knowledge_capture_lesson";
export const CAPTURE_DECISION_OPERATION_ID = "knowledge_capture_decision";
export const UNDO_CAPTURE_OPERATION_ID = "knowledge_undo_capture";
export const OPEN_RUNBOOK_CHANGE_OPERATION_ID = "forge_open_runbook_change";
export const OPEN_RESEARCH_OPERATION_ID = "inbox_open_research";

/** How long a store or forge call may take. */
const CALL_MS = 20_000;
const deadlineOf = (services: OperationServices): Date =>
  new Date(services.clock().getTime() + CALL_MS);

const WRITE = { readOnly: false, destructive: false, idempotent: false } as const;

const operatorOnly = (actor: Actor): void => {
  if (actor.kind !== "operator") {
    throw new OperationRefusal("only an operator can capture knowledge", "forbidden");
  }
};

const storeOf = (services: OperationServices) => {
  const store = services.knowledgeStore;
  if (!store) throw new OperationRefusal("no knowledge store is configured", "unsupported");
  if (!store.capabilities().write) {
    throw new OperationRefusal("the knowledge store is read-only", "unsupported");
  }
  return store;
};

const gated = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (isGateError(err)) throw refusalOf(err);
    throw err;
  }
};

const conversationId = z.string().trim().min(1).max(200).describe("The conversation it came from.");

const lessonInput = lessonDraftSchema.omit({ type: true });
const decisionInput = decisionDraftSchema.omit({ type: true });

const previewEntry = (draft: KnowledgeDraft): KnowledgePreviewEntry => ({
  type: draft.type,
  title: draft.title,
  body: draft.body,
  tags: draft.tags,
  sources: draft.sources,
  ...(draft.type === "decision"
    ? {
        context: draft.context,
        options: draft.options,
        choice: draft.choice,
        reasons: draft.reasons,
      }
    : {}),
});

const capturePreview = async (
  { services }: OperationContext,
  draft: KnowledgeDraft,
): Promise<RecordPreview> => {
  const store = storeOf(services);
  return {
    summary: `Write the ${draft.type} "${draft.title}" to ${store.name}`,
    reasonRequired: false,
    records: [{ kind: draft.type, id: "new", label: draft.title, state: "new" }],
    entry: previewEntry(draft),
    note: "Undo within 15 minutes deletes the entry again.",
  };
};

const capture = async (
  { services, actor }: OperationContext,
  draft: KnowledgeDraft,
): Promise<Record<string, unknown>> => {
  operatorOnly(actor);
  const store = storeOf(services);
  const now = services.clock();
  const record = recordFromDraft(draft, {
    id: newKnowledgeUrn(draft.type),
    createdBy: actorKeyOf(actor),
    createdAt: now,
  });
  await store.put(record, deadlineOf(services));
  return {
    urn: record.id,
    type: record.type,
    title: record.title,
    conversationId: record.conversationId,
    store: store.name,
  };
};

/** Undo of a capture is offered for 15 minutes (spec 072 D2). */
export const UNDO_WINDOW_MS = 15 * 60_000;

const urnLink = (r: Record<string, unknown>) =>
  typeof r.urn === "string" ? { href: r.urn, label: r.urn } : null;

const knowledgeAudit = {
  target: (a: { conversationId: string }) => ({ conversationId: a.conversationId }),
  resultTarget: (r: Record<string, unknown>) => ({
    conversationId: r.conversationId,
    urn: r.urn,
  }),
};

export const knowledgeCaptureLesson = defineOperation({
  id: CAPTURE_LESSON_OPERATION_ID,
  description:
    "Writes a lesson learned from a conversation to the knowledge store, after the operator " +
    "confirms the exact entry. Undo deletes it. Operator-only.",
  input: lessonInput,
  effect: "record",
  hints: WRITE,
  audit: knowledgeAudit,
  preview: (ctx, a) => capturePreview(ctx, { type: "lesson", ...a }),
  inverse: { operation: UNDO_CAPTURE_OPERATION_ID, input: (_a, r) => ({ urn: r.urn }) },
  undoWindowMs: UNDO_WINDOW_MS,
  settledLink: urnLink,
  run: (ctx, a) => capture(ctx, { type: "lesson", ...a }),
});

export const knowledgeCaptureDecision = defineOperation({
  id: CAPTURE_DECISION_OPERATION_ID,
  description:
    "Writes a decision (context, options, choice, reasons) taken in a conversation to the " +
    "knowledge store, after the operator confirms the exact entry. Undo deletes it. Operator-only.",
  input: decisionInput,
  effect: "record",
  hints: WRITE,
  audit: knowledgeAudit,
  preview: (ctx, a) => capturePreview(ctx, { type: "decision", ...a }),
  inverse: { operation: UNDO_CAPTURE_OPERATION_ID, input: (_a, r) => ({ urn: r.urn }) },
  undoWindowMs: UNDO_WINDOW_MS,
  settledLink: urnLink,
  run: (ctx, a) => capture(ctx, { type: "decision", ...a }),
});

/** The inverse of a capture: deletes the entry by its URN. Operator-only; not offered in chat. */
export const knowledgeUndoCapture = defineOperation({
  id: UNDO_CAPTURE_OPERATION_ID,
  description: "Deletes a lesson or decision that was just captured, by its URN. Operator-only.",
  input: z.object({
    urn: z.string().refine((u) => {
      const t = knowledgeTypeOfUrn(u);
      return t === "lesson" || t === "decision";
    }, "a lesson or decision URN"),
  }),
  effect: "record",
  hints: { readOnly: false, destructive: true, idempotent: true },
  audit: { target: (a) => ({ urn: a.urn }) },
  preview: async ({ services }, a) => {
    const store = storeOf(services);
    const record = await store.get(a.urn, deadlineOf(services));
    if (!record) throw new OperationRefusal("no such knowledge entry", "not-found");
    return {
      summary: `Delete the ${record.type} "${record.title}" from ${store.name}`,
      reasonRequired: false,
      records: [{ kind: record.type, id: record.id, label: record.title, state: "stored" }],
    };
  },
  run: async ({ services, actor }, a) => {
    operatorOnly(actor);
    const removed = await storeOf(services).delete(a.urn, deadlineOf(services));
    return { urn: a.urn, removed };
  },
});

const branchOf = (conversation: string, path: string, content: string): string =>
  `infra-plane/runbook-${createHash("sha256")
    .update(`${conversation}\n${path}\n${content}`)
    .digest("hex")
    .slice(0, 10)}`;

const runbookInput = z.object({
  conversationId,
  repo: forgeRepoSchema.describe("The repository, `owner/name`, from the configured list."),
  base: z.string().trim().min(1).max(200).default("main").describe("The branch to change."),
  path: forgePathSchema.describe("The file to create or replace."),
  content: z.string().max(200_000).describe("The whole new content of the file."),
  title: z.string().trim().min(1).max(256).describe("The pull request title."),
  body: z.string().max(20_000).default("").describe("What the change is and why."),
});

const forgeOf = (services: OperationServices, repo: string) => {
  const change = services.forgeChange;
  if (!change) throw new OperationRefusal("no forge is configured for changes", "unsupported");
  if (!change.repos.includes(repo)) {
    throw new OperationRefusal("that repository is not in the configured list", "bad-input");
  }
  return change;
};

export const forgeOpenRunbookChange = defineOperation({
  id: OPEN_RUNBOOK_CHANGE_OPERATION_ID,
  description:
    "Opens a draft pull request that creates or replaces one runbook file in a configured " +
    "repository, after the operator confirms the diff. The review on the forge is the gate; " +
    "closing the pull request is done there. Operator-only.",
  input: runbookInput,
  effect: "record",
  hints: WRITE,
  audit: {
    target: (a) => ({ conversationId: a.conversationId, repo: a.repo, path: a.path }),
    resultTarget: (r) => ({
      conversationId: r.conversationId,
      repo: r.repo,
      prUrl: r.url,
      prNumber: r.number,
    }),
  },
  settledLink: (r) =>
    typeof r.url === "string" ? { href: r.url, label: `Pull request #${String(r.number)}` } : null,
  preview: async ({ services }, a) => {
    const change = forgeOf(services, a.repo);
    const before = await change.port.readFile(
      { repo: a.repo, ref: a.base, path: a.path },
      deadlineOf(services),
    );
    const { payload, cut } = fileDiffPayload({
      path: a.path,
      before,
      after: a.content,
      leftLabel: a.base,
      rightLabel: "proposed",
      asOf: services.clock().toISOString(),
    });
    return {
      summary: `Open a draft pull request against ${a.repo} (${a.base}) that ${
        before === null ? "adds" : "changes"
      } ${a.path}`,
      reasonRequired: false,
      records: [{ kind: "pull-request", id: `${a.repo}#new`, label: a.title, state: "draft" }],
      diff: payload,
      note:
        "A draft pull request is opened and the forge's review decides it. Undo is not offered: " +
        "to withdraw it, close the pull request on the forge." +
        (cut ? " The diff is cut; the full file is in the pull request." : ""),
    };
  },
  run: async ({ services, actor }, a) => {
    operatorOnly(actor);
    const change = forgeOf(services, a.repo);
    const opened = await change.port.openPullRequest(
      {
        repo: a.repo,
        base: a.base,
        branch: branchOf(a.conversationId, a.path, a.content),
        title: a.title,
        body: `${a.body.trim()}${a.body.trim() === "" ? "" : "\n\n"}Drafted by infra-plane from conversation \`${a.conversationId}\`. Review it here; nothing merges without you.`,
        files: [{ path: a.path, content: a.content }],
        draft: true,
      },
      deadlineOf(services),
    );
    return {
      repo: a.repo,
      number: opened.number,
      url: opened.url,
      conversationId: a.conversationId,
    };
  },
});

export const inboxOpenResearch = defineOperation({
  id: OPEN_RESEARCH_OPERATION_ID,
  description:
    "Opens a research item in the inbox for a question that got no sourced answer: the " +
    "question, the sources searched and why the answer abstained. Asking twice opens one item. " +
    "Writes only infra-plane's own record. Operator-only.",
  input: z.object({
    conversationId,
    question: z.string().trim().min(1).max(RESEARCH_QUESTION_MAX),
    sourcesSearched: z.array(z.string().trim().min(1).max(200)).max(RESEARCH_SOURCES_MAX),
    abstainReason: z.enum(ABSTAIN_REASONS),
  }),
  effect: "record",
  hints: { readOnly: false, destructive: false, idempotent: true },
  audit: {
    target: (a) => ({ conversationId: a.conversationId }),
    resultTarget: (r) => ({ conversationId: r.conversationId, itemId: r.itemId }),
  },
  preview: async (_ctx, a) => ({
    summary: `Open a research item: ${a.question}`,
    reasonRequired: false,
    records: [{ kind: "research-item", id: "new", label: a.question, state: "open" }],
  }),
  run: async ({ services, actor }, a) => {
    operatorOnly(actor);
    const detail = await gated(() => services.inbox.openResearch(actor, a));
    return {
      conversationId: a.conversationId,
      itemId: detail.item.id,
      item: inboxItemDetailJson(detail),
    };
  },
});
