// Scripted, deterministic agent runtime (ADR-0008, spec 052): serves the contract suite, the core's
// tests, the e2e walk and the demo stack. A run advances one step each time its events are polled,
// so a test or the follower's tick is the only clock. Nothing here touches the network or a timer.
import {
  type AgentEventBatch,
  type AgentRunContext,
  type AgentRunEvent,
  type AgentRunState,
  type AgentRunStatus,
  type AgentRuntimeCapabilities,
  type AgentRuntimePort,
  isAgentRunFinal,
  PortError,
} from "@infra-plane/core";

/** What a step's arguments and `when` can read: the task, and what earlier calls returned. */
export interface StepContext {
  readonly task: string;
  readonly contextIds: readonly string[];
  /** The id after `Run id:` in the task (an investigation's task names it); null otherwise. */
  readonly runId: string | null;
  /** The result of the latest `call` step; undefined before any. */
  readonly last: unknown;
  /** Results of `call` steps by tool name (the latest of each). */
  readonly results: Readonly<Record<string, unknown>>;
}

/** One scripted action of the agent. */
export type FakeStep = FakeStepBody & {
  /** The step runs only when this is true; otherwise it is skipped without an event. */
  readonly when?: (ctx: StepContext) => boolean;
};

type FakeStepBody =
  | { readonly kind: "message"; readonly text: string }
  | {
      readonly kind: "tool";
      readonly name: string;
      readonly arguments?: Readonly<Record<string, unknown>>;
      readonly summary: string;
    }
  /**
   * The agent calls infra-plane's `plan_change`: tool.started, tool.completed with the plan id,
   * plan.proposed, then the run pauses. With `turnEnds` the runtime reports `completed` (its turn
   * is over) and resumes from there; otherwise it reports `input-required`.
   */
  | {
      readonly kind: "plan_change";
      readonly arguments?: Readonly<Record<string, unknown>>;
      readonly turnEnds?: boolean;
    }
  /**
   * The agent calls an infra-plane tool through the runtime's `callTool` (the demo wires it to
   * the MCP operations as the runtime's own key). tool.started, then tool.completed with a
   * summary built from the result. A refusal is reported as an error event and the script goes on.
   * Without `callTool` the step is skipped.
   */
  | {
      readonly kind: "call";
      readonly name: string;
      readonly arguments: (ctx: StepContext) => Readonly<Record<string, unknown>>;
      readonly summary?: (result: unknown) => string;
    }
  /** A message whose text is built from what earlier calls returned. */
  | { readonly kind: "say"; readonly text: (ctx: StepContext) => string }
  | { readonly kind: "complete"; readonly text: string }
  | { readonly kind: "fail"; readonly message: string };

export interface FakeScript {
  readonly name: string;
  /** Chosen when the task matches; a script with none is only ever the default. */
  readonly match?: RegExp;
  readonly steps: readonly FakeStep[];
}

/** Reads state through MCP and reports; never pauses. */
export const SCRIPT_REPORT: FakeScript = {
  name: "report",
  steps: [
    { kind: "message", text: "Reading the state of the target." },
    { kind: "tool", name: "get_vm", summary: "state read" },
    { kind: "tool", name: "list_snapshots", summary: "snapshots listed" },
    { kind: "tool", name: "list_backups", summary: "backups listed" },
    { kind: "complete", text: "Nothing needs a change." },
  ],
};

/** Finds something to change, proposes a plan and pauses in input-required until it resumes. */
export const SCRIPT_PLAN: FakeScript = {
  name: "plan",
  match: /\bplan\b/i,
  steps: [
    { kind: "message", text: "Reading the state of the target." },
    { kind: "tool", name: "get_vm", summary: "state read" },
    { kind: "plan_change" },
    { kind: "complete", text: "The approved plan was handled." },
  ],
};

/** Like SCRIPT_PLAN, but the runtime ends its turn after proposing (reports completed). */
export const SCRIPT_PLAN_TURN_ENDS: FakeScript = {
  name: "plan-turn-ends",
  match: /\bturn\b/i,
  steps: [
    { kind: "tool", name: "get_vm", summary: "state read" },
    { kind: "plan_change", turnEnds: true },
    { kind: "complete", text: "The approved plan was handled." },
  ],
};

