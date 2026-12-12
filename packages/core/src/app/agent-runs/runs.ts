// The run service (spec 052 D3, D5): runs as records, started through a runtime's port, read back
// by `poll` (the follower calls it) while they are not final. Plan pause: when the agent proposes a
// plan the run is held in `input-required` ("waits on plan approval") even if the runtime finished
// its turn; once the plan is decided (approved, rejected, expired or invalid) `poll` resumes the
// run with that outcome. The follower reads the plan rather than being told, so an expiry, which
// is only a clock, is seen like any other decision. Approval stays an operator action on the plan
// page (R5): nothing here approves.
import {
  DEFAULT_RUN_KIND,
  HYPOTHESES_MAX,
  type HypothesisState,
  type HypothesisView,
  isRunFinal,
  RUN_EVENTS_MAX,
  RUNBOOKS_MAX,
  type RunbookRefView,
  type RunEventView,
  type RunKind,
  type RunState,
} from "@infra-plane/contracts";
import type { Actor } from "../../domain/audit.js";
import { newId } from "../../domain/ids.js";
import {
  effectiveStatus,
  GateError,
  type GateErrorCode,
  type PlanRecord,
} from "../../domain/plan.js";
import type { AgentRunEvent, AgentRunStatus, AgentRuntimePort } from "../../ports/agent-runtime.js";
import { isPortError, type PortError } from "../../ports/errors.js";
import type { RecordStorePort, StoredRecord } from "../../ports/record-store.js";
import { buildInvestigationTask, type InvestigationContext } from "./investigation-task.js";
import { type AgentRuntimeRecord, type AgentRuntimeService, roleOf } from "./runtimes.js";

/** Consecutive failed reads of a runtime after which the run is failed. */
export const RUN_MAX_POLL_FAILURES = 10;
const LIST_PAGE = 200;
const LIST_MAX_PAGES = 25;
const LIST_LIMIT = 50;
const CAS_ATTEMPTS = 5;

export interface AgentRunRecord extends StoredRecord {
  readonly runtimeId: string;
  readonly runtimeName: string;
  /** The runtime's own id for the run. */
  readonly externalRef: string | null;
  readonly task: string;
  readonly contextIds: readonly string[];
  /** Absent in records made before kinds existed: a check (spec 053 D2). */
  readonly kind?: RunKind;
  /** What an investigation is about; absent or null for a check. */
  readonly subject?: string | null;
  /** Absent in older records: none. At most HYPOTHESES_MAX. */
  readonly hypotheses?: readonly HypothesisView[];
  /** Runbooks fetched; at most RUNBOOKS_MAX. */
  readonly runbooks?: readonly RunbookRefView[];
  readonly idempotencyKey: string;
  readonly state: RunState;
  readonly startedBy: Actor;
  readonly planIds: readonly string[];
  readonly waitingOnPlanId: string | null;
  readonly toolCalls: number;
  /** Newest RUN_EVENTS_MAX events, oldest first. `at` is an ISO string. */
  readonly events: readonly RunEventView[];
  readonly eventsDropped: number;
  /** The runtime's event cursor: what has been read so far. */
  readonly cursor: number;
  readonly result: string | null;
  /** Consecutive failed reads of the runtime. */
  readonly failures: number;
  readonly updatedAt: string;
  readonly finishedAt: string | null;
}

export interface StartRunInput {
  readonly runtimeId?: string | undefined;
  readonly task: string;
  readonly contextIds?: readonly string[] | undefined;
  readonly idempotencyKey?: string | undefined;
}

export interface StartInvestigationInput {
  /** An inbox item id or an entity id. */
  readonly subject: string;
  /** Default: the one active runtime with the investigator role. */
  readonly runtimeId?: string | undefined;
  /** What the task template says about the subject: a title, evidence ids, entity references. */
  readonly context?: InvestigationContext | undefined;
}

/** What `report_hypothesis` writes. */
export interface HypothesisInput {
  readonly runId: string;
  readonly id?: string | undefined;
  readonly statement: string;
  readonly state: HypothesisState;
  readonly evidence: readonly string[];
}

export interface RunbookInput {
  readonly id: string;
  readonly title: string;
  readonly source: string;
  /** Narrows to one run; without it the caller's only open investigation is used. */
  readonly runId?: string | undefined;
}

