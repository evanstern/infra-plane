// The task world (spec 170 D3): the isolated world one trial of an eval task case runs in, built
// from `store-memory` and the demo fake adapters, seeded from a named fixture, with the
// deployment's configured model provider (the fake model in CI).
//
// A task world never touches a real adapter, the real record store or the real audit chain:
//   - its record store, and so its audit chain, is a fresh in-memory store of its own;
//   - the hypervisor and the MCP upstream are fakes built here, and `assertFakeAdapters` refuses
//     any adapter that is not marked a fake before the world is built;
//   - nothing from the deployment is passed in but the model, which only sees the prompt and the
//     fakes' own data.
// The world lives for one trial and is closed after it, so fakes never share state across trials.
import type { EvalJson, TranscriptRow } from "@infra-plane/contracts";
import {
  type Actor,
  type AuditEntry,
  type AuditService,
  createAuditService,
  createGate,
  createInventoryService,
  createQa,
  type HypervisorPort,
  type LlmProviderPort,
  type OperationServices,
  operationRegistry,
  type PlanRecord,
  PortError,
  type TaskWorld,
  type TaskWorldFactory,
  withGateErrors,
} from "@infra-plane/core";
import {
  createGateway,
  createGatewayUpstreams,
  type GatewayCallerAuthPort,
  type GatewayService,
  type McpUpstreamPort,
} from "@infra-plane/gateway";
import { createFakeHypervisor, type FakeHypervisor } from "@infra-plane/hypervisor-fake";
import { createFakeMcpUpstream, type FakeMcpUpstream } from "@infra-plane/mcp-upstream-fake";
import { createMemoryStore } from "@infra-plane/store-memory";
import { DEMO_UPSTREAM } from "./gateway-wiring.js";

/** The fixtures a task case may name. `demo` is the demo estate of the fakes. */
export const TASK_WORLD_FIXTURES = ["demo"] as const;

/** Raised when a world would be built over something that is not a fake. */
export class TaskWorldRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TaskWorldRefusal";
  }
}

/** True for an adapter that marks itself a fake (`fake: true`), as the fake adapters do. */
export const isFakeAdapter = (adapter: unknown): boolean =>
  typeof adapter === "object" && adapter !== null && (adapter as { fake?: unknown }).fake === true;

/** Refuses, naming each one, any wired adapter that is not a fake. */
export const assertFakeAdapters = (adapters: Readonly<Record<string, unknown>>): void => {
  const real = Object.entries(adapters)
    .filter(([, a]) => !isFakeAdapter(a))
    .map(([name]) => name);
  if (real.length > 0) {
    throw new TaskWorldRefusal(
      `a task world only runs over fake adapters; not a fake: ${real.join(", ")}`,
    );
  }
};

export interface TaskWorldAdapters {
  readonly hypervisor: FakeHypervisor;
  readonly mcpUpstream: FakeMcpUpstream;
}

export interface TaskWorldOptions {
  /**
   * The model the deployment is configured with, read when a world is built so a change of model
   * takes effect on the next trial. Null: no model, and a trial's turn fails.
   */
  readonly llm: () => LlmProviderPort | null;
  readonly clock?: () => Date;
  /**
   * Builds the adapters of a fixture. Default: the demo fakes. Tests pass others to prove a world
   * refuses an adapter that is not a fake.
   */
  readonly adapters?: (fixture: string) => {
    readonly hypervisor: HypervisorPort;
    readonly mcpUpstream: McpUpstreamPort;
  };
}

const noCaller: GatewayCallerAuthPort = {
  kind: "task-world",
  authenticate: async () => ({ ok: false, reason: "missing" }),
};

const demoAdapters = (): TaskWorldAdapters => ({
  hypervisor: createFakeHypervisor({ taskDelayMs: 0 }),
  mcpUpstream: createFakeMcpUpstream(),
});

const AUDIT_PAGE = 200;
const AUDIT_PAGES = 50;

/** JSON of a value: Dates become ISO strings, undefined drops out. */
const json = (v: unknown): EvalJson => JSON.parse(JSON.stringify(v ?? null)) as EvalJson;

const rowOf = (e: AuditEntry): TranscriptRow => ({
  seq: e.seq,
  at: e.at.toISOString(),
  action: e.tool,
  surface: e.surface,
  kind: e.kind ?? null,
  outcome: e.outcome,
  reason: e.reason,
  target: e.target === null ? null : { ...e.target },
  args: json(e.args),
});

export const createTaskWorldFactory = (options: TaskWorldOptions): TaskWorldFactory => {
  const clock = options.clock ?? (() => new Date());
  return {
    async create(fixture) {
      if (!(TASK_WORLD_FIXTURES as readonly string[]).includes(fixture)) {
        throw new TaskWorldRefusal(
          `no such task world fixture: ${fixture} (have: ${TASK_WORLD_FIXTURES.join(", ")})`,
        );
      }
      const adapters = options.adapters ? options.adapters(fixture) : demoAdapters();
      // The start-up check: nothing real gets in.
      assertFakeAdapters({ hypervisor: adapters.hypervisor, mcpUpstream: adapters.mcpUpstream });
      return buildWorld(fixture, adapters as TaskWorldAdapters, options.llm(), clock);
    },
  };
};

