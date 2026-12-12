// The runbook service (spec 118): reads runbooks through the document service, and records a run
// as one `runbook-run` record with a step per cell. A step runs one operation through
// `invokeOperation`, so the audit trail and every gate are the ones an operator's own call meets.
// Reads run at once; a record or change step only previews until the operator confirms, and a step
// that makes a plan waits (`waiting-plan`) until the plan settles. Only an operator starts or
// steps a run (D7); agents read.
import {
  RUNBOOK_RAW_MAX,
  type RunbookCellView,
  type RunbookListView,
  type RunbookRunView,
  type RunbookStepPreview,
  type RunbookStepResult,
  type RunbookStepState,
  type RunbookStepView,
  type RunbookView,
} from "@infra-plane/contracts";
import type { Actor, AuditSurface } from "../../domain/audit.js";
import { newId } from "../../domain/ids.js";
import { effectiveStatus, GateError, type PlanRecord } from "../../domain/plan.js";
import { redact, redactSecrets } from "../../domain/redact.js";
import { isPortError } from "../../ports/errors.js";
import type { RecordStorePort, StoredRecord } from "../../ports/record-store.js";
import type { DocumentRead, DocumentService } from "../documents.js";
import { invokeOperation } from "../operations/invoke.js";
import type { OperationRegistry } from "../operations/registry.js";
import { DEFAULT_AGENT_TOOL_SET } from "../operations/tool-sets.js";
import type { OperationServices } from "../operations/types.js";
import { OperationRefusal } from "../operations/types.js";
import { type ParsedCell, parseRunbook, substitute, withDerived } from "./parse.js";

/** Operations a cell may name: the default tool set, minus applying a plan (D2). */
const NEVER_IN_A_CELL = new Set(["apply_change"]);
const CAS_ATTEMPTS = 5;
const RUNS_PAGE = 100;
const ERROR_MESSAGE_MAX = 500;
const SUMMARY_MAX = 300;

export interface RunbookStepRecord {
  readonly index: number;
  readonly title: string | null;
  readonly tool: string | null;
  readonly effect: "read" | "ui" | "record" | "change" | null;
  readonly state: RunbookStepState;
  readonly input: Record<string, unknown> | null;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
  readonly summary: string | null;
  readonly raw: string | null;
  readonly rawTruncated: boolean;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly auditEntryId: string | null;
  readonly planId: string | null;
  readonly planState: string | null;
  readonly skipReason: string | null;
  readonly invalid: boolean;
}

export interface RunbookRunRecord extends StoredRecord {
  readonly runbookId: string;
  readonly runbookTitle: string;
  readonly source: string;
  readonly docVersion: string;
  readonly params: Readonly<Record<string, string>>;
  readonly startedBy: Actor;
  readonly startedAt: string;
  readonly finishedAt: string | null;
  readonly state: "open" | "finished";
  readonly steps: readonly RunbookStepRecord[];
  readonly updatedAt: string;
}

export interface RunbookCallContext {
  readonly actor: Actor;
  readonly surface: AuditSurface;
}

export interface RunbookService {
  /** The runbooks the sources hold, with their runnable step counts and last run. */
  list(): Promise<RunbookListView>;
  /** Null when no source has the document. */
  get(id: string): Promise<RunbookView | null>;
  /** The newest runs of a runbook, or of all runbooks. */
  runs(q?: { runbookId?: string; limit?: number }): Promise<RunbookRunView[]>;
  /** Throws GateError not-found. Also settles steps whose plan has been decided. */
  getRun(runId: string): Promise<RunbookRunView>;
  /** Throws GateError not-operator, not-found, bad-input. */
  start(
    ctx: RunbookCallContext,
    input: { runbookId: string; params?: Readonly<Record<string, string>> | undefined },
  ): Promise<RunbookRunView>;
  /** Throws GateError not-operator, not-found, precheck-failed. */
  runStep(
    ctx: RunbookCallContext,
    runId: string,
    req: {
      step?: number | undefined;
      toNextWrite?: boolean | undefined;
      confirm?: boolean | undefined;
      reason?: string | undefined;
    },
  ): Promise<RunbookStepResult>;
  /** Throws GateError not-operator, not-found, precheck-failed. */
  skipStep(
    ctx: RunbookCallContext,
    runId: string,
    step: number,
    reason: string,
  ): Promise<RunbookRunView>;
}