export interface RunListPage {
  readonly items: AgentRunRecord[];
  readonly nextCursor: string | null;
}

export interface AgentRunService {
  /** Idempotent on `idempotencyKey` (per runtime). Throws GateError. */
  start(actor: Actor, input: StartRunInput): Promise<AgentRunRecord>;
  /** Throws GateError not-found. */
  get(id: string): Promise<AgentRunRecord>;
  /** Newest first. The cursor is opaque. */
  list(q?: {
    state?: RunState;
    /** Only runs that finished at or after this time (a run still going has not finished). */
    finishedFrom?: Date;
    /** Only runs that finished before this time. */
    finishedTo?: Date;
    limit?: number;
    cursor?: string;
  }): Promise<RunListPage>;
  /**
   * Starts a run of kind investigation on an investigator runtime (spec 053 D2). One open
   * investigation per subject: a second start returns the open one. Throws GateError
   * precheck-failed (no investigator runtime, or the named one is not), bad-input, not-found.
   */
  startInvestigation(actor: Actor, input: StartInvestigationInput): Promise<AgentRunRecord>;
  /**
   * `report_hypothesis` (spec 053 D4): writes to a run started on the calling key's runtime that is
   * not final, and to nothing else. With `id` updates that hypothesis (the newest state wins),
   * otherwise adds one. Throws GateError forbidden (not that runtime's run, or no runtime owns the
   * key), not-found, agent.run_finished, bad-input (50 per run).
   */
  recordHypothesis(keyId: string, input: HypothesisInput): Promise<HypothesisView>;
  /**
   * Notes a runbook the caller fetched on its open investigation (spec 053 D5), at most
   * RUNBOOKS_MAX per run. Returns the ids of the runs it was recorded on (none when the caller has
   * no single open investigation).
   */
  recordRunbook(keyId: string, input: RunbookInput): Promise<string[]>;
  /**
   * Notes a plan the caller's `plan_change` created (spec 060 D1) on the runtime's only open run
   * and holds that run in input-required. Returns the id of the run it was recorded on, or null
   * when the key belongs to no runtime, or the runtime has zero or several open runs, or the plan
   * is already on the run. Never throws for those cases.
   */
  recordPlan(keyId: string, planId: string): Promise<string | null>;
  /** Runs held in input-required: the inbox's `run.waiting` items. */
  waiting(): Promise<AgentRunRecord[]>;
  /** Throws GateError not-found, or agent.run_finished when the run is final. */
  cancel(actor: Actor, id: string): Promise<AgentRunRecord>;
  /** One follower step over every run that is not final; returns how many it read. */
  poll(): Promise<number>;
}

export interface AgentRunServiceOptions {
  readonly store: RecordStorePort;
  readonly runtimes: Pick<AgentRuntimeService, "list" | "get" | "port">;
  readonly plans: { getPlan(id: string): Promise<PlanRecord> };
  readonly clock?: () => Date;
}

type PlanOutcome = "pending" | "approved" | "rejected" | "expired" | "invalid" | "missing";

const NON_FINAL: RunState[] = ["submitted", "working", "input-required"];

const portErrorCode = (e: PortError): GateErrorCode => {
  switch (e.code) {
    case "Unreachable":
      return "unreachable";
    case "NotFound":
      return "not-found";
    case "Invalid":
      return "bad-input";
    case "Unsupported":
      return "unsupported";
    default:
      return "precheck-failed";
  }
};

/** A port failure as the refusal a surface can show; anything else is rethrown as is. */
const refusal = (err: unknown, what: string): never => {
  if (isPortError(err)) throw new GateError(portErrorCode(err), `${what}: ${err.message}`);
  throw err;
};

const eventOf = (e: AgentRunEvent): RunEventView => {
  const at = e.at.toISOString();
  switch (e.type) {
    case "status":
      return { seq: e.seq, at, type: "status", state: e.state };
    case "message":
      return { seq: e.seq, at, type: "message", text: e.text };
    case "tool.started":
      return { seq: e.seq, at, type: "tool.started", name: e.name, arguments: { ...e.arguments } };
    case "tool.completed":
      return {
        seq: e.seq,
        at,
        type: "tool.completed",
        name: e.name,
        arguments: { ...e.arguments },
        summary: e.summary,
      };
    case "plan.proposed":
      return { seq: e.seq, at, type: "plan.proposed", planId: e.planId };
    case "error":
      return { seq: e.seq, at, type: "error", message: e.message };
  }
};

