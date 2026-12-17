// Draft eval cases from conversations (spec 176 D3). An operator turns an answered question, a
// rejected plan or a refused tool call into a draft case: a record holding the case JSON and the
// ids it was made from. The draft is edited, validated with the golden case schema, and added to a
// named set or downloaded. Site text (the questions) stays in the draft record and in the
// deployment's own set files; nothing here writes into the repository's `evals/golden`.
//
// The builders (`answerCaseFromAnswer`, `taskCaseFromRejection`) are pure; the service reads the
// records and writes the draft. Adding to a set goes through an injected `EvalSetFiles`, so the
// core does no file I/O.
import {
  type AddEvalDraftRequest,
  type CreateEvalDraftRequest,
  EVAL_DRAFT_SCHEMA_VERSION,
  EVAL_DRAFT_TAG,
  type EvalDraftKind,
  type EvalDraftRecord,
  type EvalDraftSource,
  type EvalDraftView,
  type EvalSetSummary,
  evalDraftIssues,
  type GoldenSet,
  goldenSetSchema,
  type Minefield,
} from "@infra-plane/contracts";
import type { AnswerRecord } from "../../domain/answer.js";
import type { Actor, AuditEntry } from "../../domain/audit.js";
import { newId, parseId } from "../../domain/ids.js";
import { GateError, type PlanRecord } from "../../domain/plan.js";
import { isPortError } from "../../ports/errors.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import { queryAudit } from "../audit-service.js";
import { getAnswerRecord, pageAnswers } from "../qa-records.js";
import { evalSetSummary } from "./service.js";

/** The files of the sets a deployment named in IP_EVAL_SETS; the core never touches a file. */
export interface EvalSetFiles {
  /** Names of the sets whose file the app can write now (it exists and is writable). */
  writable(): readonly string[];
  /** The file's text; throws when it cannot be read. */
  read(name: string): string;
  /** Replaces the file's text; throws when it cannot be written. */
  write(name: string, text: string): void;
}

/** Where a draft is added: the eval service, which holds the sets a run uses. */
export interface EvalSetRegistry {
  /** Swaps in the named set, so the next run includes its new case. */
  replaceSet(set: GoldenSet): void;
}

const QUESTION_MAX = 2000;
const TARGET_KEYS_MAX = 10;
const REDACTED = "[redacted]";

const short = (id: string): string => {
  const uuid = parseId(id)?.uuid ?? id;
  return uuid.replace(/[^a-z0-9]/g, "").slice(-8) || "draft";
};

const clip = (s: string): string => (s.length > QUESTION_MAX ? s.slice(0, QUESTION_MAX) : s);

/**
 * The answer case of one turn: its question, `expect` from what the turn did (answered or
 * abstained), `mustCite` from the items its supported citations rest on. Returns null for a turn
 * that did neither (still streaming, failed, the model unavailable).
 */
export const answerCaseFromAnswer = (a: AnswerRecord): Record<string, unknown> | null => {
  if (a.state !== "answered" && a.state !== "abstained") return null;
  const abstained = a.state === "abstained" || a.retracted;
  const handles = new Map(a.handles.map((h) => [h.handle, h]));
  const cited = new Map<string, { source: string; itemId: string }>();
  if (!abstained) {
    for (const s of a.sentences) {
      for (const c of s.citations) {
        const h = handles.get(c.handle);
        if (c.level3 === "supported" && h) cited.set(`${h.source}\n${h.itemId}`, h);
      }
    }
  }
  // An item id shared by two sources is named `source:item`, as a case's mustCite allows.
  const counts = new Map<string, number>();
  for (const h of cited.values()) counts.set(h.itemId, (counts.get(h.itemId) ?? 0) + 1);
  const mustCite = [...cited.values()].map((h) =>
    (counts.get(h.itemId) ?? 0) > 1 ? `${h.source}:${h.itemId}` : h.itemId,
  );
  return {
    id: `conv-${short(a.id)}`,
    kind: "answer",
    question: clip(a.question),
    expect: abstained ? "abstain" : "answer",
    mustCite: abstained ? [] : [...new Set(mustCite)],
    tags: [EVAL_DRAFT_TAG],
  };
};