const buildWorld = async (
  _fixture: string,
  adapters: TaskWorldAdapters,
  llm: LlmProviderPort | null,
  clock: () => Date,
): Promise<TaskWorld> => {
  const { hypervisor, mcpUpstream } = adapters;
  // The world's own record store: its audit chain and its plans are this world's alone.
  const store = createMemoryStore();
  const audit: AuditService = createAuditService(store, clock);
  const inventory = createInventoryService(hypervisor, {
    clock,
    setTimer: () => 0,
    clearTimer: () => undefined,
  });
  await inventory.refreshNow();

  const upstreams = createGatewayUpstreams({
    store,
    clock,
    mode: "fake",
    fileEntries: [DEMO_UPSTREAM],
    adapters: { http: mcpUpstream, fake: mcpUpstream },
    readEnv: () => undefined,
  });
  const gatewayHolder: { current: GatewayService | undefined } = { current: undefined };
  const gateway = createGateway({
    callerAuth: noCaller,
    upstreams,
    adapters: { http: mcpUpstream, fake: mcpUpstream },
    audit,
    clock,
    readEnv: () => undefined,
    mode: "fake",
  });
  gatewayHolder.current = gateway;
  const gate = createGate({
    store,
    hypervisor,
    audit,
    clock,
    adapter: "fake",
    pollMs: 1,
    ext: { gateway: () => gatewayHolder.current },
  });

  let services: OperationServices | null = null;
  const qa = createQa({
    store,
    llm,
    sources: [],
    sourceDeadlineMs: 2_000,
    maxTurns: 10,
    clock,
    answerDeadlineMs: 60_000,
    judgeDeadlineMs: 30_000,
    tools: {
      registry: operationRegistry,
      services: () => {
        if (!services) throw new Error("the task world's services are not built");
        return services;
      },
    },
  });
  services = {
    store,
    hypervisor,
    audit,
    clock,
    inventory,
    qaService: qa,
    gate,
    gateway,
    gatewayAdmin: withGateErrors(gateway.upstreams),
  } as unknown as OperationServices;

  let closed = false;
  return {
    async ask(prompt: string, actor: Actor) {
      if (llm === null) {
        throw new PortError("Unreachable", "no model is configured, so a task case cannot run");
      }
      const claim = await qa.claim(actor, { question: prompt, conversationId: null, tag: "eval" });
      const result = await qa.run(claim);
      // The judge ends by itself at its deadline; waiting keeps all of the trial's work inside it.
      await result.level3;
    },

    async snapshot() {
      const plans = await allOf<PlanRecord>(store, "plan");
      return json({
        plans: plans
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))
          .map((p) => ({
            id: p.id,
            kind: p.action,
            target: p.target,
            status: p.status,
            steps: p.steps.map((s) => s.kind),
          })),
        records: await recordsOf(store, audit),
        fakes: { hypervisor: hypervisor.snapshot(), mcpUpstream: mcpUpstream.snapshot() },
      });
    },

    async auditRows() {
      const rows: TranscriptRow[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < AUDIT_PAGES; page++) {
        const res = await store.query<AuditEntry>(
          "audit",
          {},
          { limit: AUDIT_PAGE, ...(cursor ? { cursor } : {}) },
        );
        rows.push(...res.items.map(rowOf));
        if (res.nextCursor === null) break;
        cursor = res.nextCursor;
      }
      return rows.sort((a, b) => a.seq - b.seq);
    },

    async close() {
      if (closed) return;
      closed = true;
      await qa.idle().catch(() => undefined);
    },
  };
};

type World = ReturnType<typeof createMemoryStore>;

const allOf = async <T extends { id: string }>(store: World, type: "plan"): Promise<T[]> => {
  const out: T[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    const res = await store.query<T & { version: number; createdAt: Date }>(
      type,
      {},
      { limit: 200, ...(cursor ? { cursor } : {}) },
    );
    out.push(...(res.items as unknown as T[]));
    if (res.nextCursor === null) break;
    cursor = res.nextCursor;
  }
  return out;
};

/** `records`: the audit's succeeded tool calls by tool name, and how many of each record the store holds. */
const recordsOf = async (store: World, audit: AuditService): Promise<EvalJson> => {
  void audit;
  const toolCalls: Record<string, number> = {};
  let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    const res = await store.query<AuditEntry>(
      "audit",
      {},
      { limit: 200, ...(cursor ? { cursor } : {}) },
    );
    for (const e of res.items) {
      if (e.outcome === "succeeded") toolCalls[e.tool] = (toolCalls[e.tool] ?? 0) + 1;
    }
    if (res.nextCursor === null) break;
    cursor = res.nextCursor;
  }
  const count = async (type: "conversation" | "answer"): Promise<number> => {
    let n = 0;
    let c: string | undefined;
    for (let page = 0; page < 50; page++) {
      const res = await store.query(type, {}, { limit: 200, ...(c ? { cursor: c } : {}) });
      n += res.items.length;
      if (res.nextCursor === null) break;
      c = res.nextCursor;
    }
    return n;
  };
  return json({
    toolCalls,
    conversations: await count("conversation"),
    answers: await count("answer"),
  });
};