const hypothesisFields = (input: HypothesisInput) => ({
  statement: input.statement.trim(),
  state: input.state,
  evidence: [...input.evidence],
});

/** `h1`, `h2`, ...: one past the highest numbered id on the run. */
const nextHypothesisId = (list: readonly HypothesisView[]): string => {
  let max = 0;
  for (const h of list) {
    const m = /^h(\d+)$/.exec(h.id);
    if (m?.[1]) max = Math.max(max, Number(m[1]));
  }
  return `h${max + 1}`;
};

const lastSeq = (r: AgentRunRecord): number => r.events[r.events.length - 1]?.seq ?? r.cursor;

/** Appends events, keeping the newest RUN_EVENTS_MAX and counting what was dropped. */
const withEvents = (r: AgentRunRecord, added: readonly RunEventView[]): AgentRunRecord => {
  if (added.length === 0) return r;
  const all = [...r.events, ...added];
  const drop = Math.max(0, all.length - RUN_EVENTS_MAX);
  return {
    ...r,
    events: drop > 0 ? all.slice(drop) : all,
    eventsDropped: r.eventsDropped + drop,
  };
};

const decisionMessage = (planId: string, outcome: PlanOutcome): string => {
  switch (outcome) {
    case "approved":
      return `Plan ${planId} was approved by an operator. Apply it with apply_change.`;
    case "rejected":
      return `Plan ${planId} was rejected by an operator. Do not apply it.`;
    case "expired":
      return `Plan ${planId} expired before it was decided. Plan again if the change is still needed.`;
    case "invalid":
      return `Plan ${planId} is no longer valid because the target changed. Plan again if needed.`;
    default:
      return `Plan ${planId} could not be found.`;
  }
};

