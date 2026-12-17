// The cited Q&A operation (TASK-13; spec FR-001 to FR-029; research R4 to R10; data-model.md).
//
// Two steps, so a surface can refuse before it streams:
//   claim(actor, input)  one transaction: the conversation and the `streaming` answer record,
//                        or a QaError (400/403/404/409 on the surfaces).
//   run(claim, emit)     query, stream, release each sentence after levels 1 and 2, write the
//                        answer record, free the conversation, and start level 3 in the
//                        background. It resolves when the answer is final for levels 1 and 2;
//                        `level3` settles when the judge finishes or its deadline passes.
//
// Every exit path of `run` frees the conversation: a model failure gives `model-unavailable`,
// anything else gives `failed`.
import type {
  AbstainEventData,
  CitationView,
  ConfirmationView,
  StreamErrorCode as ContractStreamErrorCode,
  DisplayPart,
  ErrorCode,
  Level3Reason,
  SentenceView,
  SourcesEventData,
  TaintRecord,
  ToolStepView,
  UiIntentPart,
} from "@infra-plane/contracts";
import {
  type AbstainReason,
  ANSWER_SCHEMA_VERSION,
  type AnswerRecord,
  type AnswerState,
  type CitationEntry,
  type ConfirmationRecord,
  type ConversationRecord,
  type HandleEntry,
  type SentenceEntry,
  type ToolCallRecord,
  truncateQuestion,
} from "../domain/answer.js";
import { type Actor, type AuditSurface, actorKeyOf } from "../domain/audit.js";
import { checkSentence } from "../domain/citation-checks.js";
import { allocateHandles } from "../domain/handles.js";
import { newId, parseId } from "../domain/ids.js";
import { deriveProvenance, liveSideOf } from "../domain/provenance.js";
import { createSentenceSplitter, isHeadingLine, stripHeading } from "../domain/sentences.js";
import type { ContextSourcePort } from "../ports/context-source.js";
import { isPortError } from "../ports/errors.js";
import type { GuardPort } from "../ports/guard.js";
import { type LlmProviderPort, NotLocalAddressError } from "../ports/llm-provider.js";
import type { RecordStorePort } from "../ports/record-store.js";
import {
  type AssistProfile,
  checkAssistContext,
  getAssistProfile,
  readContextChunks,
  resolveProfileToolSet,
} from "./assist/index.js";
import { visibleOperations } from "./authz/enforce.js";
import { CONFIRMATION_TTL_MS, confirmationView } from "./confirmation-view.js";
import { buildDisplays, displaySourcesOf } from "./displays.js";
import { createTurnGuard } from "./guard/taint.js";
import { DOCS_READ_OPERATION_ID } from "./operations/docs.js";
import {
  CHAT_BASE_TOOL_SET,
  EXT_UNAVAILABLE_NOTICE,
  loadExtOperations,
  type OperationRegistry,
  type OperationServices,
  portFeatures,
  resolveToolSet,
  type ToolSet,
} from "./operations/index.js";
import { KNOWLEDGE_SEARCH_OPERATION_ID } from "./operations/knowledge-search.js";
import type { AnyOperation, DisplayRequest, DisplaySource } from "./operations/types.js";
import { buildPlanDisplays, type CreatedPlan } from "./plan-display.js";
import { buildCapabilitiesChunk } from "./qa-capabilities.js";
import { answerFreshness, type FreshnessEntry, storeFreshness } from "./qa-freshness.js";
import {
  JUDGE_CONCURRENCY,
  JUDGE_DEADLINE_MS,
  type JudgeUnparsedEvent,
  judgeAnswer,
} from "./qa-judge.js";
import {
  buildAnswerMessages,
  NO_SUPPORTED_ANSWER,
  type PriorTurn,
  type PromptChunk,
} from "./qa-prompts.js";
import {
  createFetchCache,
  type FetchCache,
  type QueryChunk,
  runQuery,
  withDeadline,
} from "./qa-query.js";

/** How long a resolved entity-name list is kept (spec 091). */
export const ENTITY_NAMES_TTL_MS = 60_000;

import { getAnswerRecord, pageAnswers } from "./qa-records.js";
import {
  NOT_ALLOWED_ON_VIEW,
  proposedFromSentence,
  rereadPlanChunks,
  runToolPhase,
  type StoredToolResult,
  type ToolChunk,
} from "./qa-tools.js";

/** The codes the stream's `error` event carries; all are registry codes. */
export type StreamErrorCode = Extract<ErrorCode, ContractStreamErrorCode>;

export const MAX_QUESTION_LENGTH = 2000;
export const ANSWER_DEADLINE_MS = 120_000;
const ANSWER_MAX_TOKENS = 4000;
const SNIPPET_LENGTH = 300;

/** A refusal the surfaces map to a registry code (and so to a status: 400, 403, 404, 409). */
export type QaErrorCode = Extract<
  ErrorCode,
  | "bad-input"
  | "forbidden"
  | "not-found"
  | "turn-running"
  | "turn-limit"
  | "not-pending"
  | "expired"
>;

export class QaError extends Error {
  readonly code: QaErrorCode;
  constructor(code: QaErrorCode, message: string) {
    super(message);
    this.name = "QaError";
    this.code = code;
  }
}

/**
 * Who may read an answer or conversation (review rule, spec US4): any operator, an agent only
 * for its own key's records, nobody else. Shared by review and freshness.
 */
export const assertMayRead = (actor: Actor, ownerKey: string, what: string): void => {
  if (actor.kind === "operator") return;
  if (actor.kind === "agent" && actorKeyOf(actor) === ownerKey) return;
  throw new QaError("forbidden", `the ${what} belongs to another actor`);
};

