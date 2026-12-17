// Capture from a conversation (spec 072 D1, D4, D5): the draft the assistant makes for the operator
// to edit, the submit that puts the edited draft on the conversation as one pending confirmation,
// and the research item an abstained answer can open. Confirming, cancelling and Undo are the
// existing `QaConfirmations` of spec 040; this module never writes knowledge or opens a pull
// request itself, it only prepares the confirmation and runs the operator's own inbox write.
//
// Operator only, and only the operator who asked: the same rule as settling a confirmation.
import type {
  CaptureDraft,
  CaptureDraftRequest,
  CaptureKind,
  CaptureOptions,
  CaptureSubmitResponse,
  ResearchOpened,
} from "@infra-plane/contracts";
import type { AnswerRecord, ConfirmationRecord, ConversationRecord } from "../domain/answer.js";
import { type Actor, actorKeyOf } from "../domain/audit.js";
import { newId, parseId } from "../domain/ids.js";
import { isPortError } from "../ports/errors.js";
import type { GuardPort } from "../ports/guard.js";
import type { LlmProviderPort } from "../ports/llm-provider.js";
import type { RecordStorePort } from "../ports/record-store.js";
import { CONFIRMATION_TTL_MS, confirmationExtras, confirmationView } from "./confirmation-view.js";
import { screenProposal } from "./guard/memory.js";
import { draftKnowledge, draftRunbook, KnowledgeDraftError } from "./knowledge-draft.js";
import { invokeOperation } from "./operations/invoke.js";
import {
  CAPTURE_DECISION_OPERATION_ID,
  CAPTURE_LESSON_OPERATION_ID,
  OPEN_RESEARCH_OPERATION_ID,
  OPEN_RUNBOOK_CHANGE_OPERATION_ID,
} from "./operations/knowledge.js";
import type { OperationRegistry } from "./operations/registry.js";
import type { OperationServices } from "./operations/types.js";
import { QaError } from "./qa.js";
import { getAnswerRecord, pageAnswers } from "./qa-records.js";

export interface QaCaptureOptions {
  readonly store: RecordStorePort;
  readonly registry: OperationRegistry;
  readonly services: () => OperationServices;
  /** Null when no model is configured: drafting is refused, writing it yourself still works. */
  readonly llm: LlmProviderPort | null;
  readonly clock: () => Date;
  /** The guard (spec 173): screens the proposal as the `memory` stage. Absent: no guard. */
  readonly guard?: GuardPort;
}

export interface QaCapture {
  /** The kinds this deployment can capture and the repositories a runbook change may target. */
  options(actor: Actor): CaptureOptions;
  /** A draft of `request.kind` from the conversation, for the operator to edit. */
  draft(actor: Actor, conversationId: string, request: CaptureDraftRequest): Promise<CaptureDraft>;
  /** Puts the edited draft on an answer of the conversation as one pending confirmation. */
  submit(
    actor: Actor,
    conversationId: string,
    input: { readonly answerId?: string | undefined; readonly draft: CaptureDraft },
  ): Promise<CaptureSubmitResponse>;
  /** Opens a research item in the inbox for an abstained answer. */
  openResearch(actor: Actor, answerId: string): Promise<ResearchOpened>;
}

const OPERATION_OF: Record<CaptureKind, string> = {
  lesson: CAPTURE_LESSON_OPERATION_ID,
  decision: CAPTURE_DECISION_OPERATION_ID,
  runbook: OPEN_RUNBOOK_CHANGE_OPERATION_ID,
};

const DEADLINE_MS = 20_000;

