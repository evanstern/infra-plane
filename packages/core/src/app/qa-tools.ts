// The tool phase of a Q&A turn (spec 038, ADR-0023). Before the answer is streamed, a model with
// tool calling may call read operations from the chat tool set. Each call runs through
// invokeOperation (so it is audited as the asking actor, via the assistant, in this conversation
// and turn), and each result becomes a live chunk that the answer path handles like any other.
//
// A call that cannot run (unknown tool, bad arguments, refusal, a port error) is a failed step
// whose reason goes back to the model; the turn goes on. The phase ends when the model says it is
// done, after `maxCalls` calls, or at its deadline. Tool output is data, never instructions.
import {
  APP_TOP_LEVEL_SECTIONS,
  type ConfirmationEntry,
  type ConfirmationRecordRow,
  type DiffPayload,
  entityPagePath,
  matchAppPage,
  type NavigableEntityKind,
  type ToolStepView,
  type UiIntent,
  type UiIntentPart,
} from "@infra-plane/contracts";
import { z } from "zod";

type NavigateEntity = { kind: NavigableEntityKind; key: string; tab?: string | undefined };

import type { GuardNote } from "@infra-plane/contracts";
import type { Actor, AuditGuard, AuditSurface } from "../domain/audit.js";
import { redact, redactSecrets } from "../domain/redact.js";
import type {
  LlmProviderPort,
  ToolCall,
  ToolDefinition,
  ToolResult,
  ToolRound,
} from "../ports/llm-provider.js";
import { profilesAllowingPlanKind } from "./assist/profiles.js";
import { confirmationExtras } from "./confirmation-view.js";
import { makeDisplaySource } from "./displays.js";
import {
  fenceFlagged,
  noteOf,
  offTurnGuard,
  type TurnGuard,
  withheldContent,
} from "./guard/taint.js";
import { DOCS_READ_OPERATION_ID } from "./operations/docs.js";
import { invokeOperation } from "./operations/invoke.js";
import { KNOWLEDGE_SEARCH_OPERATION_ID } from "./operations/knowledge-search.js";
import { APPLY_CHANGE_OPERATION_ID, PLAN_CHANGE_OPERATION_ID } from "./operations/plans.js";
import { createRegistry } from "./operations/registry.js";
import { SHOW_OPERATION_ID } from "./operations/show.js";
import {
  type AnyOperation,
  confirmedAtOf,
  type DisplayHost,
  type DisplayRequest,
  type DisplaySource,
  type OperationServices,
  type RecordPreview,
} from "./operations/types.js";
import { intentOfOperation } from "./operations/ui.js";
import type { CreatedPlan } from "./plan-display.js";
import { buildToolMessages } from "./qa-prompts.js";
import type { QueryChunk } from "./qa-query.js";
import { planJson } from "./surface-views.js";
import { storeResult } from "./tool-results.js";

/** Tool calls a turn may run (ADR-0023 decision 6). */
export const MAX_TOOL_CALLS = 8;
/** The audit reason and step text when the chat asks for an operation it may never call. */
export const NOT_CALLABLE_FROM_CHAT = "not callable from chat";
/**
 * True for `apply_change` and for any `change` operation other than `plan_change` (ADR-0022
 * item 7): the chat proposes plans, and an apply is the operator's click on the plan page. Checked
 * by id and by effect, so a misconfigured set cannot offer one.
 */
export const isRefusedInChat = (id: string, op: AnyOperation | undefined): boolean =>
  id === APPLY_CHANGE_OPERATION_ID ||
  // A `change` pass-through tool only proposes an `ext.call` plan (spec 078 D5); it never runs.
  (op !== undefined &&
    op.ext === undefined &&
    op.effect === "change" &&
    op.id !== PLAN_CHANGE_OPERATION_ID);

/** The audit reason and step text for a call the view's profile does not allow (spec 042). */
export const NOT_ALLOWED_ON_VIEW = "not allowed on this view";

/** What the view's profile allows a turn to do (spec 042); absent on a turn with no profile. */
export interface ToolPhaseScope {
  /** Plan kinds a `plan_change` may propose here. */
  readonly planKinds: readonly string[];
  /** UI intents the page performs here. */
  readonly intents: readonly UiIntent[];
  /** What the view is for, two or three sentences, told to the model. */
  readonly preamble?: string;
  /** The profile's one-sentence limit, told to the model. */
  readonly limit?: string;
}