export const createAgentRunService = (opts: AgentRunServiceOptions): AgentRunService => {
  const { store, runtimes, plans } = opts;
  const clock = opts.clock ?? (() => new Date());
  const startLocks = new Map<string, Promise<unknown>>();
  const polling = new Set<string>();

  const load = async (id: string): Promise<AgentRunRecord> => {
    const r = await store.get<AgentRunRecord>("agent-run", id);
    if (!r) throw new GateError("not-found", "no such agent run");
    return r;
  };

  /** Writes `next(current)`; on a version conflict re-reads and retries, `next` null drops it. */
  const update = async (
    id: string,
    next: (r: AgentRunRecord) => AgentRunRecord | null,
  ): Promise<AgentRunRecord | null> => {
    for (let i = 0; i < CAS_ATTEMPTS; i++) {
      const cur = await load(id);
      const n = next(cur);
      if (n === null) return null;
      const stamped: AgentRunRecord = {
        ...n,
        version: cur.version + 1,
        updatedAt: clock().toISOString(),
      };
      try {
        await store.compareAndSet("agent-run", id, cur.version, stamped);
        return stamped;
      } catch (err) {
        if (!isPortError(err, "VersionConflict")) throw err;
      }
    }
    throw new GateError("stale-version", "the run changed while it was being updated");
  };

  const decisionOf = async (planId: string): Promise<PlanOutcome> => {
    let plan: PlanRecord;
    try {
      plan = await plans.getPlan(planId);
    } catch (err) {
      if (err instanceof GateError && err.code === "not-found") return "missing";
      throw err;
    }
    switch (effectiveStatus(plan, clock())) {
      case "pending":
        return "pending";
      case "rejected":
        return "rejected";
      case "expired":
        return "expired";
      case "invalid":
        return "invalid";
      default:
        return "approved";
    }
  };

  const chooseRuntime = async (
    runtimeId: string | undefined,
    role?: "investigator",
  ): Promise<AgentRuntimeRecord> => {
    const wrongRole = (r: AgentRuntimeRecord) => role !== undefined && roleOf(r) !== role;
    if (runtimeId !== undefined) {
      const r = await runtimes.get(runtimeId);
      if (!r) throw new GateError("not-found", "no such agent runtime");
      if (wrongRole(r)) {
        throw new GateError("precheck-failed", `that agent runtime does not have the ${role} role`);
      }
      return r;
    }
    let active = (await runtimes.list()).filter((r) => r.revokedAt === null && !wrongRole(r));
    // A check with no runtime named goes to the general runtime when an investigator runtime
    // exists beside it (spec 053): the investigator is chosen only for an investigation.
    if (role === undefined && active.length > 1) {
      const general = active.filter((r) => roleOf(r) === "general");
      if (general.length > 0) active = general;
    }
    if (active.length === 0) {
      throw new GateError(
        "precheck-failed",
        role === undefined
          ? "no agent runtime is configured"
          : `no agent runtime with the ${role} role is configured`,
      );
    }
    if (active.length > 1) {
      throw new GateError("bad-input", "more than one agent runtime exists; name one");
    }
    return active[0] as (typeof active)[number];
  };

  /** What makes a start an investigation: the subject and the task built once the id is known. */
  interface InvestigationStart {
    readonly subject: string;
    readonly context: InvestigationContext | undefined;
  }

  const startOnce = async (
    actor: Actor,
    input: StartRunInput,
    investigation?: InvestigationStart,
  ): Promise<AgentRunRecord> => {
    const runtime = await chooseRuntime(
      input.runtimeId,
      investigation === undefined ? undefined : "investigator",
    );
    if (runtime.revokedAt !== null) {
      throw new GateError("precheck-failed", "that agent runtime has been revoked");
    }
    const key = input.idempotencyKey ?? newId("agent-run-key");
    if (input.idempotencyKey !== undefined) {
      const found = await store.query<AgentRunRecord>(
        "agent-run",
        { where: { idempotencyKey: key } },
        { limit: 20 },
      );
      const same = found.items.find((r) => r.runtimeId === runtime.id);
      if (same) return same;
    }
    const contextIds = [...(input.contextIds ?? [])];
    // The id exists before the task does: an investigation's task names its run id, which the
    // agent passes back to report_hypothesis.
    const id = newId("agent-run");
    const task =
      investigation === undefined
        ? input.task
        : buildInvestigationTask({
            runId: id,
            subject: investigation.subject,
            ...(investigation.context ? { context: investigation.context } : {}),
          });
    let status: AgentRunStatus;
    try {
      const port = await runtimes.port(runtime.id);
      status = await port.submit(task, { contextIds }, `${runtime.id}:${key}`);
    } catch (err) {
      return refusal(err, "the runtime refused the task");
    }
    const now = clock();
    const record: AgentRunRecord = {
      id,
      version: 1,
      createdAt: now,
      runtimeId: runtime.id,
      runtimeName: runtime.name,
      externalRef: status.ref,
      task,
      contextIds,
      kind: investigation === undefined ? DEFAULT_RUN_KIND : "investigation",
      subject: investigation?.subject ?? null,
      hypotheses: [],
      runbooks: [],
      idempotencyKey: key,
      state: status.state,
      startedBy: actor,
      planIds: [],
      waitingOnPlanId: null,
      toolCalls: 0,
      events: [],
      eventsDropped: 0,
      cursor: 0,
      result: null,
      failures: 0,
      updatedAt: now.toISOString(),
      finishedAt: isRunFinal(status.state) ? now.toISOString() : null,
    };
    await store.put("agent-run", record);
    return record;
  };

  /** A failed read of the runtime: counted, shown once, and fatal after RUN_MAX_POLL_FAILURES. */
  const noteFailure = async (id: string, err: unknown): Promise<void> => {
    const gone = isPortError(err, "NotFound");
    const reason = gone
      ? "the runtime no longer knows this run"
      : err instanceof Error
        ? err.message
        : "failed";
    await update(id, (r) => {
      if (isRunFinal(r.state)) return null;
      const failures = r.failures + 1;
      const fatal = gone || failures >= RUN_MAX_POLL_FAILURES;
      const at = clock().toISOString();
      const events: RunEventView[] = [];
      if (fatal || failures === 1) {
        events.push({ seq: lastSeq(r) + 1, at, type: "error", message: reason });
      }
      if (fatal) {
        events.push({ seq: lastSeq(r) + events.length + 1, at, type: "status", state: "failed" });
      }
      return {
        ...withEvents(r, events),
        failures,
        ...(fatal ? { state: "failed" as const, waitingOnPlanId: null, finishedAt: at } : {}),
      };
    });
  };

  /** Resumes a held run once its plan is decided; does nothing while the plan is pending. */
  const releaseHold = async (run: AgentRunRecord, port: AgentRuntimePort): Promise<void> => {
    const planId = run.waitingOnPlanId as string;
    const outcome = await decisionOf(planId);
    if (outcome === "pending") return;
    // An adapter may continue a finished run as a new one and answer with the ref that covers both
    // (the cursor carries over); keep that ref.
    let ref = run.externalRef as string;
    try {
      ref = (await port.resume(ref, decisionMessage(planId, outcome))).ref;
    } catch (err) {
      if (!isPortError(err, "Conflict")) throw err;
      // Still working (a runtime that cannot take a resume mid-turn): keep the hold so the next
      // tick retries, otherwise the agent would never learn the decision. Anything else means it
      // moved on by itself: nothing to resume.
      const live = await port.get(ref);
      if (live.state === "submitted" || live.state === "working") return;
    }
    await update(run.id, (r) =>
      isRunFinal(r.state) || r.waitingOnPlanId !== planId
        ? null
        : { ...r, externalRef: ref, waitingOnPlanId: null, state: "working", failures: 0 },
    );
  };

  const readRuntime = async (run: AgentRunRecord, port: AgentRuntimePort): Promise<void> => {
    const ref = run.externalRef as string;
    const batch = await port.events(ref, run.cursor);
    const status = await port.get(ref);
    const added = batch.events.map(eventOf);
    await update(run.id, (r) => {
      // Cancelled meanwhile, or read by someone else: drop this read.
      if (isRunFinal(r.state) || r.cursor !== run.cursor) return null;
      // One hold per plan (spec 060 D2): a plan already on the run never holds it again.
      const proposed = added
        .flatMap((e) => (e.type === "plan.proposed" ? [e.planId] : []))
        .filter((p) => !r.planIds.includes(p));
      const planIds = [...r.planIds, ...proposed.filter((p, i) => proposed.indexOf(p) === i)];
      const waiting =
        proposed.length > 0 ? (proposed[proposed.length - 1] as string) : r.waitingOnPlanId;
      const at = clock().toISOString();
      // Terminal states from the runtime win over a hold; otherwise a hold keeps input-required.
      const runtimeFinalBad = status.state === "failed" || status.state === "canceled";
      const holding = waiting !== null && !runtimeFinalBad;
      const state: RunState = holding ? "input-required" : status.state;
      const done = isRunFinal(state);
      return {
        ...withEvents(r, added),
        cursor: batch.cursor,
        planIds,
        toolCalls: r.toolCalls + added.filter((e) => e.type === "tool.completed").length,
        waitingOnPlanId: holding ? waiting : null,
        state,
        result: status.result ?? r.result,
        failures: 0,
        finishedAt: done ? at : null,
      };
    });
  };

  /** The runtime whose key this is; GateError forbidden when none (a key made by hand). */
  const runtimeOfKey = async (keyId: string): Promise<AgentRuntimeRecord> => {
    const runtime = (await runtimes.list()).find((r) => r.keyId === keyId && r.revokedAt === null);
    if (!runtime) throw new GateError("forbidden", "this key does not belong to an agent runtime");
    return runtime;
  };

  /** A run started on this runtime and not final; anything else is refused. */
  const ownedOpenRun = async (
    runtime: AgentRuntimeRecord,
    runId: string,
  ): Promise<AgentRunRecord> => {
    const run = await load(runId);
    if (run.runtimeId !== runtime.id) {
      throw new GateError("forbidden", "that run was not started on this runtime");
    }
    if (isRunFinal(run.state)) {
      throw new GateError("agent.run_finished", "the run has already finished");
    }
    return run;
  };

  const advance = async (id: string): Promise<void> => {
    const run = await load(id);
    if (isRunFinal(run.state) || run.externalRef === null) return;
    try {
      const port = await runtimes.port(run.runtimeId);
      // A pending hold still reads the runtime, so a failure or a cancel there is seen.
      if (run.waitingOnPlanId !== null) await releaseHold(run, port);
      await readRuntime(await load(id), port);
    } catch (err) {
      await noteFailure(id, err);
    }
  };

  return {
    async start(actor, input) {
      const lockKey =
        input.idempotencyKey === undefined
          ? null
          : `${input.runtimeId ?? ""}|${input.idempotencyKey}`;
      if (lockKey === null) return startOnce(actor, input);
      // Two concurrent starts with one key share one run.
      const prev = startLocks.get(lockKey) ?? Promise.resolve();
      const run = prev.catch(() => undefined).then(() => startOnce(actor, input));
      startLocks.set(lockKey, run);
      try {
        return await run;
      } finally {
        if (startLocks.get(lockKey) === run) startLocks.delete(lockKey);
      }
    },

    async startInvestigation(actor, input) {
      const subject = input.subject.trim();
      if (subject === "" || subject.length > 400) {
        throw new GateError("bad-input", "the subject must be 1 to 400 characters");
      }
      // One open investigation per subject, whatever its runtime: starts for one subject queue.
      const lockKey = `investigation|${subject}`;
      const prev = startLocks.get(lockKey) ?? Promise.resolve();
      const run = prev
        .catch(() => undefined)
        .then(async () => {
          const open = await store.query<AgentRunRecord>(
            "agent-run",
            { where: { subject, state: NON_FINAL } },
            { limit: 20 },
          );
          const same = open.items.find((r) => (r.kind ?? DEFAULT_RUN_KIND) === "investigation");
          if (same) return same;
          return startOnce(
            actor,
            {
              runtimeId: input.runtimeId,
              task: "",
              contextIds: input.context?.contextIds ?? [],
            },
            { subject, context: input.context },
          );
        });
      startLocks.set(lockKey, run);
      try {
        return await run;
      } finally {
        if (startLocks.get(lockKey) === run) startLocks.delete(lockKey);
      }
    },

    async recordHypothesis(keyId, input) {
      const runtime = await runtimeOfKey(keyId);
      const run = await ownedOpenRun(runtime, input.runId);
      let saved: HypothesisView | undefined;
      await update(run.id, (r) => {
        if (isRunFinal(r.state)) {
          throw new GateError("agent.run_finished", "the run has already finished");
        }
        const list = [...(r.hypotheses ?? [])];
        const at = clock().toISOString();
        if (input.id !== undefined) {
          const i = list.findIndex((h) => h.id === input.id);
          if (i < 0) throw new GateError("not-found", "no such hypothesis on this run");
          saved = { ...(list[i] as HypothesisView), ...hypothesisFields(input), updatedAt: at };
          list[i] = saved;
        } else {
          if (list.length >= HYPOTHESES_MAX) {
            throw new GateError(
              "bad-input",
              `a run keeps at most ${HYPOTHESES_MAX} hypotheses; update one by id`,
            );
          }
          saved = { id: nextHypothesisId(list), ...hypothesisFields(input), updatedAt: at };
          list.push(saved);
        }
        return { ...r, hypotheses: list };
      });
      return saved as HypothesisView;
    },

    async recordRunbook(keyId, input) {
      const runtime = await runtimeOfKey(keyId);
      let targets: AgentRunRecord[];
      if (input.runId !== undefined) {
        targets = [await ownedOpenRun(runtime, input.runId)];
      } else {
        const open = await store.query<AgentRunRecord>(
          "agent-run",
          { where: { runtimeId: runtime.id, state: NON_FINAL } },
          { limit: 20 },
        );
        const investigations = open.items.filter(
          (r) => (r.kind ?? DEFAULT_RUN_KIND) === "investigation",
        );
        targets = investigations.length === 1 ? investigations : [];
      }
      const recorded: string[] = [];
      for (const t of targets) {
        const done = await update(t.id, (r) => {
          const list = [...(r.runbooks ?? [])];
          if (isRunFinal(r.state) || list.some((b) => b.id === input.id)) return null;
          if (list.length >= RUNBOOKS_MAX) return null;
          list.push({
            id: input.id,
            title: input.title,
            source: input.source,
            loadedAt: clock().toISOString(),
          });
          return { ...r, runbooks: list };
        });
        if (done) recorded.push(t.id);
      }
      return recorded;
    },

    async recordPlan(keyId, planId) {
      const runtime = (await runtimes.list()).find(
        (r) => r.keyId === keyId && r.revokedAt === null,
      );
      if (!runtime) return null;
      const open = await store.query<AgentRunRecord>(
        "agent-run",
        { where: { runtimeId: runtime.id, state: NON_FINAL } },
        { limit: 20 },
      );
      const only = open.items.length === 1 ? (open.items[0] as AgentRunRecord) : null;
      if (only === null || only.externalRef === null) return null;
      const done = await update(only.id, (r) => {
        if (isRunFinal(r.state) || r.planIds.includes(planId)) return null;
        return {
          ...r,
          planIds: [...r.planIds, planId],
          waitingOnPlanId: planId,
          state: "input-required" as const,
        };
      });
      return done ? only.id : null;
    },

    get: load,

    async list(q = {}) {
      const all: AgentRunRecord[] = [];
      let cursor: string | undefined;
      for (let p = 0; p < LIST_MAX_PAGES; p++) {
        const page = await store.query<AgentRunRecord>(
          "agent-run",
          q.state ? { where: { state: q.state } } : {},
          cursor === undefined ? { limit: LIST_PAGE } : { limit: LIST_PAGE, cursor },
        );
        all.push(...page.items);
        if (page.nextCursor === null) break;
        cursor = page.nextCursor;
      }
      const finished = (r: AgentRunRecord): number | null =>
        r.finishedAt === null ? null : Date.parse(r.finishedAt);
      const kept =
        q.finishedFrom === undefined && q.finishedTo === undefined
          ? all
          : all.filter((r) => {
              const t = finished(r);
              if (t === null) return false;
              if (q.finishedFrom !== undefined && t < q.finishedFrom.getTime()) return false;
              return q.finishedTo === undefined || t < q.finishedTo.getTime();
            });
      const sorted = [...kept];
      sorted.sort(
        (a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1),
      );
      const limit = Math.min(Math.max(1, q.limit ?? LIST_LIMIT), LIST_PAGE);
      const offset = q.cursor === undefined ? 0 : Number.parseInt(q.cursor, 10);
      if (!Number.isInteger(offset) || offset < 0) {
        throw new GateError("bad-input", "the cursor is not valid");
      }
      const items = sorted.slice(offset, offset + limit);
      return { items, nextCursor: offset + limit < sorted.length ? String(offset + limit) : null };
    },

    async waiting() {
      const out: AgentRunRecord[] = [];
      let cursor: string | undefined;
      do {
        const page = await store.query<AgentRunRecord>(
          "agent-run",
          { where: { state: "input-required" } },
          cursor === undefined ? { limit: LIST_PAGE } : { limit: LIST_PAGE, cursor },
        );
        out.push(...page.items);
        cursor = page.nextCursor ?? undefined;
      } while (cursor !== undefined);
      return out;
    },

    async cancel(_actor, id) {
      const run = await load(id);
      if (isRunFinal(run.state)) {
        throw new GateError("agent.run_finished", "the run has already finished");
      }
      if (run.externalRef !== null) {
        try {
          const port = await runtimes.port(run.runtimeId);
          await port.cancel(run.externalRef);
        } catch (err) {
          if (!isPortError(err, "NotFound")) refusal(err, "the runtime could not cancel the run");
        }
      }
      const done = await update(id, (r) => {
        if (isRunFinal(r.state)) return null;
        const at = clock().toISOString();
        return {
          ...withEvents(r, [{ seq: lastSeq(r) + 1, at, type: "status", state: "canceled" }]),
          state: "canceled",
          waitingOnPlanId: null,
          finishedAt: at,
        };
      });
      return done ?? load(id);
    },

    async poll() {
      let read = 0;
      let cursor: string | undefined;
      const ids: string[] = [];
      do {
        const page = await store.query<AgentRunRecord>(
          "agent-run",
          { where: { state: NON_FINAL } },
          cursor === undefined ? { limit: LIST_PAGE } : { limit: LIST_PAGE, cursor },
        );
        ids.push(...page.items.map((r) => r.id));
        cursor = page.nextCursor ?? undefined;
      } while (cursor !== undefined);
      for (const id of ids) {
        if (polling.has(id)) continue;
        polling.add(id);
        try {
          await advance(id);
          read += 1;
        } finally {
          polling.delete(id);
        }
      }
      return read;
    },
  };
};