export const isQaError = (err: unknown): err is QaError => err instanceof QaError;

export type { CitationView };

/**
 * The domain events `run` emits, as typed values. The surfaces turn them into their own wire
 * format: the UI's answer stream maps them to UI message stream chunks (spec 028); the MCP tool
 * folds them into its result. The shape is the core's own and does not depend on any wire format.
 */
export type QaEvent =
  | { type: "turn"; data: { answerId: string; conversationId: string; turn: number } }
  | { type: "sources"; data: SourcesEventData }
  | { type: "sentence"; data: SentenceView }
  | { type: "abstain"; data: AbstainEventData }
  | { type: "error"; data: { code: ContractStreamErrorCode; message: string } }
  | {
      type: "verdict";
      data: {
        handle: string;
        sentenceIndex: number;
        level3: "supported" | "unsupported" | "not-verified";
        reason: Level3Reason | null;
      };
    }
  /** A tool call of the turn, once when it starts and again when it settles (spec 038). */
  | { type: "tool"; data: ToolStepView }
  /** A display block of the answer, after its sentences (spec 039). */
  | { type: "display"; data: DisplayPart }
  /** A record write the assistant asked for, awaiting the operator's confirm (spec 040). */
  | { type: "confirmation"; data: ConfirmationView }
  /** A UI intent for the page: validated against the view's intents, never run (spec 042). */
  | { type: "ui-intent"; data: UiIntentPart }
  /** The turn was tainted by the guard (spec 173 D7): the reasons, sent once before the end. */
  | { type: "guard"; data: TaintRecord }
  | { type: "done"; data: { answerId: string; cutOff: boolean } };

export type QaEmit = (event: QaEvent) => void;

/**
 * What the tool phase needs (spec 038): the operations, the services they run on, and the set the
 * chat may use. `services` is a function because the services hold this Qa (ask_question), so
 * they exist only after it does.
 */
export interface QaTools {
  readonly registry: OperationRegistry;
  readonly services: () => OperationServices;
  /** Default `chat.base`. */
  readonly toolSet?: ToolSet;
}

/** Per-run settings. */
export interface QaRunOptions {
  /** The surface the asking call came in on, for the audit trail of tool calls. Default `ui`. */
  readonly surface?: AuditSurface;
}

export interface QaOptions {
  /** Absent: no tool phase, whatever the model can do. */
  readonly tools?: QaTools;
  readonly store: RecordStorePort;
  /** The guard chain (spec 173); absent: no guard, and behaviour is as before. */
  readonly guard?: GuardPort;
  /** Null: no model configured; every turn ends `model-unavailable`. */
  readonly llm: LlmProviderPort | null;
  readonly sources: readonly ContextSourcePort[];
  readonly sourceDeadlineMs: number;
  readonly maxTurns: number;
  readonly clock: () => Date;
  /** Deadline for one streamed answer. */
  readonly answerDeadlineMs?: number;
  readonly judgeDeadlineMs?: number;
  readonly judgeConcurrency?: number;
  /** Token budget of one judge call. Default `JUDGE_MAX_TOKENS`. */
  readonly judgeMaxTokens?: number;
  readonly cache?: FetchCache;
  /**
   * Names of the things the estate knows (VM, node, host, service and stack names), for entity-aware
   * retrieval (spec 091). A throw, or no answer within `sourceDeadlineMs`, counts as no names. The
   * list is cached for `ENTITY_NAMES_TTL_MS`.
   */
  readonly entityNames?: () => Promise<readonly string[]>;
  /**
   * Called once when the background level-3 judge stops on an error. Carries the answer id and a
   * port error code (or "unknown"), never question, sentence or chunk text. A throwing hook is
   * ignored.
   */
  readonly onJudgeError?: (e: { answerId: string; code: string }) => void;
  /**
   * Called for each judge reply that could not be parsed: at most the first 300 characters of the
   * reply. A throwing hook is ignored.
   */
  readonly onJudgeUnparsed?: (e: JudgeUnparsedEvent) => void;
}

export interface TurnClaim {
  readonly actor: Actor;
  readonly conversation: ConversationRecord;
  /** The new `streaming` answer record. */
  readonly answer: AnswerRecord;
  /** The view's profile, when the turn named one (spec 042). */
  readonly profile?: AssistProfile;
  /** The validated ids the turn re-reads; `{}` when left out. */
  readonly context?: Readonly<Record<string, unknown>>;
}

export interface TurnResult {
  /** The record once levels 1 and 2 are done (level 3 `running` or already `finished`). */
  readonly answer: AnswerRecord;
  /** Settles with the final record when level 3 ends or its deadline passes. Never rejects. */
  readonly level3: Promise<AnswerRecord>;
}

export interface Qa {
  claim(
    actor: Actor,
    input: {
      readonly question: string;
      readonly conversationId?: string | null;
      /** The view the question is asked on (spec 042). Absent: the legacy chat set. */
      readonly profileId?: string | undefined;
      /** Ids the view sends; validated against the profile's strict schema. */
      readonly context?: unknown;
      /** "Leave this view out": base context, the view's tools stay. */
      readonly leftOut?: boolean | undefined;
      /**
       * `eval`: the turn belongs to an answer-quality run (spec 068). Its conversation is tagged and
       * left out of review lists. No surface sets this; only the eval runner does.
       */
      readonly tag?: "eval" | undefined;
    },
  ): Promise<TurnClaim>;
  run(claim: TurnClaim, emit?: QaEmit, runOpts?: QaRunOptions): Promise<TurnResult>;
  /** Freshness of each cited reference of one answer. Same visibility as review. */
  freshness(actor: Actor, answerId: string): Promise<FreshnessEntry[]>;
  /** Resolves when every background judge started so far has settled. */
  idle(): Promise<void>;
}