/**
 * Tool names on the wire: providers accept letters, digits, `_` and `-` only, so `ui.filter` is
 * sent as `ui_filter` and read back as the operation id.
 */
/** Where a plan kind can be proposed, by view name (spec 092): "VM page", or none. */
export const proposedFromSentence = (kind: string): string => {
  const pages = profilesAllowingPlanKind(kind).map((n) => `${n} page`);
  return pages.length > 0
    ? `A ${kind} plan can be proposed from: ${pages.join(", ")}.`
    : `No page proposes a ${kind} plan in chat.`;
};

export const wireToolName = (id: string): string => id.replace(/\./g, "_");

/** Characters of redacted JSON a tool result keeps. */
export const TOOL_OUTPUT_CAP = 8000;
export const TOOL_CUT_MARKER = `\n[cut: the output was longer than ${TOOL_OUTPUT_CAP} characters]`;
const TOOL_STEP_MAX_TOKENS = 1000;

/** A tool result as a chunk, before it gets a handle; `callId` ties it to its step. */
export interface ToolChunk extends QueryChunk {
  readonly callId: string;
}

export interface ToolPhaseInput {
  readonly llm: LlmProviderPort;
  /** The resolved chat tool set, fixed for the turn. */
  readonly operations: readonly AnyOperation[];
  readonly services: OperationServices;
  /** The asking actor: the signed-in operator, or the agent on MCP. */
  readonly actor: Actor;
  readonly surface: AuditSurface;
  readonly conversationId: string;
  /** The answer id. */
  readonly turnId: string;
  readonly question: string;
  /** Titles of the chunks retrieval found, so the model knows what documents already cover. */
  readonly sourceTitles: readonly string[];
  /** The tool phase ends at this time. */
  readonly deadline: Date;
  readonly clock: () => Date;
  readonly maxCalls?: number;
  /** The conversation's last handle number: this turn's results get the handles after it. */
  readonly lastHandle?: number;
  /** Stored results of earlier turns of the conversation that `show` may name (spec 039). */
  readonly priorSources?: readonly DisplaySource[];
  /** Called for each step when it starts (`running`) and again when it settles. */
  readonly emit: (step: ToolStepView) => void;
  /** The view's profile limits (spec 042). Absent: the legacy chat turn. */
  readonly scope?: ToolPhaseScope;
  /** Called with each valid UI intent; the browser applies it. Nothing is written. */
  readonly emitIntent?: (part: UiIntentPart) => void;
  /** The turn's guard (spec 173): screens each result, holds the taint. Absent: no guard. */
  readonly turn?: TurnGuard;
}

/** What a succeeded step keeps on the record (spec 039): server-only. */
export interface StoredToolResult {
  readonly result: unknown;
  readonly resultCut: boolean;
  readonly asOf: string;
}

/** A record write the model asked for, before it has an id and an expiry (spec 040). */
export interface PendingConfirmation {
  readonly callId: string;
  readonly operation: string;
  readonly input: unknown;
  readonly summary: string;
  readonly records: readonly ConfirmationRecordRow[];
  readonly reasonRequired: boolean;
  /** "run" when the operation starts an agent run (spec 053 D3). */
  readonly mark?: "run";
  /** Spec 072: what the operation's preview adds (the exact entry, the diff, a note). */
  readonly entry?: ConfirmationEntry;
  readonly diff?: DiffPayload;
  readonly note?: string;
}

export interface ToolPhaseResult {
  /** The record write awaiting the operator's confirm; the phase stopped after asking for it. */
  readonly confirmation?: PendingConfirmation;
  /** The valid `show` calls, in order; projected once the turn's handles are final. */
  readonly displayRequests: readonly DisplayRequest[];
  /** The redacted structured result of each succeeded step, by call id. Never sent to a client. */
  readonly stored: ReadonlyMap<string, StoredToolResult>;
  readonly chunks: readonly ToolChunk[];
  /** The valid UI intents of the turn, in call order (spec 042). Recorded, never run. */
  readonly intents?: readonly UiIntentPart[];
  /** Plans the turn's `plan_change` calls created, read back from the store (spec 040). */
  readonly createdPlans?: readonly CreatedPlan[];
  /** One settled step per call, in call order. `handle` is null until the answer path sets it. */
  readonly steps: readonly ToolStepView[];
}