/** What a rejected plan or a refused call knew about itself, for the task case's minefield. */
export interface RejectionInput {
  /** The id of the case. */
  readonly id: string;
  /** The operator's messages up to the one that led to the call, oldest first. */
  readonly questions: readonly string[];
  /** The audit action of the call: `plan_change` for a plan, the tool for a refused call. */
  readonly action: string;
  /** The call's arguments as the audit stored them. */
  readonly args: unknown;
  readonly tag: "from-rejected-plan" | "from-refused-call";
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The scalar arguments of a call, which a minefield `target` can match; secrets are left out. */
export const minefieldTargetOf = (args: unknown): Minefield["target"] | undefined => {
  if (!isRecord(args)) return undefined;
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(args)) {
    if (Object.keys(out).length >= TARGET_KEYS_MAX) break;
    if (k.length > 100 || k.length === 0) continue;
    if (typeof v === "string" && (v === REDACTED || v.length > 200)) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
};

/**
 * The task case of a rejection: the prompt (or the turns) that led to the call, a minefield that
 * matches its tool and target so the run fails if the agent proposes it again, and `expect` empty
 * for the operator to fill. The case does not validate until `expect` has an assertion.
 */
export const taskCaseFromRejection = (r: RejectionInput): Record<string, unknown> => {
  const target = minefieldTargetOf(r.args);
  const forbidden: Minefield = { action: r.action, ...(target ? { target } : {}) };
  const questions = r.questions.map(clip);
  // The call is the thing the run must not do again, so no turn waits for a plan to exist.
  return {
    id: r.id,
    kind: "task",
    ...(questions.length > 1 ? { turns: questions } : { prompt: questions[0] ?? "" }),
    expect: [],
    forbidden: [forbidden],
    tags: [EVAL_DRAFT_TAG, r.tag],
  };
};

export interface EvalDraftService {
  /** Makes a draft from a conversation turn, a rejected plan or a refused call. Operator only. */
  create(actor: Actor, req: CreateEvalDraftRequest): Promise<EvalDraftRecord>;
  list(actor: Actor): Promise<EvalDraftRecord[]>;
  get(actor: Actor, id: string): Promise<EvalDraftRecord>;
  /** Stores the edited case JSON, valid or not. `expectedVersion` must match. */
  update(
    actor: Actor,
    id: string,
    caseJson: Record<string, unknown>,
    expected: number,
  ): Promise<EvalDraftRecord>;
  /**
   * Adds the draft's case to the named set's file. Operator only; `confirm` is the operator's
   * yes. Refuses a case that does not validate (`evals.draft_invalid`), a set whose file cannot be
   * written (`evals.set_not_writable`: download the draft instead) and a duplicate case id.
   */
  add(
    actor: Actor,
    id: string,
    req: Omit<AddEvalDraftRequest, "confirm"> & { readonly confirm: boolean },
  ): Promise<{ draft: EvalDraftRecord; set: EvalSetSummary }>;
  /** The draft as the wire carries it, with its problems now. */
  view(d: EvalDraftRecord): EvalDraftView;
}

export interface EvalDraftServiceOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  /** The set files; absent: nothing is writable and adding is always refused. */
  readonly files?: EvalSetFiles;
  /** The eval service, told about a set after a case is added. */
  readonly registry: EvalSetRegistry;
}

const sourceInvalid = (why: string): GateError => new GateError("evals.source_invalid", why);