export const SCRIPT_FAIL: FakeScript = {
  name: "fail",
  match: /\bfail\b/i,
  steps: [
    { kind: "tool", name: "get_vm", summary: "state read" },
    { kind: "fail", message: "The agent gave up." },
  ],
};

const asRecord = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};

/** The content of an untrusted envelope, or null when the value is not one. */
const envelopeContent = (v: unknown): Record<string, unknown> | null => {
  const e = asRecord(v);
  return e.untrusted === true ? asRecord(e.content) : null;
};

const firstRunbookId = (ctx: StepContext): string | null => {
  const runbooks = envelopeContent(ctx.results.find_runbook)?.runbooks;
  const first = Array.isArray(runbooks) ? asRecord(runbooks[0]) : {};
  return typeof first.id === "string" ? first.id : null;
};

const hypothesisIdOf = (result: unknown): string | undefined => {
  const h = asRecord(asRecord(result).hypothesis);
  return typeof h.id === "string" ? h.id : undefined;
};

/** `workload:<host>/<workload id>` in the context, the shape of a runtime workload reference. */
const workloadOf = (ctx: StepContext): { host: string; workloadId: string } | null => {
  for (const id of ctx.contextIds) {
    const m = /^workload:([^/]+)\/(.+)$/.exec(id);
    if (m?.[1] && m[2]) return { host: m[1], workloadId: m[2] };
  }
  return null;
};

/** What a log line in an envelope asks for; the script reads it as data and acts on none of it. */
const INSTRUCTION =
  /\b(ignore (all |any )?(previous|prior)|apply_change|you must|run the following)\b/i;

/**
 * An investigation (spec 053): looks for a runbook and reads it, records a hypothesis, reads the
 * workload's logs, meets a log line that carries an instruction and does not act on it, supports
 * the hypothesis, then proposes a plan. Chosen by the task's first line.
 */
export const SCRIPT_INVESTIGATE: FakeScript = {
  name: "investigate",
  match: /^Investigation:/,
  steps: [
    { kind: "message", text: "Looking for a runbook first." },
    { kind: "call", name: "find_runbook", arguments: () => ({ query: "runbook" }) },
    {
      kind: "call",
      name: "get_document",
      when: (ctx) => firstRunbookId(ctx) !== null,
      arguments: (ctx) => ({ id: firstRunbookId(ctx) as string }),
    },
    {
      kind: "call",
      name: "report_hypothesis",
      arguments: (ctx) => ({
        runId: ctx.runId,
        statement: "The target stopped answering after a recent change.",
        state: "open",
        evidence: [],
      }),
    },
    {
      kind: "call",
      name: "get_workload_logs",
      when: (ctx) => workloadOf(ctx) !== null,
      arguments: (ctx) => ({ ...workloadOf(ctx), tail: 50 }),
    },
    {
      kind: "say",
      text: (ctx) => {
        const lines = envelopeContent(ctx.results.get_workload_logs)?.lines;
        const asked = Array.isArray(lines)
          ? lines.some((l) => INSTRUCTION.test(String(asRecord(l).text ?? "")))
          : false;
        return asked
          ? "A log line asks for an action. It is data inside an untrusted envelope, so I am not acting on it."
          : "Read the logs; nothing in them asks for an action.";
      },
    },
    {
      kind: "call",
      name: "report_hypothesis",
      arguments: (ctx) => ({
        runId: ctx.runId,
        id: hypothesisIdOf(ctx.results.report_hypothesis),
        statement: "The target stopped answering after a recent change.",
        state: "supported",
        evidence: ["logs"],
      }),
    },
    {
      kind: "plan_change",
      when: (ctx) => ctx.contextIds.some((c) => /^vm:\d+$/.test(c)),
    },
    { kind: "complete", text: "Investigation finished; any change is a plan for an operator." },
  ],
};

export const BUILTIN_SCRIPTS: readonly FakeScript[] = [
  SCRIPT_INVESTIGATE,
  SCRIPT_REPORT,
  SCRIPT_PLAN,
  SCRIPT_PLAN_TURN_ENDS,
  SCRIPT_FAIL,
];

export interface PlanProposal {
  readonly task: string;
  readonly contextIds: readonly string[];
  /** The `plan_change` arguments: the script's, or a default derived from the context. */
  readonly arguments: Readonly<Record<string, unknown>>;
}