export interface RunbookServiceOptions {
  readonly store: RecordStorePort;
  readonly documents: DocumentService;
  readonly registry: OperationRegistry;
  readonly services: () => OperationServices;
  readonly clock: () => Date;
}

const allowedTools: ReadonlySet<string> = new Set(
  DEFAULT_AGENT_TOOL_SET.operations.filter((id) => !NEVER_IN_A_CELL.has(id)),
);

export const createRunbookService = (opts: RunbookServiceOptions): RunbookService => {
  const { store, documents, registry, clock } = opts;

  const toolReason = (tool: string): string | null => {
    const op = registry.get(tool);
    if (!op) return `unknown tool "${tool}"`;
    if (!allowedTools.has(tool))
      return `"${tool}" is not in the default tool set, so a cell cannot run it`;
    if (op.effect === "ui") return `"${tool}" only shapes a display, so a cell cannot run it`;
    return null;
  };

  const parse = (text: string) => parseRunbook(text, toolReason);

  const effectOf = (tool: string | null) =>
    tool === null ? null : (registry.get(tool)?.effect ?? null);

  const cellView = (c: ParsedCell): RunbookCellView => ({
    index: c.index,
    title: c.title,
    tool: c.tool,
    input: c.input,
    valid: c.reason === null,
    reason: c.reason,
    effect: c.reason === null ? effectOf(c.tool) : null,
    line: c.line,
  });

  const runbookView = (doc: DocumentRead): RunbookView => {
    const p = parse(doc.text);
    return {
      id: doc.id,
      title: doc.title,
      source: doc.source,
      locator: doc.locator,
      url: doc.url,
      version: doc.version,
      updatedAt: doc.updatedAt,
      params: p.params.map((x) => ({ ...x })),
      paramsError: p.paramsError,
      segments: p.segments.map((s) =>
        s.kind === "prose" ? s : { kind: "cell" as const, cell: cellView(s.cell) },
      ),
      runnableSteps: p.cells.filter((c) => c.reason === null).length,
      invalidSteps: p.cells.filter((c) => c.reason !== null).length,
      truncated: doc.truncated,
    };
  };

  const requireOperator = (actor: Actor): void => {
    if (actor.kind !== "operator") {
      throw new GateError("not-operator", "only an operator starts or steps a runbook run");
    }
  };

  const loadRecord = async (id: string): Promise<RunbookRunRecord> => {
    const r = await store.get<RunbookRunRecord>("runbook-run", id);
    if (!r) throw new GateError("not-found", `no such runbook run: ${id}`);
    return r;
  };

  const save = async (
    cur: RunbookRunRecord,
    patch: (r: RunbookRunRecord) => RunbookRunRecord,
  ): Promise<RunbookRunRecord> => {
    let base = cur;
    for (let attempt = 0; ; attempt++) {
      const next = { ...patch(base), version: base.version + 1, updatedAt: clock().toISOString() };
      try {
        await store.compareAndSet("runbook-run", base.id, base.version, next);
        return next;
      } catch (e) {
        if (!isPortError(e, "VersionConflict") || attempt >= CAS_ATTEMPTS) {
          if (isPortError(e, "VersionConflict")) {
            throw new GateError("stale-version", "the run changed while it was being updated");
          }
          throw e;
        }
        base = await loadRecord(base.id);
      }
    }
  };

  const patchStep = (
    r: RunbookRunRecord,
    index: number,
    patch: Partial<RunbookStepRecord>,
  ): RunbookRunRecord => ({
    ...r,
    steps: r.steps.map((s) => (s.index === index ? { ...s, ...patch } : s)),
  });

  const isDone = (s: RunbookStepRecord): boolean =>
    s.state === "succeeded" || s.state === "skipped";

  /** The step the operator may run next: the first not done, when it can be run or retried. */
  const nextOf = (r: RunbookRunRecord): number | null => {
    if (r.state === "finished") return null;
    const s = r.steps.find((x) => !isDone(x));
    return s && (s.state === "pending" || s.state === "failed") ? s.index : null;
  };

  const withFinish = async (
    ctx: RunbookCallContext | null,
    r: RunbookRunRecord,
  ): Promise<RunbookRunRecord> => {
    if (r.state === "finished" || !r.steps.every(isDone)) return r;
    const finishedAt = clock().toISOString();
    const done = await save(r, (x) => ({ ...x, state: "finished", finishedAt }));
    const skipped = done.steps.filter((s) => s.state === "skipped").length;
    await opts.services().audit.record({
      kind: "change",
      actor: ctx?.actor ?? done.startedBy,
      surface: ctx?.surface ?? "ui",
      tool: "runbook.run.finished",
      target: targetOf(done),
      args: {
        runbookTitle: done.runbookTitle,
        outcome: "ok",
        steps: done.steps.length,
        skipped,
      },
      outcome: "succeeded",
    });
    return done;
  };

  const targetOf = (r: RunbookRunRecord): Record<string, unknown> => ({
    runId: r.id,
    runbookId: r.runbookId,
    ...(r.params.entity ? { entity: r.params.entity } : {}),
  });

  /** Reads the plan of each waiting step and settles the ones that were decided. */
  const settlePlans = async (r: RunbookRunRecord): Promise<RunbookRunRecord> => {
    let cur = r;
    for (const s of r.steps) {
      if (s.state !== "waiting-plan" || s.planId === null) continue;
      let plan: PlanRecord | null = null;
      try {
        plan = await opts.services().gate.getPlan(s.planId);
      } catch (e) {
        if (!(e instanceof GateError && e.code === "not-found")) continue;
      }
      const status = plan === null ? "missing" : effectiveStatus(plan, clock());
      if (status === s.planState) continue;
      const at = clock().toISOString();
      if (plan !== null && status === "applied" && plan.outcome === "succeeded") {
        cur = await save(cur, (x) =>
          patchStep(x, s.index, {
            state: "succeeded",
            planState: status,
            finishedAt: at,
            summary: `${s.summary ?? "Plan"} Applied.`.slice(0, SUMMARY_MAX),
          }),
        );
      } else if (status === "pending" || status === "approved" || status === "applying") {
        cur = await save(cur, (x) => patchStep(x, s.index, { planState: status }));
      } else {
        cur = await save(cur, (x) =>
          patchStep(x, s.index, {
            state: "failed",
            planState: status,
            finishedAt: at,
            errorCode: `plan.${status}`,
            errorMessage:
              plan?.outcomeMessage?.slice(0, ERROR_MESSAGE_MAX) ?? `the plan ended ${status}`,
          }),
        );
      }
    }
    return withFinish(null, cur);
  };

  const stepView = (s: RunbookStepRecord): RunbookStepView => ({ ...s });

  const runView = async (r: RunbookRunRecord): Promise<RunbookRunView> => {
    let currentVersion: string | null = null;
    try {
      currentVersion = (await documents.get(r.runbookId))?.version ?? null;
    } catch {
      currentVersion = null;
    }
    return {
      id: r.id,
      runbookId: r.runbookId,
      runbookTitle: r.runbookTitle,
      source: r.source,
      version: r.docVersion,
      params: { ...r.params },
      startedBy: r.startedBy,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
      state: r.state,
      steps: r.steps.map(stepView),
      documentChanged: currentVersion !== null && currentVersion !== r.docVersion,
      currentVersion,
      nextStep: nextOf(r),
    };
  };

  const queryRuns = async (
    where: Record<string, string>,
    limit: number,
  ): Promise<RunbookRunRecord[]> => {
    const res = await store.query<RunbookRunRecord>(
      "runbook-run",
      { where },
      { limit: Math.min(limit, RUNS_PAGE) },
    );
    return res.items;
  };

  const cut = (text: string): { text: string; truncated: boolean } =>
    text.length > RUNBOOK_RAW_MAX
      ? { text: text.slice(0, RUNBOOK_RAW_MAX), truncated: true }
      : { text, truncated: false };

  const summarize = (tool: string, value: Record<string, unknown>): string => {
    const planId = planIdOf(value);
    if (planId !== null) return `Proposed a plan (${tool}).`;
    const keys = Object.keys(value);
    for (const k of ["summary", "message", "status"]) {
      const v = value[k];
      if (typeof v === "string" && v !== "") return v.slice(0, SUMMARY_MAX);
    }
    for (const k of keys) {
      const v = value[k];
      if (Array.isArray(v)) return `${tool}: ${v.length} ${k}`;
    }
    return `${tool}: ${keys.length} field${keys.length === 1 ? "" : "s"} returned`;
  };

  const planIdOf = (value: Record<string, unknown>): string | null => {
    for (const k of ["id", "planId"]) {
      const v = value[k];
      if (typeof v === "string" && v.startsWith("urn:infra-plane:plan:")) return v;
    }
    return null;
  };

  const previewOf = async (
    ctx: RunbookCallContext,
    step: RunbookStepRecord,
  ): Promise<RunbookStepPreview> => {
    const op = registry.get(step.tool ?? "");
    if (!op || (op.effect !== "record" && op.effect !== "change")) {
      throw new GateError("precheck-failed", "this step does not write");
    }
    const effect = op.effect;
    if (effect === "record" && op.preview) {
      const p = await op.preview(
        { services: opts.services(), actor: ctx.actor },
        op.input.parse(step.input),
      );
      return {
        operation: op.id,
        summary: p.summary,
        effect,
        records: p.records.map((x) => ({ kind: x.kind, id: x.id, label: x.label })),
        reasonRequired: p.reasonRequired,
      };
    }
    const action = typeof step.input?.action === "string" ? step.input.action : null;
    return {
      operation: op.id,
      summary:
        action !== null
          ? `Propose a plan for ${action}. Nothing changes until you approve it on its plan page.`
          : `Run ${op.id}. Anything it changes goes through a plan you approve.`,
      effect,
      records: [],
      reasonRequired: false,
    };
  };

  /** Runs one step: claims it, calls the operation, records the outcome. */
  const execute = async (
    ctx: RunbookCallContext,
    r0: RunbookRunRecord,
    step: RunbookStepRecord,
    reason: string | undefined,
  ): Promise<RunbookRunRecord> => {
    const startedAt = clock().toISOString();
    let r = await save(r0, (x) =>
      patchStep(x, step.index, {
        state: "running",
        startedAt,
        finishedAt: null,
        summary: null,
        raw: null,
        rawTruncated: false,
        errorCode: null,
        errorMessage: null,
        planId: null,
        planState: null,
        auditEntryId: null,
      }),
    );
    let auditEntryId: string | null = null;
    let patch: Partial<RunbookStepRecord>;
    try {
      const out = await invokeOperation(registry, step.tool ?? "", step.input ?? {}, {
        services: opts.services(),
        actor: ctx.actor,
        surface: ctx.surface,
        targetExtra: { runId: r.id, step: step.index },
        onOutcomeEntry: (id) => {
          auditEntryId = id;
        },
        ...(reason === undefined ? {} : { reason }),
      });
      const finishedAt = clock().toISOString();
      if (out.kind === "ok") {
        const rawText = cut(JSON.stringify(redact(out.value), null, 2) ?? "");
        const planId = planIdOf(out.value);
        patch = {
          state: planId === null ? "succeeded" : "waiting-plan",
          finishedAt: planId === null ? finishedAt : null,
          summary: summarize(step.tool ?? "", out.value),
          raw: rawText.text,
          rawTruncated: rawText.truncated,
          planId,
          planState: planId === null ? null : "pending",
        };
      } else if (out.kind === "refused") {
        patch = {
          state: "failed",
          finishedAt,
          errorCode: out.code,
          errorMessage: redactSecrets(out.detail).slice(0, ERROR_MESSAGE_MAX),
        };
      } else if (out.kind === "failed") {
        patch = {
          state: "failed",
          finishedAt,
          errorCode: out.code,
          errorMessage: redactSecrets(out.reason).slice(0, ERROR_MESSAGE_MAX),
        };
      } else if (out.kind === "invalid") {
        patch = {
          state: "failed",
          finishedAt,
          errorCode: "bad-input",
          errorMessage: (out.issues[0]?.message ?? "the input is not valid").slice(
            0,
            ERROR_MESSAGE_MAX,
          ),
        };
      } else {
        patch = {
          state: "failed",
          finishedAt,
          errorCode: out.kind === "unauthenticated" ? "not-operator" : "not-found",
          errorMessage: "the step could not run",
        };
      }
    } catch (e) {
      patch = {
        state: "failed",
        finishedAt: clock().toISOString(),
        errorCode: e instanceof OperationRefusal ? e.code : "internal",
        errorMessage: redactSecrets(e instanceof Error ? e.message : "the step failed").slice(
          0,
          ERROR_MESSAGE_MAX,
        ),
      };
    }
    r = await save(r, (x) => patchStep(x, step.index, { ...patch, auditEntryId }));
    return withFinish(ctx, r);
  };

  const missingStepError = (): GateError =>
    new GateError("precheck-failed", "there is no step to run: the run is finished or waiting");

  return {
    async list() {
      const { hits, skipped } = await documents.listRunbooks();
      const runbooks: RunbookListView["runbooks"] = [];
      for (const h of hits) {
        const doc = await documents.get(h.id);
        if (!doc) continue;
        const p = parse(doc.text);
        const [last] = await queryRuns({ runbookId: h.id }, 1);
        runbooks.push({
          id: h.id,
          title: h.title,
          source: h.source,
          locator: h.locator,
          runnableSteps: p.cells.filter((c) => c.reason === null).length,
          invalidSteps: p.cells.filter((c) => c.reason !== null).length,
          lastRun: last ? { id: last.id, state: last.state, startedAt: last.startedAt } : null,
        });
      }
      return { runbooks, skipped };
    },

    async get(id) {
      const doc = await documents.get(id);
      return doc ? runbookView(doc) : null;
    },

    async runs(q) {
      const found = await queryRuns(
        q?.runbookId === undefined ? {} : { runbookId: q.runbookId },
        q?.limit ?? 20,
      );
      const out: RunbookRunView[] = [];
      for (const r of found) out.push(await runView(await settlePlans(r)));
      return out;
    },

    async getRun(runId) {
      return runView(await settlePlans(await loadRecord(runId)));
    },

    async start(ctx, input) {
      requireOperator(ctx.actor);
      const doc = await documents.get(input.runbookId);
      if (!doc) throw new GateError("not-found", `no such runbook: ${input.runbookId}`);
      const parsed = parse(doc.text);
      if (parsed.paramsError !== null) throw new GateError("bad-input", parsed.paramsError);
      const given = input.params ?? {};
      const declared = new Map(parsed.params.map((p) => [p.name, p]));
      for (const name of Object.keys(given)) {
        if (!declared.has(name) && name !== "entity" && name !== "vmid") {
          throw new GateError("bad-input", `the runbook has no parameter "${name}"`);
        }
      }
      const values: Record<string, string> = {};
      for (const p of parsed.params) {
        const v = (given[p.name] ?? "").trim() || p.default || "";
        if (v === "" && p.name !== "entity") {
          throw new GateError("bad-input", `parameter "${p.name}" needs a value`);
        }
        if (v !== "") values[p.name] = v;
      }
      for (const [k, v] of Object.entries(given))
        if (!declared.has(k) && v.trim() !== "") values[k] = v.trim();
      const all = withDerived(values);
      const now = clock();
      const steps: RunbookStepRecord[] = [];
      for (const c of parsed.cells) {
        const base = {
          index: c.index,
          title: c.title,
          tool: c.tool,
          startedAt: null,
          finishedAt: null,
          summary: null,
          raw: null,
          rawTruncated: false,
          errorCode: null,
          errorMessage: null,
          auditEntryId: null,
          planId: null,
          planState: null,
        };
        if (c.reason !== null || c.input === null) {
          steps.push({
            ...base,
            effect: null,
            state: "skipped",
            input: null,
            skipReason: `invalid step: ${c.reason}`,
            invalid: true,
          });
          continue;
        }
        let resolved: Record<string, unknown>;
        try {
          resolved = substitute(c.input, all);
        } catch (e) {
          const label = c.title ?? c.tool ?? `step ${c.index + 1}`;
          throw new GateError(
            "bad-input",
            `${label}: ${e instanceof Error ? e.message : "could not fill the input"}`,
          );
        }
        steps.push({
          ...base,
          effect: effectOf(c.tool),
          state: "pending",
          input: resolved,
          skipReason: null,
          invalid: false,
        });
      }
      if (!steps.some((s) => !s.invalid)) {
        throw new GateError("bad-input", "this runbook has no runnable steps");
      }
      const record: RunbookRunRecord = {
        id: newId("runbook-run"),
        version: 1,
        createdAt: now,
        runbookId: doc.id,
        runbookTitle: doc.title,
        source: doc.source,
        docVersion: doc.version,
        params: all,
        startedBy: ctx.actor,
        startedAt: now.toISOString(),
        finishedAt: null,
        state: "open",
        steps,
        updatedAt: now.toISOString(),
      };
      await store.put("runbook-run", record);
      await opts.services().audit.record({
        kind: "change",
        actor: ctx.actor,
        surface: ctx.surface,
        tool: "runbook.run.started",
        target: targetOf(record),
        args: { runbookTitle: record.runbookTitle, version: doc.version, params: all },
        outcome: "succeeded",
      });
      return runView(record);
    },

    async runStep(ctx, runId, req) {
      requireOperator(ctx.actor);
      let r = await settlePlans(await loadRecord(runId));
      if (r.state === "finished") throw new GateError("precheck-failed", "the run is finished");
      let preview: RunbookStepPreview | null = null;
      for (let guard = 0; guard < r.steps.length + 1; guard++) {
        const idx = nextOf(r);
        if (idx === null) {
          if (guard === 0) throw missingStepError();
          break;
        }
        if (guard === 0 && req.step !== undefined && req.step !== idx) {
          throw new GateError("precheck-failed", `run step ${idx + 1} first: steps run in order`);
        }
        const step = r.steps[idx] as RunbookStepRecord;
        const writes = step.effect === "record" || step.effect === "change";
        if (writes && req.confirm !== true) {
          preview = await previewOf(ctx, step).catch((e: unknown) => {
            if (e instanceof OperationRefusal) {
              throw new GateError("precheck-failed", e.detail);
            }
            throw e;
          });
          break;
        }
        r = await execute(ctx, r, step, writes ? req.reason : undefined);
        const after = r.steps[idx] as RunbookStepRecord;
        if (req.toNextWrite !== true || after.state !== "succeeded") break;
        // Consecutive reads run on; a write is previewed by the next turn of the loop.
        const nxt = nextOf(r);
        if (nxt === null) break;
        const nextStep = r.steps[nxt] as RunbookStepRecord;
        if (nextStep.effect === "record" || nextStep.effect === "change") break;
      }
      return { run: await runView(r), preview };
    },

    async skipStep(ctx, runId, step, reason) {
      requireOperator(ctx.actor);
      const r = await settlePlans(await loadRecord(runId));
      if (r.state === "finished") throw new GateError("precheck-failed", "the run is finished");
      const s = r.steps.find((x) => x.index === step);
      if (!s) throw new GateError("not-found", `no step ${step + 1} in this run`);
      if (s.state === "succeeded" || s.state === "skipped" || s.state === "running") {
        throw new GateError(
          "precheck-failed",
          `step ${step + 1} is ${s.state}; it cannot be skipped`,
        );
      }
      const done = await save(r, (x) =>
        patchStep(x, step, {
          state: "skipped",
          skipReason: reason.slice(0, 500),
          finishedAt: clock().toISOString(),
        }),
      );
      return runView(await withFinish(ctx, done));
    },
  };
};
