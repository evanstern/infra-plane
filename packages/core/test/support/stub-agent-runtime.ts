// A hand-driven AgentRuntimePort for the run service tests: the test decides what each run's
// state and events are. (The scripted fake lives in its own package, which the core never imports.)
import {
  type AgentEventBatch,
  type AgentRunContext,
  type AgentRunEvent,
  type AgentRunState,
  type AgentRunStatus,
  type AgentRuntimePort,
  PortError,
} from "../../src/index.js";

type NewEvent = AgentRunEvent extends infer E
  ? E extends unknown
    ? Omit<E, "seq" | "at">
    : never
  : never;

export interface StubAgentRuntime extends AgentRuntimePort {
  state: AgentRunState;
  result: string | null;
  readonly log: AgentRunEvent[];
  readonly submits: { task: string; contextIds: readonly string[]; key: string }[];
  readonly resumes: string[];
  readonly cancels: string[];
  /** Makes the next reads throw this. */
  failWith: PortError | null;
  push(...e: NewEvent[]): void;
}

export const createStubAgentRuntime = (clock: () => Date = () => new Date()): StubAgentRuntime => {
  const byKey = new Map<string, string>();
  const stub: StubAgentRuntime = {
    kind: "stub",
    state: "submitted",
    result: null,
    log: [],
    submits: [],
    resumes: [],
    cancels: [],
    failWith: null,
    push(...es) {
      for (const e of es) {
        stub.log.push({ ...e, seq: stub.log.length + 1, at: clock() } as AgentRunEvent);
      }
    },
    capabilities: () => ({ stream: false, cancel: true, resume: true }),
    async submit(task: string, ctx: AgentRunContext, key: string): Promise<AgentRunStatus> {
      if (stub.failWith) throw stub.failWith;
      const known = byKey.get(key);
      if (!known) {
        byKey.set(key, "stub-run-1");
        stub.submits.push({ task, contextIds: ctx.contextIds, key });
      }
      return { ref: "stub-run-1", state: stub.state, result: null };
    },
    async get(ref) {
      if (stub.failWith) throw stub.failWith;
      return { ref, state: stub.state, result: stub.result };
    },
    async events(_ref, after = 0): Promise<AgentEventBatch> {
      if (stub.failWith) throw stub.failWith;
      return { events: stub.log.filter((e) => e.seq > after), cursor: stub.log.length };
    },
    async cancel(ref) {
      stub.cancels.push(ref);
      stub.state = "canceled";
      return { ref, state: "canceled", result: null };
    },
    async resume(ref, message) {
      if (stub.state !== "input-required" && stub.state !== "completed") {
        throw new PortError("Conflict", "not waiting");
      }
      stub.resumes.push(message);
      stub.state = "working";
      return { ref, state: "working", result: null };
    },
  };
  return stub;
};