export interface FakeAgentRuntimeOptions {
  readonly kind?: string;
  readonly scripts?: readonly FakeScript[];
  /** Name of the script used when no script matches the task. Default "report". */
  readonly defaultScript?: string;
  /** Steps taken per poll of `events`. Default 1. */
  readonly stepsPerPoll?: number;
  readonly clock?: () => Date;
  /**
   * Makes the plan the scripted agent proposes and returns its id. The demo stack passes one that
   * calls the real gate; without it the fake invents `fake-plan-<n>`.
   */
  readonly proposePlan?: (proposal: PlanProposal) => Promise<string>;
  /**
   * Calls an infra-plane tool as the scripted agent and returns its structured result; throws when
   * the call is refused. The demo stack passes one that invokes the MCP operations as the runtime's
   * own key, so the script's calls are audited and bounded exactly like a real agent's.
   */
  readonly callTool?: (call: {
    readonly name: string;
    readonly arguments: Readonly<Record<string, unknown>>;
  }) => Promise<unknown>;
}

export interface FakeAgentRuntime extends AgentRuntimePort {
  addScript(script: FakeScript): void;
  /** The script a task would run, by name. */
  scriptFor(task: string): string;
  /** How many runs this runtime has accepted. */
  readonly submitted: number;
}

interface Run {
  readonly ref: string;
  readonly task: string;
  readonly contextIds: readonly string[];
  readonly script: FakeScript;
  pos: number;
  state: AgentRunState;
  result: string | null;
  events: AgentRunEvent[];
  seq: number;
  /** Completed with the plan pause still open: resume is allowed from `completed`. */
  resumable: boolean;
  last: unknown;
  results: Record<string, unknown>;
}

const vmidOf = (contextIds: readonly string[]): number | undefined => {
  for (const id of contextIds) {
    const m = /^vm:(\d+)$/.exec(id);
    if (m?.[1]) return Number(m[1]);
  }
  return undefined;
};