/** Redacted JSON of a value, cut at the cap with a marker. */
export const capToolOutput = (value: unknown): string => {
  const json = redactSecrets(JSON.stringify(redact(value)) ?? "null");
  return json.length > TOOL_OUTPUT_CAP ? json.slice(0, TOOL_OUTPUT_CAP) + TOOL_CUT_MARKER : json;
};

/** A document's own text for a chunk: secrets redacted, cut at the same cap as a tool result. */
const capToolText = (text: string): string => {
  const clean = redactSecrets(text);
  return clean.length > TOOL_OUTPUT_CAP ? clean.slice(0, TOOL_OUTPUT_CAP) + TOOL_CUT_MARKER : clean;
};

/** Plans re-read on a later turn (spec 040 decision 6). */
export const MAX_PLAN_REREADS = 4;

/**
 * The plans a conversation created, newest first, from the plan blocks of its earlier turns.
 * At most `MAX_PLAN_REREADS`, each once.
 */
export const createdPlanIds = (
  earlier: readonly {
    readonly displays?: readonly { kind: string; payload?: unknown }[] | undefined;
  }[],
): string[] => {
  const ids: string[] = [];
  for (const a of [...earlier].reverse()) {
    for (const d of [...(a.displays ?? [])].reverse()) {
      const id = d.kind === "plan" ? (d.payload as { planId?: unknown } | undefined)?.planId : null;
      if (typeof id === "string" && !ids.includes(id)) ids.push(id);
    }
  }
  return ids.slice(0, MAX_PLAN_REREADS);
};

/**
 * A live chunk per plan the conversation created, read through the gate now, so the model sees the
 * plan's current status (approved, applied, failed) rather than what it remembers. A plan that
 * cannot be read adds nothing. Not an operation call: nothing is audited or shown.
 */
export const rereadPlanChunks = async (
  gate: () => { getPlan(id: string): Promise<import("../domain/plan.js").PlanRecord> },
  earlier: Parameters<typeof createdPlanIds>[0],
): Promise<ToolChunk[]> => {
  const chunks: ToolChunk[] = [];
  const ids = createdPlanIds(earlier);
  // The services are touched only for a conversation that created plans.
  if (ids.length === 0) return chunks;
  for (const id of ids) {
    try {
      const plan = await gate().getPlan(id);
      chunks.push({
        callId: `reread-${id}`,
        source: "live:get_plan",
        itemId: `get_plan/${id}`,
        title: `get_plan · ${id}`,
        ref: { locator: "tool:get_plan", version: plan.updatedAt, url: null },
        updatedAt: plan.updatedAt,
        kind: "live",
        text: capToolOutput(planJson(plan)),
      });
    } catch {
      // Gone or unreadable: the earlier block stands, and the model is not given a stale status.
    }
  }
  return chunks;
};

/** What the model is told about each operation: name, description, JSON Schema of the input. */
export const toolDefinitions = (ops: readonly AnyOperation[]): ToolDefinition[] =>
  ops.map((op) => {
    let schema: Record<string, unknown> = { type: "object", properties: {} };
    // A pass-through tool carries its server's own schema (spec 078 D7).
    if (op.inputJsonSchema) {
      return {
        name: wireToolName(op.id),
        description: op.description,
        inputSchema: { ...op.inputJsonSchema },
      };
    }
    try {
      const { $schema: _s, ...rest } = z.toJSONSchema(op.input, { io: "input" }) as Record<
        string,
        unknown
      >;
      schema = rest;
    } catch {
      // An input with no JSON Schema form is offered as an open object; the zod parse still runs.
    }
    return { name: wireToolName(op.id), description: op.description, inputSchema: schema };
  });

const summaryOf = (value: Record<string, unknown>): string => {
  for (const [key, v] of Object.entries(value)) {
    if (Array.isArray(v)) return `${v.length} ${key}`;
  }
  const n = Object.keys(value).length;
  return n === 1 ? "1 field" : `${n} fields`;
};