const NOOP: QaEmit = () => undefined;

/** The sentence as the wire carries it: the stream part and the answer view share this. */
export const sentenceView = (
  s: SentenceEntry,
  handles: ReadonlyMap<string, HandleEntry>,
): SentenceView => ({
  index: s.index,
  text: s.text,
  uncited: s.uncited,
  heading: s.heading,
  // Records written before spec 069 have no provenance.
  provenance: s.provenance ?? null,
  ...(s.disagreement ? { disagreement: s.disagreement } : {}),
  citations: s.citations.flatMap((c) => {
    const h = handles.get(c.handle);
    return h ? [citationView(h, c)] : [];
  }),
});

export const citationView = (h: HandleEntry, c: CitationEntry): CitationView => ({
  handle: h.handle,
  source: h.source,
  title: h.title,
  snippet: (h.chunkText ?? "").slice(0, SNIPPET_LENGTH),
  ref: h.ref,
  updatedAt: h.updatedAt,
  kind: h.kind,
  level1: c.level1,
  level2: c.level2,
  level3: c.level3,
  // Records written before spec 011 have no reason.
  level3Reason: c.level3Reason ?? null,
});

/** Steps the view refused, as short uncited lines for the answer prompt (spec 092). */
const refusedLines = (steps: readonly ToolStepView[]): string[] =>
  steps
    .filter((s) => s.state === "refused" && s.summary === NOT_ALLOWED_ON_VIEW)
    .map((s) => {
      const action = (s.arguments as { action?: unknown } | null)?.action;
      if (s.operation === "plan_change" && typeof action === "string") {
        const kind = action.slice(0, 40);
        return `plan_change ${kind}: ${NOT_ALLOWED_ON_VIEW}. ${proposedFromSentence(kind)}`;
      }
      return `${s.operation}: ${NOT_ALLOWED_ON_VIEW}`;
    });

const viewNoteOf = (p: AssistProfile): string =>
  p.limit ? `${p.preamble} ${p.limit}` : p.preamble;