export const createQaCapture = (opts: QaCaptureOptions): QaCapture => {
  const { store, registry, clock } = opts;

  const operatorOnly = (actor: Actor): void => {
    if (actor.kind !== "operator") {
      throw new QaError("forbidden", "only an operator can capture knowledge");
    }
  };

  const kindsOf = (): CaptureKind[] => {
    const s = opts.services();
    const kinds: CaptureKind[] = [];
    if (s.knowledgeStore?.capabilities().write) kinds.push("lesson", "decision");
    if (s.forgeChange && s.forgeChange.repos.length > 0) kinds.push("runbook");
    return kinds;
  };

  const requireKind = (kind: CaptureKind): void => {
    if (!kindsOf().includes(kind)) {
      throw new QaError("bad-input", `capturing a ${kind} is not configured`);
    }
  };

  const options: QaCapture["options"] = (actor) => {
    operatorOnly(actor);
    return { kinds: kindsOf(), repos: [...(opts.services().forgeChange?.repos ?? [])] };
  };

  const ownConversation = async (actor: Actor, conversationId: string) => {
    operatorOnly(actor);
    if (parseId(conversationId)?.type !== "conversation") {
      throw new QaError("not-found", "no such conversation");
    }
    const conversation = await store.get<ConversationRecord>("conversation", conversationId);
    if (!conversation) throw new QaError("not-found", "no such conversation");
    if (conversation.actorKey !== actorKeyOf(actor)) {
      throw new QaError("forbidden", "only the operator who asked can capture this conversation");
    }
    const answers = await pageAnswers(store, { conversationId }, { limit: 100 });
    answers.sort((a, b) => a.turn - b.turn);
    return answers;
  };

  const draft: QaCapture["draft"] = async (actor, conversationId, request) => {
    const answers = await ownConversation(actor, conversationId);
    requireKind(request.kind);
    const usable = answers.filter((a) => a.state === "answered" && !a.retracted);
    if (opts.llm === null) throw new QaError("bad-input", "no model is configured to draft with");
    const base = { llm: opts.llm, answers: usable, clock };
    try {
      if (request.kind === "runbook") {
        const change = opts.services().forgeChange;
        const repo = request.repo ?? "";
        const path = request.path?.trim() ?? "";
        if (!change?.repos.includes(repo)) {
          throw new QaError("bad-input", "that repository is not in the configured list");
        }
        if (path === "") throw new QaError("bad-input", "name the file to change");
        const ref = request.base?.trim() || "main";
        let current: string | null;
        try {
          current = await change.port.readFile(
            { repo, ref, path },
            new Date(clock().getTime() + DEADLINE_MS),
          );
        } catch (err) {
          if (isPortError(err)) {
            throw new QaError("bad-input", "the repository could not be read");
          }
          throw err;
        }
        const made = await draftRunbook({ ...base, path, current });
        return {
          kind: "runbook",
          repo,
          base: ref,
          path,
          title: made.title,
          body: made.body,
          content: made.content,
          current,
        };
      }
      const made = await draftKnowledge({ ...base, kind: request.kind });
      const common = {
        title: made.title,
        body: made.body,
        tags: [...made.tags],
        sources: made.sources.map((s) =>
          s.title === undefined ? { ref: s.ref } : { ref: s.ref, title: s.title },
        ),
      };
      return made.type === "decision"
        ? {
            kind: "decision",
            ...common,
            context: made.context,
            options: [...made.options],
            choice: made.choice,
            reasons: [...made.reasons],
          }
        : { kind: "lesson", ...common };
    } catch (err) {
      if (err instanceof KnowledgeDraftError) {
        throw new QaError(
          "bad-input",
          err.reason === "no-answers"
            ? "this conversation has no answer to capture yet"
            : "the draft could not be made; try again, or write it yourself",
        );
      }
      throw err;
    }
  };

  /** The text a draft proposes, for the guard's memory stage. */
  const textOf = (d: CaptureDraft): string =>
    d.kind === "runbook"
      ? [d.title, d.body, d.content].join("\n")
      : [
          d.title,
          d.body,
          ...(d.kind === "decision" ? [d.context, ...d.options, d.choice, ...d.reasons] : []),
        ].join("\n");

  /** The operation and its input for an edited draft. */
  const inputOf = (conversationId: string, d: CaptureDraft): unknown => {
    switch (d.kind) {
      case "lesson":
        return {
          conversationId,
          title: d.title,
          body: d.body,
          tags: d.tags,
          sources: d.sources,
        };
      case "decision":
        return {
          conversationId,
          title: d.title,
          body: d.body,
          tags: d.tags,
          sources: d.sources,
          context: d.context,
          options: d.options,
          choice: d.choice,
          reasons: d.reasons,
        };
      case "runbook":
        return {
          conversationId,
          repo: d.repo,
          base: d.base,
          path: d.path,
          content: d.content,
          title: d.title,
          body: d.body,
        };
    }
  };

  const submit: QaCapture["submit"] = async (actor, conversationId, input) => {
    const answers = await ownConversation(actor, conversationId);
    const kind = input.draft.kind;
    requireKind(kind);
    const target: AnswerRecord | undefined =
      input.answerId === undefined
        ? answers[answers.length - 1]
        : answers.find((a) => a.id === input.answerId);
    if (!target) throw new QaError("not-found", "no such answer in this conversation");
    if (target.state === "streaming") {
      throw new QaError("not-pending", "the answer is still being written");
    }
    const open = target.confirmation;
    if (open?.state === "pending" && clock().getTime() < Date.parse(open.expiresAt)) {
      throw new QaError("not-pending", "settle or cancel the open confirmation first");
    }
    const op = registry.get(OPERATION_OF[kind]);
    if (!op?.preview || op.effect !== "record") {
      throw new QaError("bad-input", "this capture cannot be confirmed");
    }
    const parsed = op.input.safeParse(inputOf(conversationId, input.draft));
    if (!parsed.success) {
      const why = parsed.error.issues
        .map((i) => `${i.path.join(".") || "draft"}: ${i.message}`)
        .join("; ");
      throw new QaError("bad-input", `the draft is not valid: ${why}`);
    }
    let preview: Awaited<ReturnType<NonNullable<typeof op.preview>>>;
    try {
      preview = await op.preview({ services: opts.services(), actor }, parsed.data);
    } catch (err) {
      if (isPortError(err)) throw new QaError("bad-input", "the target could not be read");
      throw err;
    }
    // The memory stage (spec 173 D5): a block holds the proposal back; a flag adds a note the
    // operator reads before confirming. The operator's confirm stays the only way it is written.
    const screened = await screenProposal(opts.guard, textOf(input.draft), {
      kind: "memory-proposal",
      id: `capture:${kind}`,
    });
    if (screened.held) throw new QaError("bad-input", screened.note ?? "The guard held this back.");
    const at = clock();
    const extras = confirmationExtras(preview);
    const confirmation: ConfirmationRecord = {
      id: newId("confirmation"),
      callId: `capture:${kind}`,
      operation: op.id,
      input: parsed.data,
      summary: preview.summary.replace(/\s+/g, " ").trim().slice(0, 300),
      records: preview.records.map((r) => ({
        kind: r.kind,
        id: r.id,
        label: r.label.replace(/\s+/g, " ").trim(),
        ...(r.state === undefined ? {} : { state: r.state }),
      })),
      reasonRequired: preview.reasonRequired,
      state: "pending",
      requestedAt: at.toISOString(),
      expiresAt: new Date(at.getTime() + CONFIRMATION_TTL_MS).toISOString(),
      reason: null,
      settledAt: null,
      ...extras,
      ...(screened.note !== null
        ? { note: [extras.note, screened.note].filter((n) => n !== undefined).join(" ") }
        : {}),
    };
    for (let attempt = 0; ; attempt++) {
      const cur = await getAnswerRecord(store, target.id);
      if (!cur) throw new QaError("not-found", "no such answer in this conversation");
      try {
        await store.compareAndSet("answer", cur.id, cur.version, {
          ...cur,
          version: cur.version + 1,
          confirmation,
        });
        break;
      } catch (e) {
        if (!isPortError(e, "VersionConflict") || attempt >= 3) throw e;
      }
    }
    return { answerId: target.id, confirmation: confirmationView(confirmation) };
  };

  const openResearch: QaCapture["openResearch"] = async (actor, answerId) => {
    operatorOnly(actor);
    if (parseId(answerId)?.type !== "answer") throw new QaError("not-found", "no such answer");
    const answer = await getAnswerRecord(store, answerId);
    if (!answer) throw new QaError("not-found", "no such answer");
    if (answer.actorKey !== actorKeyOf(actor)) {
      throw new QaError("forbidden", "only the operator who asked can open a research item");
    }
    if (answer.state !== "abstained" || answer.abstainReason === null) {
      throw new QaError("bad-input", "only an answer that abstained can open a research item");
    }
    const out = await invokeOperation(
      registry,
      OPEN_RESEARCH_OPERATION_ID,
      {
        conversationId: answer.conversationId,
        question: answer.question.slice(0, 1000),
        sourcesSearched: answer.sources.routed.slice(0, 50),
        abstainReason: answer.abstainReason,
      },
      {
        services: opts.services(),
        actor,
        surface: "ui",
        via: "assistant",
        conversationId: answer.conversationId,
        turnId: answer.id,
      },
    );
    if (out.kind === "refused") throw new QaError("bad-input", out.detail);
    if (out.kind !== "ok") throw new QaError("bad-input", "the research item could not be opened");
    const itemId = String(out.value.itemId);
    return { itemId, href: `/inbox/${encodeURIComponent(itemId)}` };
  };

  return { options, draft, submit, openResearch };
};
