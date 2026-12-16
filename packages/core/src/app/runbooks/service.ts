// The runbook service (spec 118): reads runbooks through the document service, and records a run
// as one `runbook-run` record with a step per cell. A step runs one operation through
// `invokeOperation`, so the audit trail and every gate are the ones an operator's own call meets.
// Reads run at once; a record or change step only previews until the operator confirms, and a step
// that makes a plan waits (`waiting-plan`) until the plan settles. Only an operator starts or
// steps a run (D7); agents read.
import { createHash } from "node:crypto";
import {
  HOST_COMMAND_OUTPUT_MAX,
  type HostCommandRunView,
  RUNBOOK_RAW_MAX,
  type RunbookCellView,
  type RunbookCommandFingerprint,
  type RunbookCommandPreview,
  type RunbookListView,
  type RunbookRunApprovalView,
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
import {
  approvalIsLive,
  coverFingerprint,
  type RunApprovalRecord,
} from "../../domain/run-approval.js";
import { isPortError } from "../../ports/errors.js";
import type { RecordStorePort, StoredRecord } from "../../ports/record-store.js";
import type { DocumentRead, DocumentService } from "../documents.js";
import { invokeOperation } from "../operations/invoke.js";
import type { OperationRegistry } from "../operations/registry.js";
import { DEFAULT_AGENT_TOOL_SET } from "../operations/tool-sets.js";
import type { OperationServices } from "../operations/types.js";
import { OperationRefusal } from "../operations/types.js";
import {
  type ParsedCell,
  parseRunbook,
  type ResolvedCommand,
  resolveCommand,
  substitute,
  withDerived,
} from "./parse.js";

/** Operations a cell may name: the default tool set, minus applying a plan (D2). */
const NEVER_IN_A_CELL = new Set(["apply_change"]);
const CAS_ATTEMPTS = 5;
const RUNS_PAGE = 100;
const ERROR_MESSAGE_MAX = 500;
const SUMMARY_MAX = 300;
const NO_ACCOUNT = "no runbook account on this host, set it up in Settings › Host access";

export interface RunbookStepRecord {
  readonly index: number;
  /** Absent on runs stored before spec 119: a tool step. */
  readonly kind?: "tool" | "command";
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
  /** A command step's host and the account its plan named (spec 119). */
  readonly host?: string | null;
  readonly account?: string | null;
  readonly exitCode?: number | null;
  readonly durationMs?: number | null;
  readonly stdout?: string | null;
  readonly stderr?: string | null;
  readonly outputTruncated?: boolean;
  /** When the run's one approval covered this step's plan (ADR-0131); absent for an ordinary approval. */
  readonly approvedWithRun?: string | null;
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
  /** The one approval of the run's commands (ADR-0131); absent until the operator gives it. */
  readonly approval?: RunApprovalRecord;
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
      useRunApproval?: boolean | undefined;
    },
  ): Promise<RunbookStepResult>;
  /**
   * ADR-0131: records the one approval of the run's commands. `shown` is every command still to
   * run as the operator saw it; any difference from what would run is refused. Throws GateError
   * not-operator, not-found, precheck-failed, unsupported.
   */
  approveRun(
    ctx: RunbookCallContext,
    runId: string,
    shown: readonly RunbookCommandFingerprint[],
  ): Promise<RunbookRunView>;
  /** Throws GateError not-operator, not-found, precheck-failed. */
  skipStep(
    ctx: RunbookCallContext,
    runId: string,
    step: number,
    reason: string,
  ): Promise<RunbookRunView>;
}

/** What the run service needs to know of host commands (spec 119): the switch, and who may run one. */
export interface RunbookHostCommands {
  /** IP_RUNBOOK_COMMANDS is set (`ssh` or `fake`). */
  readonly on: boolean;
  /** The host's runbook account user name, or null when the host has none. */
  account(entity: string): Promise<string | null>;
}