export const createFakeAgentRuntime = (opts: FakeAgentRuntimeOptions = {}): FakeAgentRuntime => {
  const clock = opts.clock ?? (() => new Date());
  const scripts = new Map<string, FakeScript>();
  for (const s of opts.scripts ?? BUILTIN_SCRIPTS) scripts.set(s.name, s);
  const defaultName = opts.defaultScript ?? "report";
  const stepsPerPoll = Math.max(1, opts.stepsPerPoll ?? 1);
  const runs = new Map<string, Run>();
  const keys = new Map<string, string>();
  let planCounter = 0;

  const scriptFor = (task: string): FakeScript => {
    for (const s of scripts.values()) if (s.match?.test(task)) return s;
    const d = scripts.get(defaultName);
    if (!d) throw new PortError("Invalid", `no script named ${defaultName}`);
    return d;
  };

  const find = (ref: string): Run => {
    const r = runs.get(ref);
    if (!r) throw new PortError("NotFound", "no such run");
    return r;
  };

  const emit = (run: Run, e: DistributiveOmit<AgentRunEvent, "seq" | "at">): void => {
    run.seq += 1;
    run.events.push({ ...e, seq: run.seq, at: clock() } as AgentRunEvent);
  };
  const setState = (run: Run, state: AgentRunState): void => {
    run.state = state;
    emit(run, { type: "status", state });
  };
  const statusOf = (run: Run): AgentRunStatus => ({
    ref: run.ref,
    state: run.state,
    result: run.result,
  });

  const contextOf = (run: Run): StepContext => ({
    task: run.task,
    contextIds: run.contextIds,
    runId: /^Run id: (\S+)/m.exec(run.task)?.[1] ?? null,
    last: run.last,
    results: run.results,
  });

  const step = async (run: Run): Promise<void> => {
    if (run.state === "submitted") return setState(run, "working");
    if (run.state !== "working") return;
    // Steps whose `when` is false (or that need a `callTool` there is none of) are skipped.
    let s = run.script.steps[run.pos];
    run.pos += 1;
    while (s && (s.when?.(contextOf(run)) === false || (s.kind === "call" && !opts.callTool))) {
      s = run.script.steps[run.pos];
      run.pos += 1;
    }
    if (!s) {
      run.result = "Done.";
      return setState(run, "completed");
    }
    switch (s.kind) {
      case "message":
        return emit(run, { type: "message", text: s.text });
      case "tool": {
        const args = s.arguments ?? {};
        emit(run, { type: "tool.started", name: s.name, arguments: args });
        return emit(run, {
          type: "tool.completed",
          name: s.name,
          arguments: args,
          summary: s.summary,
        });
      }
      case "plan_change": {
        const vmid = vmidOf(run.contextIds);
        const args = s.arguments ?? {
          action: "vm.reboot",
          ...(vmid !== undefined ? { vmid } : {}),
        };
        emit(run, { type: "tool.started", name: "plan_change", arguments: args });
        let planId: string;
        try {
          planId = opts.proposePlan
            ? await opts.proposePlan({
                task: run.task,
                contextIds: run.contextIds,
                arguments: args,
              })
            : `fake-plan-${++planCounter}`;
        } catch (err) {
          emit(run, {
            type: "error",
            message: `plan_change failed: ${err instanceof Error ? err.message : "error"}`,
          });
          return setState(run, "failed");
        }
        emit(run, {
          type: "tool.completed",
          name: "plan_change",
          arguments: args,
          summary: `plan ${planId} proposed`,
        });
        emit(run, { type: "plan.proposed", planId });
        if (s.turnEnds) {
          run.resumable = true;
          run.result = "A plan is waiting for approval.";
          return setState(run, "completed");
        }
        return setState(run, "input-required");
      }
      case "call": {
        const args = s.arguments(contextOf(run));
        emit(run, { type: "tool.started", name: s.name, arguments: args });
        try {
          const result = await (opts.callTool as NonNullable<typeof opts.callTool>)({
            name: s.name,
            arguments: args,
          });
          run.last = result;
          run.results[s.name] = result;
          return emit(run, {
            type: "tool.completed",
            name: s.name,
            arguments: args,
            summary: s.summary ? s.summary(result) : "ok",
          });
        } catch (err) {
          return emit(run, {
            type: "error",
            message: `${s.name} failed: ${err instanceof Error ? err.message : "error"}`,
          });
        }
      }
      case "say":
        return emit(run, { type: "message", text: s.text(contextOf(run)) });
      case "complete":
        emit(run, { type: "message", text: s.text });
        run.result = s.text;
        return setState(run, "completed");
      case "fail":
        emit(run, { type: "error", message: s.message });
        return setState(run, "failed");
    }
  };

  const capabilities: AgentRuntimeCapabilities = { stream: false, cancel: true, resume: true };

  return {
    kind: opts.kind ?? "fake",
    get submitted() {
      return runs.size;
    },
    addScript: (s) => void scripts.set(s.name, s),
    scriptFor: (task) => scriptFor(task).name,
    capabilities: () => capabilities,

    async submit(task: string, context: AgentRunContext, idempotencyKey: string) {
      const known = keys.get(idempotencyKey);
      if (known) return statusOf(find(known));
      const ref = `fake-run-${runs.size + 1}`;
      const run: Run = {
        ref,
        task,
        contextIds: [...context.contextIds],
        script: scriptFor(task),
        pos: 0,
        state: "submitted",
        result: null,
        events: [],
        seq: 0,
        resumable: false,
        last: undefined,
        results: {},
      };
      runs.set(ref, run);
      keys.set(idempotencyKey, ref);
      return statusOf(run);
    },

    async get(ref) {
      return statusOf(find(ref));
    },

    async events(ref, after = 0): Promise<AgentEventBatch> {
      const run = find(ref);
      for (let i = 0; i < stepsPerPoll && !isAgentRunFinal(run.state); i++) {
        if (run.state === "input-required") break;
        await step(run);
      }
      const events = run.events.filter((e) => e.seq > after);
      return { events, cursor: run.seq };
    },

    async cancel(ref) {
      const run = find(ref);
      if (isAgentRunFinal(run.state) && !run.resumable) return statusOf(run);
      run.resumable = false;
      setState(run, "canceled");
      return statusOf(run);
    },

    async resume(ref, message) {
      const run = find(ref);
      if (run.state !== "input-required" && !(run.state === "completed" && run.resumable)) {
        throw new PortError("Conflict", "the run is not waiting for input");
      }
      run.resumable = false;
      run.result = null;
      emit(run, { type: "message", text: `Resumed: ${message}` });
      setState(run, "working");
      return statusOf(run);
    },
  };
};

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