export const createQa = (opts: QaOptions): Qa => {
  const { store, clock } = opts;
  const cache = opts.cache ?? createFetchCache(clock);
  let namesCache: { names: readonly string[]; at: number } | null = null;
  // Entity names for retrieval (spec 091): cached, and never a reason to fail the turn.
  const entityNames = async (): Promise<readonly string[]> => {
    const read = opts.entityNames;
    if (!read) return [];
    const now = clock().getTime();
    if (namesCache && now - namesCache.at < ENTITY_NAMES_TTL_MS) return namesCache.names;
    let names: readonly string[] = [];
    try {
      names = await withDeadline(read, opts.sourceDeadlineMs);
    } catch {
      names = [];
    }
    namesCache = { names, at: now };
    return names;
  };
  const answerDeadlineMs = opts.answerDeadlineMs ?? ANSWER_DEADLINE_MS;
  const judgeDeadlineMs = opts.judgeDeadlineMs ?? JUDGE_DEADLINE_MS;
  const inflight = new Set<Promise<unknown>>();
  const iso = (): string => clock().toISOString();

  const claim: Qa["claim"] = async (actor, input) => {
    const { question } = input;
    if (typeof question !== "string" || question.trim() === "") {
      throw new QaError("bad-input", "the question is empty");
    }
    if (question.length > MAX_QUESTION_LENGTH) {
      throw new QaError(
        "bad-input",
        `the question is longer than ${MAX_QUESTION_LENGTH} characters`,
      );
    }
    if (actor.kind !== "operator" && actor.kind !== "agent") {
      throw new QaError("forbidden", "only an operator or an agent can ask");
    }
    // The view's profile and context are checked before anything is claimed (spec 042).
    let profile: AssistProfile | undefined;
    let context: Record<string, unknown> | undefined;
    if (input.profileId !== undefined) {
      profile = getAssistProfile(input.profileId);
      if (!profile) throw new QaError("bad-input", "no such assist profile");
      const checked = input.leftOut
        ? ({ ok: true, context: {} } as const)
        : checkAssistContext(profile, input.context);
      if (!checked.ok) throw new QaError("bad-input", checked.message);
      context = checked.context;
    } else if (input.context !== undefined) {
      throw new QaError("bad-input", "a context needs a profile");
    }
    const actorKey = actorKeyOf(actor);
    const conversationId = input.conversationId ?? null;
    if (conversationId !== null && parseId(conversationId)?.type !== "conversation") {
      throw new QaError("not-found", "no such conversation");
    }
    try {
      return await store.transact(async (tx) => {
        const at = clock();
        const answerId = newId("answer");
        let conversation: ConversationRecord;
        if (conversationId === null) {
          conversation = {
            id: newId("conversation"),
            version: 1,
            createdAt: at,
            actorKey,
            actor,
            lastTurn: 1,
            lastHandle: 0,
            runningAnswerId: answerId,
            firstQuestion: truncateQuestion(question),
            lastTurnAt: at.toISOString(),
            ...(input.tag ? { tag: input.tag } : {}),
          };
          await tx.put("conversation", conversation);
        } else {
          const cur = await tx.get<ConversationRecord>("conversation", conversationId);
          if (!cur) throw new QaError("not-found", "no such conversation");
          if (cur.actorKey !== actorKey) {
            throw new QaError("forbidden", "the conversation belongs to another actor");
          }
          if (cur.runningAnswerId !== null) {
            throw new QaError("turn-running", "a turn is still running in this conversation");
          }
          if (cur.lastTurn >= opts.maxTurns) {
            throw new QaError(
              "turn-limit",
              `the conversation reached its ${opts.maxTurns}-turn limit`,
            );
          }
          conversation = {
            ...cur,
            version: cur.version + 1,
            lastTurn: cur.lastTurn + 1,
            runningAnswerId: answerId,
            lastTurnAt: at.toISOString(),
          };
          await tx.compareAndSet("conversation", cur.id, cur.version, conversation);
        }
        const answer: AnswerRecord = {
          id: answerId,
          version: 1,
          createdAt: at,
          schema: ANSWER_SCHEMA_VERSION,
          conversationId: conversation.id,
          turn: conversation.lastTurn,
          actorKey,
          actor,
          question,
          state: "streaming",
          sources: { routed: [], timedOut: [], failed: [] },
          handles: [],
          sentences: [],
          retracted: false,
          abstainReason: null,
          level3: "pending",
          finishedAt: null,
          cutOff: false,
          budgetSkipped: [],
          ...(profile && context ? { profileId: profile.id, context } : {}),
        };
        await tx.put("answer", answer);
        return { actor, conversation, answer, ...(profile && context ? { profile, context } : {}) };
      });
    } catch (err) {
      // Two follow-ups at once: the second compare-and-set loses.
      if (isPortError(err, "VersionConflict") || isPortError(err, "Exists")) {
        throw new QaError("turn-running", "a turn is still running in this conversation");
      }
      throw err;
    }
  };

  /** Answers of earlier turns, in turn order. */
  const loadEarlier = async (c: TurnClaim): Promise<AnswerRecord[]> => {
    const out = await pageAnswers(store, { conversationId: c.conversation.id });
    return out.filter((a) => a.id !== c.answer.id).sort((a, b) => a.turn - b.turn);
  };

  const run: Qa["run"] = async (c, emit = NOOP, runOpts = {}) => {
    const send: QaEmit = (e) => {
      try {
        emit(e);
      } catch {
        // A broken client must not stop the turn.
      }
    };
    let rec = c.answer;
    let lastHandle = c.conversation.lastHandle;
    // The turn's guard (spec 173): its taint only ever rises, and it ends up on the record.
    const turn = createTurnGuard(opts.guard ?? null);
    const sendGuard = (): void => {
      const tainted = turn.record();
      if (tainted) send({ type: "guard", data: tainted });
    };

    /** One transaction: the answer record to its next state, the conversation freed. */
    const finalize = async (patch: Partial<AnswerRecord>): Promise<void> => {
      await store.transact(async (tx) => {
        const cur = (await getAnswerRecord(tx, rec.id)) ?? rec;
        const next = { ...rec, ...patch, version: cur.version + 1 };
        await tx.compareAndSet("answer", rec.id, cur.version, next);
        const conv = await tx.get<ConversationRecord>("conversation", c.conversation.id);
        if (conv && conv.runningAnswerId === rec.id) {
          await tx.compareAndSet("conversation", conv.id, conv.version, {
            ...conv,
            version: conv.version + 1,
            runningAnswerId: null,
            lastHandle: Math.max(conv.lastHandle, lastHandle),
          });
        }
        rec = next;
      });
    };

    const closed = (level3Done = true): Partial<AnswerRecord> =>
      level3Done ? { level3: "finished", finishedAt: iso() } : {};

    send({
      type: "turn",
      data: { answerId: rec.id, conversationId: rec.conversationId, turn: rec.turn },
    });

    const handles: HandleEntry[] = [];
    const sentences: SentenceEntry[] = [];
    let routed: string[] = [];
    let timedOut: string[] = [];
    let failed: string[] = [];
    let budgetSkipped: AnswerRecord["budgetSkipped"] = [];
    let toolSteps: ToolStepView[] = [];
    let toolStored: ReadonlyMap<string, StoredToolResult> = new Map();
    /** The steps as stored: each succeeded one with its redacted result (spec 039). */
    const toolRecords = (): ToolCallRecord[] =>
      toolSteps.map((s) => {
        const kept = toolStored.get(s.callId);
        return kept ? { ...s, ...kept } : s;
      });
    /** Plans this turn created: shown whatever the answer does, since they exist (spec 040). */
    let createdPlans: readonly CreatedPlan[] = [];
    /**
     * Spec 173 D7: a plan the turn proposed carries the turn's taint at the end of the turn, even
     * when it rose after the plan was made. Never lowers; a failure here leaves the plan as made.
     */
    const refreshPlanTaint = async (): Promise<void> => {
      const record = turn.record();
      if (!record || createdPlans.length === 0 || !opts.tools) return;
      const gate = opts.tools.services().gate;
      const next: CreatedPlan[] = [];
      for (const created of createdPlans) {
        if ((created.plan.taint?.reasons.length ?? 0) >= record.reasons.length) {
          next.push(created);
          continue;
        }
        try {
          next.push({ ...created, plan: await gate.taintPlan(created.plan.id, record) });
        } catch {
          next.push(created);
        }
      }
      createdPlans = next;
    };
    const planParts = (): DisplayPart[] =>
      buildPlanDisplays(
        createdPlans,
        (callId) => toolSteps.find((s) => s.callId === callId)?.handle ?? null,
      );
    /** The record patch and events for the blocks a turn that does not answer still shows. */
    const planPatch = (parts: readonly DisplayPart[]): Partial<AnswerRecord> =>
      parts.length > 0 ? { displays: [...parts] } : {};
    /** The record write the turn asked for (spec 040); kept whatever the answer does. */
    let confirmation: ConfirmationRecord | null = null;
    const confirmationPatch = (): Partial<AnswerRecord> => (confirmation ? { confirmation } : {});
    const sendConfirmation = (): void => {
      if (confirmation) send({ type: "confirmation", data: confirmationView(confirmation) });
    };
    const sourcesPatch = (): Partial<AnswerRecord> => ({
      sources: { routed, timedOut, failed },
      budgetSkipped,
      ...(toolSteps.length > 0 ? { toolCalls: toolRecords() } : {}),
      ...(turn.record() ? { guard: turn.record() as TaintRecord } : {}),
    });

    /** New handles keep their text only when cited; carried ones always keep it (FR-010). */
    const finalHandles = (): HandleEntry[] => {
      const cited = new Set(sentences.flatMap((s) => s.citations.map((x) => x.handle)));
      return handles.map((h) => (h.carried || cited.has(h.handle) ? h : { ...h, chunkText: null }));
    };

    /** `cutOff` is true only when the stream ended at the length limit (FR-033); a failed stream has none. */
    const abstain = async (
      reason: AbstainReason,
      retract: boolean,
      cutOff = false,
    ): Promise<TurnResult> => {
      await refreshPlanTaint();
      const parts = planParts();
      await finalize({
        ...sourcesPatch(),
        handles: finalHandles(),
        sentences,
        state: "abstained",
        retracted: retract,
        abstainReason: reason,
        cutOff,
        ...planPatch(parts),
        ...confirmationPatch(),
        ...closed(),
      });
      send({
        type: "abstain",
        data: {
          reason,
          searched: routed,
          retract,
          ...(reason === "guard-held-message" || reason === "guard-held-answer"
            ? { guardReasons: [...turn.reasons()] }
            : {}),
        },
      });
      sendGuard();
      for (const data of parts) send({ type: "display", data });
      sendConfirmation();
      return { answer: rec, level3: Promise.resolve(rec) };
    };

    const stopped = async (
      state: Extract<AnswerState, "model-unavailable" | "failed">,
      code: StreamErrorCode,
      message: string,
    ): Promise<TurnResult> => {
      // Released sentences stay as released; their open citations will never be judged.
      const settled = sentences.map((s) => ({
        ...s,
        citations: s.citations.map((x) =>
          x.level3 === "checking"
            ? { ...x, level3: "not-verified" as const, level3Reason: "stopped" as const }
            : x,
        ),
      }));
      for (const s of sentences) {
        for (const x of s.citations) {
          if (x.level3 === "checking") {
            send({
              type: "verdict",
              data: {
                handle: x.handle,
                sentenceIndex: s.index,
                level3: "not-verified",
                reason: "stopped",
              },
            });
          }
        }
      }
      await refreshPlanTaint();
      const parts = planParts();
      await finalize({
        ...sourcesPatch(),
        handles: finalHandles(),
        sentences: settled,
        state,
        ...planPatch(parts),
        ...confirmationPatch(),
        ...closed(),
      });
      sendGuard();
      for (const data of parts) send({ type: "display", data });
      sendConfirmation();
      send({ type: "error", data: { code, message } });
      return { answer: rec, level3: Promise.resolve(rec) };
    };

    try {
      // Stage one: the user's message, before any model call (spec 173 D5). A block stops the
      // turn; a flag taints it.
      if (turn.enabled) {
        const verdict = await turn.screen({
          stage: "input",
          text: rec.question,
          origin: { kind: "user" },
        });
        if (verdict.decision === "block") return await abstain("guard-held-message", false);
      }
      const earlier = await loadEarlier(c);
      // Handles cited in an earlier turn that was not retracted, with their stored text.
      const carriedByHandle = new Map<string, HandleEntry>();
      for (const a of earlier) {
        if (a.retracted) continue;
        for (const h of a.handles) {
          if (h.chunkText !== null && !carriedByHandle.has(h.handle))
            carriedByHandle.set(h.handle, h);
        }
      }
      const history: PriorTurn[] = earlier
        .filter((a) => a.state === "answered" && !a.retracted)
        .map((a) => ({ question: a.question, answer: a.sentences.map((s) => s.text).join(" ") }));

      const q = await runQuery(
        {
          sources: opts.sources,
          deadlineMs: opts.sourceDeadlineMs,
          clock,
          cache,
          entityNames: await entityNames(),
        },
        rec.question,
      );
      routed = [...q.routed];
      timedOut = [...q.timedOut];
      failed = [...q.failed];
      send({
        type: "sources",
        data: { searched: routed, timedOut, failed },
      });

      // The tool phase (spec 038): only with a model that calls tools and a non-empty chat set.
      let toolChunks: readonly ToolChunk[] = [];
      let toolPhaseStart: Date | null = null;
      let displayRequests: readonly DisplayRequest[] = [];
      let turnExt: readonly AnyOperation[] = [];
      let extNotice: ToolStepView | null = null;
      let priorSources: DisplaySource[] = [];
      // The view's ids, read again now through the services (spec 042 decision 5). They become
      // live chunks after the tool results, so the tool phase's handle numbering holds.
      let contextChunks: readonly ToolChunk[] = [];
      // Spec 094: what this turn's tools can do, as a live source after the context chunks.
      let capabilitiesChunks: readonly ToolChunk[] = [];
      // Spec 096 D5: the docs tools were offered on this turn, so the answer prompt carries rule 12.
      let docsOffered = false;
      // Spec 120 D2: the knowledge tools were offered, so the answer prompt carries rule 13.
      let knowledgeOffered = false;
      if (c.profile && c.context && opts.tools) {
        contextChunks = await readContextChunks(
          c.profile,
          c.context,
          opts.tools.registry,
          opts.tools.services(),
          c.actor,
          clock,
        );
      }
      if (opts.llm?.capabilities().toolCalling && opts.llm.completeWithTools && opts.tools) {
        const services = opts.tools.services();
        // A turn with a profile gets its own set; one without keeps the chat set (spec 042).
        // Pass-through tools (spec 078): the offered ones, read once now, so the set is fixed for
        // the turn. Nothing a tool returns can change it.
        const loaded = await loadExtOperations(services, { servers: "*" });
        const ext = loaded.operations;
        turnExt = ext;
        // The gateway cannot be reached (spec 171 D8): the turn goes on without `ext.*` tools, from
        // its knowledge sources and core tools, and one failed step says so.
        if (loaded.unavailable) {
          extNotice = {
            callId: "ext-unavailable",
            operation: "ext.unavailable",
            arguments: {},
            state: "failed",
            durationMs: 0,
            summary: EXT_UNAVAILABLE_NOTICE,
            handle: null,
          };
          send({ type: "tool", data: extNotice });
        }
        const offeredOps = c.profile
          ? [
              ...resolveProfileToolSet(
                opts.tools.registry,
                c.profile,
                portFeatures(services),
                undefined,
                ext,
              ).operations,
            ]
          : [
              ...resolveToolSet(
                opts.tools.registry,
                opts.tools.toolSet ?? CHAT_BASE_TOOL_SET,
                portFeatures(services),
              ),
              ...ext,
            ];
        // Policy may forbid a tool for this caller: it is not offered (ADR-0133 decision 6).
        const operations = await visibleOperations(services.authz, c.actor, offeredOps);
        docsOffered = operations.some((o) => o.id === DOCS_READ_OPERATION_ID);
        knowledgeOffered = operations.some((o) => o.id === KNOWLEDGE_SEARCH_OPERATION_ID);
        const capabilities = buildCapabilitiesChunk({ profile: c.profile, operations, clock });
        if (capabilities) capabilitiesChunks = [capabilities];
        if (operations.length > 0) {
          toolPhaseStart = clock();
          priorSources = displaySourcesOf(
            opts.tools.registry,
            earlier.flatMap((a) => a.toolCalls ?? []),
            turnExt,
          );
          const phase = await runToolPhase({
            llm: opts.llm,
            operations,
            services,
            actor: c.actor,
            surface: runOpts.surface ?? "ui",
            conversationId: rec.conversationId,
            turnId: rec.id,
            question: rec.question,
            sourceTitles: [...new Set([...contextChunks, ...q.chunks].map((n) => n.title))],
            deadline: new Date(toolPhaseStart.getTime() + answerDeadlineMs / 2),
            clock,
            lastHandle,
            priorSources,
            emit: (data) => send({ type: "tool", data }),
            turn,
            ...(c.profile
              ? {
                  scope: {
                    planKinds: c.profile.writes.planKinds,
                    intents: c.profile.intents,
                    preamble: c.profile.preamble,
                    ...(c.profile.limit ? { limit: c.profile.limit } : {}),
                  },
                  emitIntent: (data: UiIntentPart) => send({ type: "ui-intent", data }),
                }
              : {}),
          });
          toolChunks = phase.chunks;
          toolSteps = [...phase.steps];
          toolStored = phase.stored;
          displayRequests = phase.displayRequests;
          createdPlans = phase.createdPlans ?? [];
          await refreshPlanTaint();
          if (phase.confirmation) {
            const at = clock();
            confirmation = {
              id: newId("confirmation"),
              callId: phase.confirmation.callId,
              operation: phase.confirmation.operation,
              input: phase.confirmation.input,
              summary: phase.confirmation.summary,
              records: [...phase.confirmation.records],
              reasonRequired: phase.confirmation.reasonRequired,
              ...(phase.confirmation.mark === undefined ? {} : { mark: phase.confirmation.mark }),
              ...(phase.confirmation.entry === undefined
                ? {}
                : { entry: phase.confirmation.entry }),
              ...(phase.confirmation.diff === undefined ? {} : { diff: phase.confirmation.diff }),
              ...(phase.confirmation.note === undefined ? {} : { note: phase.confirmation.note }),
              state: "pending",
              requestedAt: at.toISOString(),
              expiresAt: new Date(at.getTime() + CONFIRMATION_TTL_MS).toISOString(),
              reason: null,
              settledAt: null,
            };
          }
        }
      }

      if (extNotice) toolSteps = [extNotice, ...toolSteps];

      // Plans this conversation created are read again now, so the model sees their current status.
      const toolHost = opts.tools;
      const planChunks = toolHost
        ? await rereadPlanChunks(() => toolHost.services().gate, earlier)
        : [];

      if (
        q.chunks.length === 0 &&
        toolChunks.length === 0 &&
        planChunks.length === 0 &&
        contextChunks.length === 0
      ) {
        // No model call. Every source down is a different fact from a source set with no answer.
        const down = routed.every((n) => timedOut.includes(n) || failed.includes(n));
        return await abstain(down && routed.length > 0 ? "sources-down" : "no-hits", false);
      }

      const alloc = allocateHandles<HandleEntry, QueryChunk>({
        lastHandle,
        carried: [...carriedByHandle.values()],
        // Tool results first: they take the live reserve before retrieved live chunks.
        newChunks: [
          ...toolChunks,
          ...contextChunks,
          ...capabilitiesChunks,
          ...planChunks,
          ...q.chunks,
        ],
        isLive: (n) => n.kind === "live",
        // A live chunk is never a duplicate: a re-read carries a new as-of time.
        sameAs: (h, n) =>
          n.kind === "document" &&
          h.source === n.source &&
          h.itemId === n.itemId &&
          h.ref.version === n.ref.version &&
          h.chunkText === n.text,
      });
      lastHandle = alloc.lastHandle;
      // Each step learns the handle its result got; the settled step is sent again with it.
      if (toolSteps.length > 0) {
        const handleOfItem = new Map(alloc.added.map((n) => [n.itemId, n.handle]));
        toolSteps = toolSteps.map((s) => {
          const handle = handleOfItem.get(`${s.operation}/${s.callId}`) ?? null;
          if (handle === null) return s;
          const withHandle = { ...s, handle };
          send({ type: "tool", data: withHandle });
          return withHandle;
        });
      }
      // The blocks the model asked for, built now that each result's handle is final.
      const shown =
        displayRequests.length > 0 && opts.tools
          ? buildDisplays(displayRequests, [
              ...priorSources,
              ...displaySourcesOf(opts.tools.registry, toolRecords(), turnExt),
            ])
          : [];
      // Created plans show themselves; all blocks follow the order of the calls that made them.
      const composeDisplays = (): DisplayPart[] =>
        createdPlans.length > 0
          ? [...shown, ...planParts()].sort(
              (a, b) =>
                toolSteps.findIndex((s) => `display-${s.callId}` === a.id) -
                toolSteps.findIndex((s) => `display-${s.callId}` === b.id),
            )
          : shown;
      let displays = composeDisplays();
      // One entry per item the budget skipped, in rank order (spec 021).
      const seen = new Set<string>();
      budgetSkipped = alloc.skipped.flatMap((n) => {
        const key = `${n.source}\u0000${n.itemId}`;
        if (seen.has(key)) return [];
        seen.add(key);
        return [{ source: n.source, itemId: n.itemId, kind: n.kind }];
      });
      handles.push(
        ...alloc.carried.map((h) => ({ ...h, carried: true })),
        ...alloc.added.map(
          (n): HandleEntry => ({
            handle: n.handle,
            source: n.source,
            itemId: n.itemId,
            ref: n.ref,
            updatedAt: n.updatedAt,
            kind: n.kind,
            title: n.title,
            chunkText: n.text,
            carried: false,
          }),
        ),
      );

      if (!opts.llm) {
        const names = handles.map((h) => `${h.title} (${h.source})`).join("; ");
        return await stopped(
          "model-unavailable",
          "model-unavailable",
          `The model is unavailable. Retrieved sources without an answer: ${names}`,
        );
      }

      const supplied = new Map(handles.map((h) => [h.handle, h.chunkText]));
      const handleOf = new Map(handles.map((h) => [h.handle, h]));
      const promptChunks: PromptChunk[] = handles.map((h) => ({
        handle: h.handle,
        source: h.source,
        title: h.title,
        kind: h.kind,
        version: h.ref.version,
        text: h.chunkText ?? "",
      }));
      const messages = buildAnswerMessages({
        question: rec.question,
        chunks: promptChunks,
        history,
        ...(toolChunks.length > 0 || contextChunks.length > 0 ? { toolOutput: true } : {}),
        ...(c.profile
          ? {
              viewNote: viewNoteOf(c.profile),
              viewPlanKinds: c.profile.writes.planKinds,
              refused: refusedLines(toolSteps),
              canNavigate: true,
            }
          : {}),
        ...(createdPlans.length > 0 || confirmation ? { planOutput: true } : {}),
        ...(capabilitiesChunks.length > 0 ? { capabilities: true } : {}),
        ...(docsOffered ? { docsTools: true } : {}),
        ...(knowledgeOffered ? { knowledgeTools: true } : {}),
      });

      const splitter = createSentenceSplitter();
      let noSupport = false;
      const release = (text: string): void => {
        if (noSupport) return;
        if (text.includes(NO_SUPPORTED_ANSWER)) {
          noSupport = true;
          return;
        }
        // A heading makes no claim: a label with no citations, never flagged uncited.
        const heading = isHeadingLine(text);
        const checked = heading
          ? {
              text: stripHeading(text),
              uncited: false,
              droppedMarkers: 0,
              citations: [],
              inferred: false,
              disagreement: null,
            }
          : checkSentence(text, supplied);
        if (checked.text.trim() === "") return;
        const disagreement = checked.disagreement
          ? { ...checked.disagreement, live: liveSideOf(checked.disagreement, handles) }
          : undefined;
        const entry: SentenceEntry = {
          index: sentences.length,
          text: checked.text,
          uncited: checked.uncited,
          droppedMarkers: checked.droppedMarkers,
          heading,
          // Level 3 is still checking: kinds decide now, and the judge settles it later.
          provenance: deriveProvenance(
            {
              heading,
              citations: checked.citations.map((x) => ({
                handle: x.handle,
                level3: x.level2 === "fail" ? ("unsupported" as const) : ("checking" as const),
              })),
              inferred: checked.inferred,
              ...(disagreement ? { disagreement } : {}),
            },
            handles,
          ),
          ...(disagreement ? { disagreement } : {}),
          // A quote that fails level 2 marks its citation unsupported before display.
          citations: checked.citations.map((x) => ({
            ...x,
            level3: x.level2 === "fail" ? ("unsupported" as const) : ("checking" as const),
            level3Reason: null,
          })),
        };
        sentences.push(entry);
        send({ type: "sentence", data: sentenceView(entry, handleOf) });
      };

      let streamError: unknown = null;
      let cutOff = false;
      let finished = false;
      let chunks: ReturnType<LlmProviderPort["stream"]> | null = null;
      // Close the model stream; an error from the close never changes the turn's outcome.
      const closeStream = async (): Promise<void> => {
        if (finished || chunks === null) return;
        finished = true;
        try {
          await chunks.return({ stopReason: "stop" });
        } catch {
          // Ignored on purpose.
        }
      };
      try {
        // A turn with a tool phase keeps its whole budget: the answer ends by the same deadline.
        const deadline = new Date((toolPhaseStart ?? clock()).getTime() + answerDeadlineMs);
        chunks = opts.llm.stream({
          purpose: "answer",
          messages,
          maxTokens: ANSWER_MAX_TOKENS,
          deadline,
        });
        // Manual loop: the generator's return value says how the model stopped (FR-033).
        for (;;) {
          const step = await chunks.next();
          if (step.done) {
            finished = true;
            cutOff = step.value?.stopReason === "length";
            break;
          }
          let stop = false;
          for (const s of splitter.push(step.value)) {
            release(s);
            if (noSupport) {
              stop = true;
              break;
            }
          }
          if (stop) {
            await closeStream();
            break;
          }
        }
        if (!noSupport) for (const s of splitter.flush()) release(s);
      } catch (err) {
        streamError = err;
      } finally {
        await closeStream();
      }

      if (streamError !== null) {
        // Local-only mode refused the provider (spec 122 D3): say why.
        if (streamError instanceof NotLocalAddressError) {
          return await stopped("model-unavailable", "model-unavailable", streamError.message);
        }
        // A refused credential is a configuration fault, not an outage: say so (spec 022).
        if (isPortError(streamError, "Forbidden")) {
          return await stopped(
            "model-unavailable",
            "model-unavailable",
            "The model gateway refused its credentials. Check IP_LLM_API_KEY.",
          );
        }
        const unavailable =
          isPortError(streamError, "Unreachable") || isPortError(streamError, "Invalid");
        return await stopped(
          unavailable ? "model-unavailable" : "failed",
          unavailable ? "model-unavailable" : "internal",
          unavailable ? "The model is unavailable." : "The turn failed.",
        );
      }

      // Early abstention: the model said so before any sentence was released, or said nothing.
      // Headings make no claim: an answer of only headings abstains like an empty one (spec 016).
      const claims = sentences.filter((s) => !s.heading);
      if (claims.length === 0) return await abstain("no-support", sentences.length > 0, cutOff);
      // Late abstention: the answer is withdrawn (R6).
      if (noSupport) return await abstain("no-support", true, cutOff);
      const passing = claims.some((s) => s.citations.some((x) => x.level2 !== "fail"));
      if (!passing) {
        const attempted = claims.some((s) => s.droppedMarkers > 0 || s.citations.length > 0);
        return await abstain(attempted ? "all-citations-failed" : "uncited", true, cutOff);
      }

      // Stage three: the model's final text (spec 173 D5). A block withdraws the answer; a flag
      // taints the turn and puts a note on the message.
      if (turn.enabled) {
        const verdict = await turn.screen({
          stage: "output",
          text: sentences.map((x) => x.text).join(" "),
          origin: { kind: "model" },
        });
        if (verdict.decision === "block") return await abstain("guard-held-answer", true, cutOff);
        // A taint raised by the answer reaches the plans this turn proposed (spec 173 D7).
        if (verdict.decision === "flag" && createdPlans.length > 0) {
          await refreshPlanTaint();
          displays = composeDisplays();
        }
      }

      const open = sentences.some((s) => s.citations.some((x) => x.level3 === "checking"));
      await finalize({
        ...sourcesPatch(),
        handles: finalHandles(),
        sentences,
        state: "answered",
        cutOff,
        ...(displays.length > 0 ? { displays } : {}),
        ...confirmationPatch(),
        ...(open ? { level3: "running" as const } : closed()),
      });
      const answered = rec;
      // Blocks follow the answer text, and only an answer that stands shows them.
      sendGuard();
      for (const data of displays) send({ type: "display", data });
      sendConfirmation();
      if (!open) return { answer: answered, level3: Promise.resolve(answered) };
      const llm = opts.llm;
      const level3 = judgeAnswer(
        {
          store,
          llm,
          clock,
          deadlineMs: judgeDeadlineMs,
          concurrency: opts.judgeConcurrency ?? JUDGE_CONCURRENCY,
          ...(opts.judgeMaxTokens === undefined ? {} : { maxTokens: opts.judgeMaxTokens }),
          ...(opts.onJudgeUnparsed === undefined ? {} : { onUnparsed: opts.onJudgeUnparsed }),
        },
        answered,
        (v) => send({ type: "verdict", data: v }),
      ).catch((e: unknown) => {
        try {
          opts.onJudgeError?.({ answerId: answered.id, code: isPortError(e) ? e.code : "unknown" });
        } catch {
          // A failing hook must not break the turn.
        }
        return answered;
      });
      inflight.add(level3);
      void level3.finally(() => inflight.delete(level3));
      return { answer: answered, level3 };
    } catch {
      // Anything unexpected: record `failed` and free the conversation. A store that is down
      // leaves the turn for the start-up sweep.
      try {
        return await stopped("failed", "internal", "The turn failed.");
      } catch {
        send({ type: "error", data: { code: "internal", message: "The turn failed." } });
        return { answer: rec, level3: Promise.resolve(rec) };
      }
    }
  };

  const freshness: Qa["freshness"] = async (actor, answerId) => {
    if (parseId(answerId)?.type !== "answer") throw new QaError("not-found", "no such answer");
    const answer = await getAnswerRecord(store, answerId);
    if (!answer) throw new QaError("not-found", "no such answer");
    assertMayRead(actor, answer.actorKey, "answer");
    const entries = await answerFreshness(
      { sources: opts.sources, deadlineMs: opts.sourceDeadlineMs, clock },
      answer,
    );
    // The newest result per citation is kept on the record for the engine Retrieval tab (spec 084).
    await storeFreshness(store, answerId, entries, clock());
    return entries;
  };

  return {
    claim,
    run,
    freshness,
    async idle() {
      while (inflight.size > 0) await Promise.allSettled([...inflight]);
    },
  };
};