export interface RunbookServiceOptions {
  readonly store: RecordStorePort;
  /** Absent: host commands are off. */
  readonly hostCommands?: RunbookHostCommands;
  readonly documents: DocumentService;
  readonly registry: OperationRegistry;
  readonly services: () => OperationServices;
  readonly clock: () => Date;
  /** Minutes a run approval lasts: the gate's plan expiry window. Default 15. */
  readonly approvalWindowMinutes?: number;
}

const allowedTools: ReadonlySet<string> = new Set(
  DEFAULT_AGENT_TOOL_SET.operations.filter((id) => !NEVER_IN_A_CELL.has(id)),
);

export const createRunbookService = (opts: RunbookServiceOptions): RunbookService => {
  const { store, documents, registry, clock } = opts;
  const windowMs = (opts.approvalWindowMinutes ?? 15) * 60_000;

  const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

  /** The approval as it stands now: live only while its run is open and its window has not passed. */
  const effectiveApproval = (r: RunbookRunRecord): RunApprovalRecord | null => {
    const a = r.approval;
    if (!a) return null;
    if (a.state === "live" && (r.state === "finished" || !approvalIsLive(a, clock()))) {
      return { ...a, state: "lapsed" };
    }
    return a;
  };

  const approvalView = (a: RunApprovalRecord | null): RunbookRunApprovalView | null =>
    a === null
      ? null
      : {
          id: a.id,
          by: { ...a.by },
          at: a.at,
          expiresAt: a.expiresAt,
          covers: a.covers.map((c) => ({ ...c })),
          state: a.state,
          endedReason: a.endedReason ?? null,
        };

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
    kind: c.kind,
    title: c.title,
    tool: c.tool,
    host: c.host,
    timeoutSec: c.timeoutSec,
    input: c.input,
    valid: c.reason === null,
    reason: c.reason,
    effect: c.reason === null ? (c.kind === "command" ? "change" : effectOf(c.tool)) : null,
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
      hostCommands: opts.hostCommands?.on ? "on" : "off",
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

  /** The stored result of an approved command, by its plan id; null when none was written. */
  const commandRunOf = async (planId: string): Promise<HostCommandRunView | null> => {
    const rec = await store.get<StoredRecord & HostCommandRunView>("host-command-run", planId);
    return rec ?? null;
  };

  /** The step's change once its command plan was applied: exit 0 succeeds, anything else fails (D7). */
  const commandSettled = (
    s: RunbookStepRecord,
    plan: PlanRecord,
    at: string,
    ran: HostCommandRunView | null,
  ): Partial<RunbookStepRecord> => {
    const base = { planState: "applied", finishedAt: at };
    if (ran === null) {
      return {
        ...base,
        state: "failed",
        errorCode: `plan.${plan.outcome ?? "applied"}`,
        errorMessage:
          plan.outcomeMessage?.slice(0, ERROR_MESSAGE_MAX) ??
          "the plan ended without running the command",
      };
    }
    const output = {
      account: ran.account,
      exitCode: ran.exitCode,
      durationMs: ran.durationMs,
      stdout: ran.stdout.slice(0, HOST_COMMAND_OUTPUT_MAX),
      stderr: ran.stderr.slice(0, HOST_COMMAND_OUTPUT_MAX),
      outputTruncated: ran.truncated,
    };
    if (ran.error !== null) {
      return {
        ...base,
        ...output,
        state: "failed",
        errorCode: `host.${ran.error}`,
        errorMessage: (ran.errorMessage ?? `the command did not run (${ran.error})`).slice(
          0,
          ERROR_MESSAGE_MAX,
        ),
      };
    }
    if (ran.exitCode === 0) {
      return {
        ...base,
        ...output,
        state: "succeeded",
        summary: `Ran on ${ran.entity} as ${ran.account}: exit code 0 after ${ran.durationMs ?? 0} ms.`,
        errorCode: null,
        errorMessage: null,
      };
    }
    return {
      ...base,
      ...output,
      state: "failed",
      summary: `Ran on ${ran.entity} as ${ran.account}: exit code ${ran.exitCode} after ${ran.durationMs ?? 0} ms.`,
      errorCode: `exit.${ran.exitCode}`,
      errorMessage: `the command exited with code ${ran.exitCode}`,
    };
  };

  /** Reads the plan of each waiting step and settles the ones that were decided. */
  const settlePlans = async (r: RunbookRunRecord): Promise<RunbookRunRecord> => {
    let cur = r;
    for (const s of r.steps) {
      if (s.state !== "waiting-plan" || s.planId === null) continue;
      const ran = s.kind === "command" ? await commandRunOf(s.planId) : null;
      let plan: PlanRecord | null = null;
      try {
        plan = await opts.services().gate.getPlan(s.planId);
      } catch (e) {
        if (!(e instanceof GateError && e.code === "not-found")) continue;
      }
      const status = plan === null ? "missing" : effectiveStatus(plan, clock());
      if (status === s.planState) continue;
      const at = clock().toISOString();
      if (s.kind === "command" && plan !== null && status === "applied") {
        cur = await save(cur, (x) => patchStep(x, s.index, commandSettled(s, plan, at, ran)));
        continue;
      }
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
    // ADR-0131 decision 6: a covered command that failed ends the run's approval.
    const failed = cur.steps.find((x) => x.state === "failed" && x.approvedWithRun != null);
    if (failed && cur.approval?.state === "live") {
      const reason = `Step ${failed.index + 1} failed, so the approval for the rest of the commands has ended. The next commands ask you again.`;
      const approval = cur.approval;
      cur = await save(cur, (x) => ({
        ...x,
        approval: { ...approval, state: "ended", endedReason: reason },
      }));
    }
    return withFinish(null, cur);
  };

  /** Why a command step cannot run now; null when it can (or is not a command step). */
  const blockedOf = async (s: RunbookStepRecord): Promise<string | null> => {
    if (s.kind !== "command" || s.invalid) return null;
    if (s.state !== "pending" && s.state !== "failed") return null;
    if (!opts.hostCommands?.on) {
      return "host commands are off (IP_RUNBOOK_COMMANDS is not set), so this step cannot run";
    }
    const account = s.host ? await opts.hostCommands.account(s.host).catch(() => null) : null;
    return account === null ? NO_ACCOUNT : null;
  };

  /** A command step still to run, as it would run (null when it is not one or cannot run). */
  const commandOf = async (s: RunbookStepRecord): Promise<RunbookCommandPreview | null> => {
    if (s.kind !== "command" || s.invalid || (s.state !== "pending" && s.state !== "failed")) {
      return null;
    }
    const input = s.input ?? {};
    const text = String(input.command ?? "");
    const host = s.host ?? "";
    const account =
      opts.hostCommands?.on && host !== ""
        ? await opts.hostCommands.account(host).catch(() => null)
        : null;
    return {
      host,
      account,
      timeoutSec: Number(input.timeoutSec ?? 60),
      text,
      commandSha256: sha256(text),
    };
  };

  const stepView = async (s: RunbookStepRecord): Promise<RunbookStepView> => ({
    ...s,
    approvedWithRun: s.approvedWithRun ?? null,
    command: await commandOf(s),
    kind: s.kind ?? "tool",
    host: s.host ?? null,
    account: s.account ?? null,
    exitCode: s.exitCode ?? null,
    durationMs: s.durationMs ?? null,
    stdout: s.stdout ?? null,
    stderr: s.stderr ?? null,
    outputTruncated: s.outputTruncated ?? false,
    blocked: await blockedOf(s),
  });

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
      steps: await Promise.all(r.steps.map(stepView)),
      documentChanged: currentVersion !== null && currentVersion !== r.docVersion,
      currentVersion,
      nextStep: nextOf(r),
      approval: approvalView(effectiveApproval(r)),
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

  /** A command step's host account, or a refusal saying why it cannot run (spec 119 D4, D5). */
  const commandReady = async (
    step: RunbookStepRecord,
  ): Promise<{ host: string; account: string }> => {
    const host = step.host ?? "";
    if (!opts.hostCommands?.on) {
      throw new GateError(
        "unsupported",
        "host commands are off (IP_RUNBOOK_COMMANDS is not set), so this step cannot run",
      );
    }
    const account = await opts.hostCommands.account(host).catch(() => null);
    if (account === null) throw new GateError("unsupported", NO_ACCOUNT);
    return { host, account };
  };

  const previewOf = async (
    ctx: RunbookCallContext,
    step: RunbookStepRecord,
  ): Promise<RunbookStepPreview> => {
    if (step.kind === "command") {
      const { host, account } = await commandReady(step);
      const input = step.input ?? {};
      const timeoutSec = Number(input.timeoutSec ?? 60);
      return {
        operation: "host.command",
        summary: `Plan a command on ${host} as ${account}. Nothing runs until you approve the plan on its plan page.`,
        effect: "change",
        records: [],
        reasonRequired: false,
        command: {
          host,
          account,
          timeoutSec,
          text: String(input.command ?? ""),
          commandSha256: sha256(String(input.command ?? "")),
        },
      };
    }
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
        command: null,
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
      command: null,
    };
  };

  /** Makes the plan of a command step: nothing runs here; the plan page approves it (D6). */
  const planCommand = async (
    ctx: RunbookCallContext,
    r: RunbookRunRecord,
    step: RunbookStepRecord,
  ): Promise<Partial<RunbookStepRecord>> => {
    const input = step.input ?? {};
    const command = String(input.command ?? "");
    const timeoutSec = Number(input.timeoutSec ?? 60);
    try {
      const plan = await opts.services().gate.planChange(
        { actor: ctx.actor, surface: ctx.surface === "gateway" ? "mcp" : ctx.surface },
        {
          action: "host.command",
          host: step.host ?? "",
          params: { command, timeoutSec, runId: r.id, stepIndex: step.index },
        },
      );
      const target = plan.target as { account?: string };
      await opts
        .services()
        .audit.record({
          kind: "change",
          actor: ctx.actor,
          surface: ctx.surface,
          tool: "runbook.command.plan",
          target: { ...targetOf(r), entity: step.host ?? "", stepIndex: step.index },
          args: { command, timeoutSec },
          planId: plan.id,
          outcome: "succeeded",
        })
        .catch(() => undefined);
      return {
        state: "waiting-plan",
        finishedAt: null,
        summary: `Proposed a plan to run the command on ${step.host} as ${target.account ?? "the runbook account"}.`,
        planId: plan.id,
        planState: "pending",
        account: target.account ?? null,
      };
    } catch (e) {
      const code = e instanceof GateError ? e.code : "internal";
      const message = redactSecrets(e instanceof Error ? e.message : "the plan could not be made");
      return {
        state: "failed",
        finishedAt: clock().toISOString(),
        errorCode: code,
        errorMessage: message.slice(0, ERROR_MESSAGE_MAX),
      };
    }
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
        exitCode: null,
        durationMs: null,
        stdout: null,
        stderr: null,
        outputTruncated: false,
        account: null,
      }),
    );
    if (step.kind === "command") {
      const patch = await planCommand(ctx, r, step);
      r = await save(r, (x) => patchStep(x, step.index, patch));
      return withFinish(ctx, r);
    }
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

  /** What a step's plan would be covered by: the live approval of this run that lists the step. */
  const coveringApproval = (r: RunbookRunRecord, step: number): RunApprovalRecord | null => {
    const a = effectiveApproval(r);
    return a && a.state === "live" && a.covers.some((c) => c.step === step) ? a : null;
  };

  const callerOf = (ctx: RunbookCallContext) => ({
    actor: ctx.actor,
    surface: ctx.surface === "gateway" ? ("mcp" as const) : ctx.surface,
  });

  /**
   * ADR-0131 decision 4: the step's plan was just made. If its fingerprint is the covered one, the
   * gate approves it with via `runbook-run` and applies it: two gate calls, two audit entries.
   * Anything that does not match, or that the gate refuses, is left as an ordinary ask.
   */
  const approveCovered = async (
    ctx: RunbookCallContext,
    r0: RunbookRunRecord,
    index: number,
    approval: RunApprovalRecord,
  ): Promise<RunbookRunRecord> => {
    let r = r0;
    const step = r.steps.find((x) => x.index === index) as RunbookStepRecord;
    if (step.state !== "waiting-plan" || step.planId === null) return r;
    const services = opts.services();
    let plan = await services.gate.getPlan(step.planId);
    const target = plan.target as { entity?: string; account?: string };
    const planned = plan.fingerprint as { commandSha256?: string };
    const covered = approval.covers.find((c) => c.step === index);
    if (
      !covered ||
      plan.action !== "host.command" ||
      plan.destructive ||
      typeof planned.commandSha256 !== "string" ||
      covered.fingerprint !==
        coverFingerprint(target.entity ?? "", target.account ?? "", planned.commandSha256)
    ) {
      return r;
    }
    const name = ctx.actor.kind === "operator" ? (ctx.actor.name ?? ctx.actor.subject) : "";
    const auditBase = {
      kind: "change" as const,
      actor: ctx.actor,
      surface: ctx.surface,
      target: { ...targetOf(r), entity: step.host ?? "", stepIndex: index },
      planId: plan.id,
    };
    const planVersion = plan.version;
    try {
      plan = await services.gate.approve(ctx.actor, name, plan.id, planVersion, {
        via: "runbook-run",
        runApproval: { runId: r.id, approvalId: approval.id },
      });
    } catch (e) {
      await services.audit
        .record({
          ...auditBase,
          tool: "approve",
          args: { planVersion, via: "runbook-run", runApprovalId: approval.id },
          outcome: "refused",
          reason: e instanceof Error ? e.message : "refused",
        })
        .catch(() => undefined);
      return r;
    }
    await services.audit.record({
      ...auditBase,
      tool: "approve",
      args: { planVersion, via: "runbook-run", runApprovalId: approval.id },
      outcome: "succeeded",
    });
    r = await save(r, (x) =>
      patchStep(x, index, { approvedWithRun: approval.at, planState: "approved" }),
    );
    const timeoutSec = Number(step.input?.timeoutSec ?? 60);
    const waitSec = Math.min(timeoutSec + 10, 60);
    try {
      await services.gate.applyChange(callerOf(ctx), plan.id, { waitSec });
      await services.audit.record({
        ...auditBase,
        tool: "apply_change",
        args: { waitSec },
        outcome: "succeeded",
      });
    } catch (e) {
      await services.audit
        .record({
          ...auditBase,
          tool: "apply_change",
          args: { waitSec },
          outcome: "refused",
          reason: e instanceof Error ? e.message : "refused",
        })
        .catch(() => undefined);
    }
    // Reads the plan and the command's result back; a failure ends the approval.
    return settlePlans(r);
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
          kind: c.kind,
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
        let command: ResolvedCommand | null = null;
        try {
          if (c.kind === "command") {
            command = resolveCommand(c.input, all);
            resolved = { ...command };
          } else resolved = substitute(c.input, all);
        } catch (e) {
          const label = c.title ?? c.tool ?? `step ${c.index + 1}`;
          throw new GateError(
            "bad-input",
            `${label}: ${e instanceof Error ? e.message : "could not fill the input"}`,
          );
        }
        steps.push({
          ...base,
          effect: command ? "change" : effectOf(c.tool),
          state: "pending",
          input: resolved,
          skipReason: null,
          invalid: false,
          ...(command ? { host: command.host } : {}),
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
        // ADR-0131: the operator's own press runs a command its run approval covers; a tool
        // cell and a destructive plan are never in `covers`.
        const approval =
          req.useRunApproval === true && step.kind === "command" ? coveringApproval(r, idx) : null;
        if (writes && req.confirm !== true && approval === null) {
          preview = await previewOf(ctx, step).catch((e: unknown) => {
            if (e instanceof OperationRefusal) {
              throw new GateError("precheck-failed", e.detail);
            }
            throw e;
          });
          break;
        }
        if (step.kind === "command") await commandReady(step);
        r = await execute(ctx, r, step, writes ? req.reason : undefined);
        if (approval !== null) r = await approveCovered(ctx, r, idx, approval);
        const after = r.steps[idx] as RunbookStepRecord;
        if (req.toNextWrite !== true || after.state !== "succeeded") break;
        // Consecutive reads run on; a write is previewed by the next turn of the loop, unless
        // the run's approval covers it.
        const nxt = nextOf(r);
        if (nxt === null) break;
        const nextStep = r.steps[nxt] as RunbookStepRecord;
        const nextCovered =
          req.useRunApproval === true &&
          nextStep.kind === "command" &&
          coveringApproval(r, nxt) !== null;
        if ((nextStep.effect === "record" || nextStep.effect === "change") && !nextCovered) break;
      }
      return { run: await runView(r), preview };
    },

    async approveRun(ctx, runId, shown) {
      requireOperator(ctx.actor);
      const r = await settlePlans(await loadRecord(runId));
      if (r.state === "finished") throw new GateError("precheck-failed", "the run is finished");
      if (effectiveApproval(r)?.state === "live") {
        throw new GateError("precheck-failed", "this run's commands are already approved");
      }
      const commands = r.steps.filter(
        (s) =>
          s.kind === "command" && !s.invalid && (s.state === "pending" || s.state === "failed"),
      );
      if (commands.length === 0) {
        throw new GateError("precheck-failed", "this run has no command left to approve");
      }
      const fingerprints = new Map<number, string>();
      for (const s of commands) {
        const { host, account } = await commandReady(s);
        const text = String(s.input?.command ?? "");
        const echoed = shown.find((f) => f.step === s.index);
        if (
          !echoed ||
          echoed.commandSha256 !== sha256(text) ||
          echoed.host !== host ||
          echoed.account !== account
        ) {
          throw new GateError(
            "precheck-failed",
            `command ${s.index + 1} is not what was shown; reload the run and look again`,
          );
        }
        fingerprints.set(s.index, coverFingerprint(host, account, sha256(text)));
      }
      if (
        shown.length !== commands.length ||
        new Set(shown.map((f) => f.step)).size !== shown.length
      ) {
        throw new GateError(
          "precheck-failed",
          "the approval must list exactly the commands still to run",
        );
      }
      const at = clock();
      const operatorActor = ctx.actor as Extract<Actor, { kind: "operator" }>;
      const approval: RunApprovalRecord = {
        id: newId("run-approval"),
        by: {
          subject: operatorActor.subject,
          issuer: operatorActor.issuer,
          displayName: operatorActor.name ?? operatorActor.subject,
        },
        at: at.toISOString(),
        expiresAt: new Date(at.getTime() + windowMs).toISOString(),
        covers: commands.map((s) => ({
          step: s.index,
          fingerprint: fingerprints.get(s.index) as string,
        })),
        state: "live",
        endedReason: null,
      };
      const done = await save(r, (x) => ({ ...x, approval }));
      await opts.services().audit.record({
        kind: "change",
        actor: ctx.actor,
        surface: ctx.surface,
        tool: "runbook.run.approved",
        target: targetOf(done),
        args: {
          runbookTitle: done.runbookTitle,
          approvalId: approval.id,
          expiresAt: approval.expiresAt,
          fingerprints: shown.map((f) => ({
            step: f.step,
            commandSha256: f.commandSha256,
            host: f.host,
            account: f.account,
          })),
        },
        outcome: "succeeded",
      });
      return runView(done);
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