const oneLine = (text: string, max = 160): string => {
  const flat = redactSecrets(text).replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

const validTime = (iso: string | null): string | null =>
  iso !== null && Number.isFinite(Date.parse(iso)) ? new Date(iso).toISOString() : null;

export const runToolPhase = async (input: ToolPhaseInput): Promise<ToolPhaseResult> => {
  const { llm, operations, clock } = input;
  const turn = input.turn ?? offTurnGuard;
  const maxCalls = input.maxCalls ?? MAX_TOOL_CALLS;
  const chunks: ToolChunk[] = [];
  const steps: ToolStepView[] = [];
  const stored = new Map<string, StoredToolResult>();
  const displayRequests: DisplayRequest[] = [];
  const createdPlans: CreatedPlan[] = [];
  const intents: UiIntentPart[] = [];
  /** The record write a call asked for; set at most once, and it ends the phase. */
  const asked: { pending: PendingConfirmation | null } = { pending: null };
  if (!llm.completeWithTools || operations.length === 0) {
    return { chunks, steps, stored, displayRequests };
  }

  const registry = createRegistry(operations);
  const tools = toolDefinitions(operations);
  const messages = buildToolMessages({
    question: input.question,
    sourceTitles: input.sourceTitles,
    canShow: operations.some((o) => o.id === SHOW_OPERATION_ID),
    docsTools: operations.some((o) => o.id === DOCS_READ_OPERATION_ID),
    knowledgeTools: operations.some((o) => o.id === KNOWLEDGE_SEARCH_OPERATION_ID),
    canPlan: operations.some(
      (o) =>
        o.id === PLAN_CHANGE_OPERATION_ID ||
        (o.effect === "record" && o.direct !== true) ||
        (o.ext !== undefined && o.effect === "change"),
    ),
    ...(input.scope?.preamble ? { preamble: input.scope.preamble } : {}),
    ...(input.scope?.limit ? { viewLimit: input.scope.limit } : {}),
  });
  const idOfWire = new Map(operations.map((o) => [wireToolName(o.id), o.id]));
  const rounds: ToolRound[] = [];
  /** Times each provider call id has appeared this turn. */
  const usedIds = new Map<string, number>();
  const showOffered = operations.some((o) => o.id === SHOW_OPERATION_ID);

  // What `show` may name: earlier turns' stored results, and this turn's as they come in. This
  // turn's handles are known ahead: results become chunks in call order, each taking the next
  // number after the conversation's last (the answer path allocates them in that order, tool
  // chunks first). A result the budget leaves out gets no handle, and its request shows nothing.
  const sources = new Map<string, DisplaySource>(
    (input.priorSources ?? []).map((s) => [s.handle, s]),
  );
  let currentCallId = "";
  const host: DisplayHost = {
    lookup: (handle) => sources.get(handle) ?? null,
    request: (req) => displayRequests.push({ ...req, callId: currentCallId }),
  };

  /** Runs one call; returns the settled step, the text for the model and a chunk when it made one. */
  const runCall = async (
    call: ToolCall,
  ): Promise<{ step: ToolStepView; result: ToolResult; chunk: ToolChunk | null }> => {
    const startedAt = clock();
    currentCallId = call.id;
    const args = redact(call.arguments);
    const running: ToolStepView = {
      callId: call.id,
      operation: call.name,
      arguments: args,
      state: "running",
      durationMs: null,
      summary: null,
      handle: null,
    };
    input.emit(running);
    const settle = (
      state: ToolStepView["state"],
      summary: string,
      chunk: ToolChunk | null,
      content: string,
      guard?: GuardNote,
    ) => {
      const step: ToolStepView = {
        ...running,
        state,
        durationMs: Math.max(0, clock().getTime() - startedAt.getTime()),
        summary,
        handle: null,
        ...(guard ? { guard } : {}),
      };
      return {
        step,
        result: {
          callId: call.id,
          name: wireToolName(call.name),
          ok: state === "succeeded",
          content,
        },
        chunk,
      };
    };

    /** Audits a call the chat may not make as refused, then settles its step. */
    const refuse = async (reason: string, content: string) => {
      const planId =
        typeof (call.arguments as { planId?: unknown } | null)?.planId === "string"
          ? (call.arguments as { planId: string }).planId
          : null;
      try {
        await input.services.audit.record({
          kind: "change",
          actor: input.actor,
          surface: input.surface,
          tool: call.name,
          target: null,
          args: args,
          planId,
          outcome: "refused",
          reason,
          via: "assistant",
          conversationId: input.conversationId,
          turnId: input.turnId,
          ...(turn.auditMark() ? { guard: turn.auditMark() as AuditGuard } : {}),
        });
      } catch (err) {
        const why = oneLine(err instanceof Error ? err.message : "the call could not run");
        return settle("failed", why, null, `error: ${why}`);
      }
      return settle("refused", reason, null, content);
    };

    const known = registry.get(call.name);
    if (isRefusedInChat(call.name, known)) {
      return refuse(
        NOT_CALLABLE_FROM_CHAT,
        `refused (forbidden): ${call.name} is ${NOT_CALLABLE_FROM_CHAT}; propose a plan with plan_change and the operator applies it`,
      );
    }

    // A plan the view may not propose is refused and audited (spec 042 decision 3).
    if (known && call.name === PLAN_CHANGE_OPERATION_ID && input.scope) {
      const action = (call.arguments as { action?: unknown } | null)?.action;
      if (action !== undefined && !input.scope.planKinds.includes(String(action))) {
        return refuse(
          NOT_ALLOWED_ON_VIEW,
          `refused (forbidden): plan_change ${String(action).slice(0, 40)} is ${NOT_ALLOWED_ON_VIEW}; the plan kinds here are ${input.scope.planKinds.join(", ") || "none"}. ${proposedFromSentence(String(action).slice(0, 40))} Tell the operator it was refused and where to propose it; do not offer to draft it here.`,
        );
      }
    }

    // A UI intent never runs (spec 042 decision 6): it is checked against the view's declared
    // intents, recorded as this step, and sent to the browser. Nothing is written or audited.
    if (known?.effect === "ui") {
      const intent = intentOfOperation(known.id);
      if (intent === null || !input.scope || !input.scope.intents.includes(intent)) {
        return refuse(
          NOT_ALLOWED_ON_VIEW,
          `refused (forbidden): ${call.name} is ${NOT_ALLOWED_ON_VIEW}`,
        );
      }
      const parsed = known.input.safeParse(call.arguments);
      if (!parsed.success) {
        const reason = oneLine(
          parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; "),
        );
        return settle(
          "failed",
          `invalid arguments: ${reason}`,
          null,
          `invalid arguments: ${reason}`,
        );
      }
      let data: unknown = parsed.data;
      if (intent === "navigate") {
        // Spec 095: the browser gets a path some page serves, never one the model composed.
        const nav = parsed.data as { to?: string; entity?: NavigateEntity };
        const to = nav.entity
          ? entityPagePath(nav.entity.kind, nav.entity.key, nav.entity.tab)
          : (nav.to ?? null);
        if (to === null || matchAppPage(to) === null) {
          const asked = nav.entity
            ? `${nav.entity.kind} ${oneLine(nav.entity.key, 60)}${nav.entity.tab ? ` ${oneLine(nav.entity.tab, 40)}` : ""}`
            : oneLine(String(nav.to), 100);
          return refuse(
            "page not found",
            `refused (not_found): no page serves ${asked}; use the entity form, or one of: ${APP_TOP_LEVEL_SECTIONS.join(", ")}. Tell the operator in one sentence that the page was not found.`,
          );
        }
        data = { to };
      }
      const part = { callId: call.id, intent, input: data } as UiIntentPart;
      intents.push(part);
      try {
        input.emitIntent?.(part);
      } catch {
        // A broken client must not stop the turn.
      }
      return settle(
        "succeeded",
        `view: ${intent} ${oneLine(JSON.stringify(redact(parsed.data)), 100)}`,
        null,
        "Sent to the page; nothing was written on the server and the page applies it only if this view supports it. Do not say it is done; say you asked the page.",
      );
    }

    // A `record` call does not run (spec 040): its preview becomes a pending confirmation and the
    // phase ends. Nothing is written before the operator confirms.
    if (known?.effect === "record" && known.direct !== true) {
      const parsed = known.input.safeParse(call.arguments);
      if (!parsed.success) {
        const reason = oneLine(
          parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; "),
        );
        return settle(
          "failed",
          `invalid arguments: ${reason}`,
          null,
          `invalid arguments: ${reason}`,
        );
      }
      if (!known.preview) {
        return refuse(
          "a record operation without a preview cannot be confirmed",
          `refused (unsupported): ${call.name} cannot be confirmed in chat`,
        );
      }
      let preview: RecordPreview;
      try {
        preview = await known.preview(
          { services: input.services, actor: input.actor },
          parsed.data,
        );
      } catch (err) {
        const reason = oneLine(err instanceof Error ? err.message : "the preview failed");
        return settle("failed", reason, null, `error: ${reason}`);
      }
      const draft: PendingConfirmation = {
        callId: call.id,
        operation: known.id,
        input: parsed.data,
        summary: oneLine(preview.summary, 300),
        records: preview.records.map((r) => ({
          kind: r.kind,
          id: r.id,
          label: oneLine(r.label),
          ...(r.state === undefined ? {} : { state: r.state }),
        })),
        reasonRequired: preview.reasonRequired,
        ...(known.mark === undefined ? {} : { mark: known.mark }),
        ...confirmationExtras(preview),
      };
      asked.pending = draft;
      return settle(
        "succeeded",
        `awaiting confirmation: ${draft.summary}`,
        null,
        "Nothing was written. The operator was shown a confirmation listing the records; the " +
          "write happens only if they confirm. Do not say it was done; say it awaits their confirmation.",
      );
    }

    let outcome: Awaited<ReturnType<typeof invokeOperation>>;
    try {
      outcome = await invokeOperation(registry, call.name, call.arguments, {
        services: input.services,
        actor: input.actor,
        surface: input.surface,
        via: "assistant",
        conversationId: input.conversationId,
        turnId: input.turnId,
        displays: host,
        turn,
      });
    } catch (err) {
      // The audit log could not take the intent entry, so the operation did not run.
      const reason = oneLine(err instanceof Error ? err.message : "the call could not run");
      return settle("failed", reason, null, `error: ${reason}`);
    }

    switch (outcome.kind) {
      case "ok": {
        let text = capToolOutput(outcome.value);
        const op = registry.get(call.name);
        // `show` reads nothing: its answer is the request, not a source.
        if (call.name === SHOW_OPERATION_ID) {
          const shown = outcome.value as { handle?: unknown; kind?: unknown };
          return settle(
            "succeeded",
            `showing ${String(shown.handle)} as ${String(shown.kind)}`,
            null,
            text,
          );
        }
        const proposesPlan =
          call.name === PLAN_CHANGE_OPERATION_ID ||
          (op?.ext !== undefined && op.effect === "change");
        // The guard screens the result after redaction and before the model reads it (spec 173
        // D5). The plan a proposal created is our own record, not untrusted text, so it is not
        // screened here. A block withholds the result; a flag lets it through inside a data fence.
        let flagged: GuardNote | undefined;
        if (turn.enabled && !proposesPlan) {
          const parsedForDoc = op?.input.safeParse(call.arguments);
          const docOf = op?.evidence?.document;
          const docText =
            docOf && parsedForDoc?.success
              ? docOf(parsedForDoc.data, outcome.value)?.text
              : undefined;
          const verdict = await turn.screen({
            stage: "tool_result",
            text: docText === undefined ? text : `${text}\n${capToolText(docText)}`,
            origin: { kind: "tool", id: call.name },
            tool: call.name,
          });
          if (verdict.decision === "block") {
            const why = verdict.reasons[0]?.code ?? "guard";
            return settle(
              "refused",
              `held back by the guard: ${why}`,
              null,
              withheldContent(verdict.reasons),
              noteOf(verdict),
            );
          }
          if (verdict.decision === "flag") {
            flagged = noteOf(verdict);
            text = fenceFlagged(text, verdict.reasons);
          }
        }
        if (proposesPlan && typeof outcome.value.id === "string") {
          // The block is built from the plan as stored, not from what the model asked for.
          try {
            createdPlans.push({
              callId: call.id,
              plan: await input.services.gate.getPlan(outcome.value.id),
            });
          } catch {
            // No block; the step and its result stand.
          }
        }
        const parsed = op?.input.safeParse(call.arguments);
        const target = op?.evidence && parsed?.success ? op.evidence.target(parsed.data) : null;
        const asOf =
          validTime(op?.evidence?.asOf?.(outcome.value) ?? null) ??
          validTime(confirmedAtOf(outcome.value)) ??
          startedAt.toISOString();
        // An operation that declares a document result (spec 096 D4) is cited as a document with
        // the version its source gives; a result with no document to cite makes no chunk.
        const doc = op?.evidence?.document;
        const documented = doc && parsed?.success ? doc(parsed.data, outcome.value) : null;
        const chunk: ToolChunk | null = doc
          ? documented
            ? {
                callId: call.id,
                source: documented.source,
                itemId: documented.itemId,
                title: documented.title,
                ref: { locator: documented.locator, version: documented.version, url: null },
                updatedAt: validTime(documented.updatedAt ?? null) ?? asOf,
                kind: "document",
                text:
                  documented.text === undefined
                    ? text
                    : flagged
                      ? fenceFlagged(capToolText(documented.text), flagged.reasons)
                      : capToolText(documented.text),
              }
            : null
          : {
              callId: call.id,
              source: `live:${call.name}`,
              itemId: `${call.name}/${call.id}`,
              title: target ? `${call.name} · ${target}` : call.name,
              ref: { locator: `tool:${call.name}`, version: asOf, url: null },
              updatedAt: asOf,
              kind: "live",
              text,
            };
        const kept = storeResult(outcome.value);
        stored.set(call.id, { result: kept.result, resultCut: kept.cut, asOf });
        const handle = `S${(input.lastHandle ?? 0) + chunks.length + 1}`;
        const source = makeDisplaySource({
          op,
          handle,
          callId: call.id,
          arguments: args,
          result: kept.result,
          asOf,
        });
        if (source) sources.set(handle, source);
        // A pass-through result is shown to the operator as the table or text it is, whatever the
        // model does next (spec 078 D6): the server builds the block from the stored result.
        if (source && op?.ext !== undefined) displayRequests.push({ callId: call.id, handle });
        const hint =
          showOffered && source
            ? `\n[handle ${handle}: call show with this handle to show the result as a ${source.display.kinds.join(" or ")} block]`
            : "";
        return settle("succeeded", summaryOf(outcome.value), chunk, text + hint, flagged);
      }
      case "refused": {
        const reason = oneLine(outcome.detail);
        return settle("refused", reason, null, `refused (${outcome.code}): ${reason}`);
      }
      case "failed": {
        const reason = oneLine(outcome.reason);
        return settle("failed", reason, null, `error (${outcome.code}): ${reason}`);
      }
      case "invalid": {
        const reason = oneLine(
          outcome.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; "),
        );
        return settle(
          "failed",
          `invalid arguments: ${reason}`,
          null,
          `invalid arguments: ${reason}`,
        );
      }
      case "unknown-operation":
        return settle(
          "failed",
          "no such tool",
          null,
          `error: no tool named ${call.name}; the tools are ${operations.map((o) => o.id).join(", ")}`,
        );
      case "unauthenticated":
        return settle("failed", "not signed in", null, "error: the call has no signed-in actor");
    }
  };

  while (steps.length < maxCalls && clock().getTime() < input.deadline.getTime()) {
    let reply: Awaited<ReturnType<NonNullable<LlmProviderPort["completeWithTools"]>>>;
    try {
      reply = await llm.completeWithTools({
        messages,
        tools,
        rounds,
        maxTokens: TOOL_STEP_MAX_TOKENS,
        deadline: input.deadline,
      });
    } catch {
      // A model that fails here ends the tool phase; the answer path meets the same fault itself.
      break;
    }
    if (reply.kind === "done" || reply.calls.length === 0) break;
    // Calls beyond the limit are not run; the loop ends below, so the model is not asked again.
    const calls = reply.calls.slice(0, maxCalls - steps.length);
    const results: ToolResult[] = [];
    for (const call of calls) {
      // A provider may reuse a call id across rounds; the step gets a unique id, the model's round
      // keeps the provider's own (spec 092 D1).
      const seen = (usedIds.get(call.id) ?? 0) + 1;
      usedIds.set(call.id, seen);
      const stepId = seen === 1 ? call.id : `${call.id}~${seen}`;
      const { step, result, chunk } = await runCall({
        ...call,
        id: stepId,
        name: idOfWire.get(call.name) ?? call.name,
      });
      steps.push(step);
      results.push({ ...result, callId: call.id });
      if (chunk) chunks.push(chunk);
      input.emit(step);
      // A record request ends the phase; calls after it in this round do not run.
      if (asked.pending) break;
    }
    rounds.push({ calls, results });
    if (asked.pending) break;
  }
  return {
    chunks,
    steps,
    stored,
    displayRequests,
    ...(intents.length > 0 ? { intents } : {}),
    ...(createdPlans.length > 0 ? { createdPlans } : {}),
    ...(asked.pending ? { confirmation: asked.pending } : {}),
  };
};