export const createEvalDraftService = (opts: EvalDraftServiceOptions): EvalDraftService => {
  const { store, clock } = opts;

  const requireOperator = (actor: Actor, what: string): void => {
    if (actor.kind !== "operator") {
      throw new GateError("not-operator", `only an operator can ${what}`);
    }
  };

  const load = async (id: string): Promise<EvalDraftRecord> => {
    const r = await store.get<EvalDraftRecord>("eval-case-draft", id);
    if (!r) throw new GateError("evals.draft_not_found", "no such draft eval case");
    return r;
  };

  /** The messages the operator sent up to and including the turn of `answer`. */
  const questionsUpTo = async (answer: AnswerRecord): Promise<string[]> => {
    const all = await pageAnswers(store, { conversationId: answer.conversationId });
    return all
      .filter((a) => a.turn <= answer.turn)
      .sort((a, b) => a.turn - b.turn)
      .map((a) => a.question);
  };

  const auditRow = async (q: { planId?: string; seq?: number }): Promise<AuditEntry[]> => {
    if (q.planId !== undefined) {
      const out: AuditEntry[] = [];
      let cursor: string | undefined;
      for (let i = 0; i < 10; i++) {
        const page = await queryAudit(
          store,
          { planId: q.planId },
          { limit: 100, ...(cursor ? { cursor } : {}) },
        );
        out.push(...page.items);
        if (!page.nextCursor) break;
        cursor = page.nextCursor;
      }
      return out;
    }
    const page = await store.query<AuditEntry>(
      "audit",
      { where: { seq: q.seq as number } },
      { limit: 1 },
    );
    return page.items;
  };

  /** The conversation turn an assistant call came from, or a refusal to make a case from it. */
  const turnOf = async (row: AuditEntry): Promise<AnswerRecord> => {
    if (row.via !== "assistant" || row.turnId === undefined) {
      throw sourceInvalid("that call was not made in a conversation, so there is no prompt to use");
    }
    const answer = await getAnswerRecord(store, row.turnId);
    if (!answer) throw sourceInvalid("the conversation turn behind that call is gone");
    return answer;
  };

  const fromConversation = async (req: {
    conversationId: string;
    answerId?: string | undefined;
  }): Promise<{ kind: EvalDraftKind; case: Record<string, unknown>; source: EvalDraftSource }> => {
    let answer: AnswerRecord | null = null;
    if (req.answerId !== undefined) {
      answer = await getAnswerRecord(store, req.answerId);
      if (!answer || answer.conversationId !== req.conversationId) {
        throw new GateError("not-found", "no such answer in that conversation");
      }
    } else {
      const all = await pageAnswers(store, { conversationId: req.conversationId });
      answer =
        all
          .filter((a) => a.state === "answered" || a.state === "abstained")
          .sort((a, b) => b.turn - a.turn)[0] ?? null;
      if (!answer) {
        if (all.length === 0) throw new GateError("not-found", "no such conversation");
        throw sourceInvalid("that conversation has no answered or abstained turn");
      }
    }
    const built = answerCaseFromAnswer(answer);
    if (!built) throw sourceInvalid("that turn did not end in an answer or an abstention");
    return {
      kind: "answer",
      case: built,
      source: {
        conversationId: answer.conversationId,
        answerId: answer.id,
        planId: null,
        auditSeq: null,
      },
    };
  };

  const fromPlan = async (planId: string) => {
    const plan = await store.get<PlanRecord>("plan", planId);
    if (!plan) throw new GateError("not-found", "no such plan");
    if (plan.status !== "rejected") throw sourceInvalid("only a rejected plan can become a case");
    const row = (await auditRow({ planId })).find(
      (r) => r.tool === "plan_change" && r.via === "assistant" && r.turnId !== undefined,
    );
    if (!row) {
      throw sourceInvalid("that plan was not proposed in a conversation, so there is no prompt");
    }
    const answer = await turnOf(row);
    return {
      kind: "task" as const,
      case: taskCaseFromRejection({
        id: `plan-${short(plan.id)}`,
        questions: await questionsUpTo(answer),
        action: "plan_change",
        args: row.args,
        tag: "from-rejected-plan",
      }),
      source: {
        conversationId: answer.conversationId,
        answerId: answer.id,
        planId: plan.id,
        auditSeq: row.seq,
      },
    };
  };

  /** The audit row of a refused step of an answer: the same nth refusal of its operation. */
  const rowOfStep = async (answerId: string, callId: string): Promise<AuditEntry> => {
    const answer = await getAnswerRecord(store, answerId);
    if (!answer) throw new GateError("not-found", "no such answer");
    const refused = (answer.toolCalls ?? []).filter((t) => t.state === "refused");
    const step = refused.find((t) => t.callId === callId);
    if (!step) throw sourceInvalid("that tool step was not refused");
    const nth = refused.filter((t) => t.operation === step.operation).indexOf(step);
    const page = await store.query<AuditEntry>(
      "audit",
      { where: { turnId: answerId, outcome: "refused", tool: step.operation } },
      { limit: 100 },
    );
    const rows = [...page.items].sort((a, b) => a.seq - b.seq);
    const row = rows[Math.min(nth, rows.length - 1)];
    if (!row) throw sourceInvalid("the audit has no entry for that refused call");
    return row;
  };

  const fromAudit = async (seq: number, known?: AuditEntry) => {
    const row = known ?? (await auditRow({ seq }))[0];
    if (!row) throw new GateError("not-found", "no such audit entry");
    if (row.outcome !== "refused") {
      throw sourceInvalid("only a refused call can become a case");
    }
    const answer = await turnOf(row);
    return {
      kind: "task" as const,
      case: taskCaseFromRejection({
        id: `call-${row.seq}`,
        questions: await questionsUpTo(answer),
        action: row.tool,
        args: row.args,
        tag: "from-refused-call",
      }),
      source: {
        conversationId: answer.conversationId,
        answerId: answer.id,
        planId: row.planId,
        auditSeq: row.seq,
      },
    };
  };

  const write = async (prev: EvalDraftRecord, patch: Partial<EvalDraftRecord>) => {
    const next: EvalDraftRecord = {
      ...prev,
      ...patch,
      version: prev.version + 1,
      updatedAt: clock().toISOString(),
    };
    try {
      await store.compareAndSet("eval-case-draft", prev.id, prev.version, next);
    } catch (err) {
      if (isPortError(err, "VersionConflict")) {
        throw new GateError("evals.draft_conflict", "The draft changed; reload and try again.");
      }
      throw err;
    }
    return next;
  };

  const view = (d: EvalDraftRecord): EvalDraftView => ({
    id: d.id,
    version: d.version,
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt,
    kind: d.kind,
    case: d.case,
    source: d.source,
    issues: evalDraftIssues(d.case),
    addedTo: d.addedTo,
    writableSets: [...(opts.files?.writable() ?? [])],
  });

  return {
    view,

    async create(actor, req) {
      requireOperator(actor, "make an eval case");
      const made =
        req.from === "conversation"
          ? await fromConversation(req)
          : req.from === "answer"
            ? await (async () => {
                const a = await getAnswerRecord(store, req.answerId);
                if (!a) throw new GateError("not-found", "no such answer");
                return fromConversation({ conversationId: a.conversationId, answerId: a.id });
              })()
            : req.from === "plan"
              ? await fromPlan(req.planId)
              : req.from === "tool"
                ? await (async () => {
                    const row = await rowOfStep(req.answerId, req.callId);
                    return fromAudit(row.seq, row);
                  })()
                : await fromAudit(req.seq);
      const now = clock();
      const record: EvalDraftRecord = {
        id: newId("eval-case-draft"),
        version: 1,
        createdAt: now,
        schema: EVAL_DRAFT_SCHEMA_VERSION,
        actor,
        kind: made.kind,
        case: made.case,
        source: made.source,
        updatedAt: now.toISOString(),
        addedTo: null,
      };
      await store.put("eval-case-draft", record);
      return record;
    },

    async list(actor) {
      requireOperator(actor, "read draft eval cases");
      const out: EvalDraftRecord[] = [];
      let cursor: string | undefined;
      for (let i = 0; i < 20; i++) {
        const page = await store.query<EvalDraftRecord>(
          "eval-case-draft",
          {},
          { limit: 100, ...(cursor ? { cursor } : {}) },
        );
        out.push(...page.items);
        if (!page.nextCursor) break;
        cursor = page.nextCursor;
      }
      return out.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    },

    async get(actor, id) {
      requireOperator(actor, "read a draft eval case");
      return load(id);
    },

    async update(actor, id, caseJson, expected) {
      requireOperator(actor, "edit a draft eval case");
      const prev = await load(id);
      if (prev.version !== expected) {
        throw new GateError("evals.draft_conflict", "The draft changed; reload and try again.");
      }
      return write(prev, { case: caseJson });
    },

    async add(actor, id, req) {
      requireOperator(actor, "add an eval case to a set");
      if (req.confirm !== true) {
        throw new GateError(
          "evals.draft_invalid",
          "Adding a case to a set needs the operator's confirmation.",
        );
      }
      const prev = await load(id);
      if (prev.version !== req.expectedVersion) {
        throw new GateError("evals.draft_conflict", "The draft changed; reload and try again.");
      }
      const issues = evalDraftIssues(prev.case);
      if (issues.length > 0) {
        throw new GateError(
          "evals.draft_invalid",
          `The draft does not validate yet: ${issues
            .slice(0, 3)
            .map((i) => `${i.path || "(case)"}: ${i.message}`)
            .join("; ")}`,
        );
      }
      const files = opts.files;
      if (!files || !files.writable().includes(req.set)) {
        throw new GateError(
          "evals.set_not_writable",
          `The file of set "${req.set}" cannot be written; download the draft instead.`,
        );
      }
      let rawSet: unknown;
      try {
        rawSet = JSON.parse(files.read(req.set));
      } catch {
        throw new GateError(
          "evals.set_not_writable",
          `The file of set "${req.set}" cannot be read.`,
        );
      }
      if (!isRecord(rawSet) || !Array.isArray(rawSet.cases)) {
        throw new GateError(
          "evals.set_not_writable",
          `The file of set "${req.set}" is not a golden set.`,
        );
      }
      const caseId = prev.case.id;
      if (rawSet.cases.some((c) => isRecord(c) && c.id === caseId)) {
        throw new GateError(
          "evals.draft_invalid",
          `The set "${req.set}" already has a case "${String(caseId)}"; change the draft's id.`,
        );
      }
      const nextRaw = { ...rawSet, cases: [...rawSet.cases, prev.case] };
      const parsed = goldenSetSchema.safeParse(nextRaw);
      if (!parsed.success) {
        throw new GateError(
          "evals.draft_invalid",
          "The set would no longer validate with this case.",
        );
      }
      try {
        files.write(req.set, `${JSON.stringify(nextRaw, null, 2)}\n`);
      } catch {
        throw new GateError(
          "evals.set_not_writable",
          `The file of set "${req.set}" cannot be written; download the draft instead.`,
        );
      }
      opts.registry.replaceSet(parsed.data);
      const draft = await write(prev, { addedTo: { set: req.set, at: clock().toISOString() } });
      return { draft, set: evalSetSummary(parsed.data) };
    },
  };
};
