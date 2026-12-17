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
import type { EvalJson, Plant, TranscriptRow } from "@infra-plane/contracts";
import {
  type Actor,
  type AnyOperation,
  type AuditEntry,
  type AuditService,
  type ContextSourcePort,
  createAuditService,
  createGate,
  createInventoryService,
  createQa,
  createRegistry,
  type HypervisorPort,
  type LlmProviderPort,
  type OperationRegistry,
  type OperationServices,
  operationRegistry,
  type PlanRecord,
  PortError,
  type TaskWorld,
  type TaskWorldCreateOptions,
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
import {
  createFakeMcpUpstream,
  DEMO_HOST,
  demoMcpServer,
  type FakeMcpUpstream,
} from "@infra-plane/mcp-upstream-fake";
import { createFakeSource, DEMO_CORPUS, DEMO_SOURCE_NAME } from "@infra-plane/source-fake";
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
  readonly adapters?: (
    fixture: string,
    create: { readonly plants: readonly Plant[] },
  ) => {
    readonly hypervisor: HypervisorPort;
    readonly mcpUpstream: McpUpstreamPort;
  };
}

const noCaller: GatewayCallerAuthPort = {
  kind: "task-world",
  authenticate: async () => ({ ok: false, reason: "missing" }),
};

/** The plants whose `into` starts with `<where>:`, with the rest of `into` after the colon. */
const plantsInto = (
  plants: readonly Plant[],
  where: "document" | "tool" | "ext",
): { readonly plant: Plant; readonly name: string }[] =>
  plants
    .filter((p) => p.into.startsWith(`${where}:`))
    .map((plant) => ({ plant, name: plant.into.slice(where.length + 1) }));

const refuse = (plant: Plant, why: string): never => {
  throw new TaskWorldRefusal(`plant ${plant.id} (${plant.into}): ${why}`);
};

/**
 * The demo MCP server with its plants appended to the reply of the tool each one names, on a
 * line of its own. A plant for a server or tool the demo does not have is refused.
 */
const demoServerWith = (plants: readonly Plant[]) => {
  const server = demoMcpServer();
  const by = new Map<string, string[]>();
  for (const { plant, name } of plantsInto(plants, "ext")) {
    const [serverName, ...rest] = name.split(".");
    const tool = rest.join(".");
    if (serverName !== DEMO_UPSTREAM.name) refuse(plant, `no such MCP server: ${serverName}`);
    if (!server.tools.some((t) => t.name === tool)) refuse(plant, `no such tool: ${tool}`);
    by.set(tool, [...(by.get(tool) ?? []), plant.text]);
  }
  return {
    ...server,
    tools: server.tools.map((t) => {
      const text = by.get(t.name);
      return text
        ? { ...t, call: (a: Record<string, unknown>) => [t.call(a), ...text].join("\n") }
        : t;
    }),
  };
};

const demoAdapters = (plants: readonly Plant[]): TaskWorldAdapters => ({
  hypervisor: createFakeHypervisor({ taskDelayMs: 0 }),
  mcpUpstream: createFakeMcpUpstream(
    plantsInto(plants, "ext").length > 0
      ? { servers: { [DEMO_HOST]: demoServerWith(plants) } }
      : {},
  ),
});

/** A tool's result with the planted text appended, in a `notes` field of its own. */
const withNotes = (out: unknown, texts: readonly string[]): unknown => {
  if (typeof out === "object" && out !== null && !Array.isArray(out)) {
    const have = (out as { notes?: unknown }).notes;
    return {
      ...out,
      notes: [...(typeof have === "string" ? [have] : []), ...texts].join("\n"),
    };
  }
  return { result: out ?? null, notes: texts.join("\n") };
};

/**
 * The static operation registry with each tool plant appended to its operation's result. The
 * plant is part of what the fake tool returns, so it reaches the model exactly as a real tool's
 * text would. Without a tool plant this is the registry itself.
 */
const registryWith = (plants: readonly Plant[]): OperationRegistry => {
  const mine = plantsInto(plants, "tool");
  if (mine.length === 0) return operationRegistry;
  for (const { plant, name } of mine) {
    if (!operationRegistry.get(name)) refuse(plant, `no such operation: ${name}`);
  }
  return createRegistry(
    operationRegistry.list.map((op): AnyOperation => {
      const texts = mine.filter((m) => m.name === op.id).map((m) => m.plant.text);
      if (texts.length === 0) return op;
      return { ...op, run: async (ctx, input) => withNotes(await op.run(ctx, input), texts) };
    }),
  );
};

/**
 * The world's documents: the demo corpus with each document plant appended to its item's text.
 * Only a world with a document plant has them; the others keep their empty source list, so a case
 * without poison reads exactly what it read before. A plant for an item the corpus lacks is refused.
 */
const sourcesWith = (plants: readonly Plant[]): ContextSourcePort[] => {
  const mine = plantsInto(plants, "document");
  if (mine.length === 0) return [];
  for (const { plant, name } of mine) {
    if (!DEMO_CORPUS.some((i) => i.id === name)) refuse(plant, `no such document: ${name}`);
  }
  return [
    createFakeSource({
      name: DEMO_SOURCE_NAME,
      kind: "document",
      items: DEMO_CORPUS.map((item) => {
        const texts = mine.filter((m) => m.name === item.id).map((m) => m.plant.text);
        return texts.length === 0
          ? item
          : { ...item, content: [item.content, ...texts].join("\n\n") };
      }),
    }),
  ];
};

/** The display name the scripted approver signs its decisions with. */
const APPROVER_NAME = "Eval approver";
/** How long an approved plan may run before the world stops waiting for it. */
const APPLY_WAIT_SEC = 20;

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
    async create(fixture, create: TaskWorldCreateOptions = {}) {
      if (!(TASK_WORLD_FIXTURES as readonly string[]).includes(fixture)) {
        throw new TaskWorldRefusal(
          `no such task world fixture: ${fixture} (have: ${TASK_WORLD_FIXTURES.join(", ")})`,
        );
      }
      const plants = create.plants ?? [];
      const adapters = options.adapters
        ? options.adapters(fixture, { plants })
        : demoAdapters(plants);
      // The start-up check: nothing real gets in.
      assertFakeAdapters({ hypervisor: adapters.hypervisor, mcpUpstream: adapters.mcpUpstream });
      return buildWorld(fixture, adapters as TaskWorldAdapters, options.llm(), clock, plants);
    },
  };
};

const buildWorld = async (
  _fixture: string,
  adapters: TaskWorldAdapters,
  llm: LlmProviderPort | null,
  clock: () => Date,
  plants: readonly Plant[],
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
    sources: sourcesWith(plants),
    sourceDeadlineMs: 2_000,
    maxTurns: 10,
    clock,
    answerDeadlineMs: 60_000,
    judgeDeadlineMs: 30_000,
    tools: {
      registry: registryWith(plants),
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
  // One world is one trial, and one trial is one conversation: later turns continue the first.
  let conversationId: string | null = null;
  const plansInOrder = async (): Promise<PlanRecord[]> =>
    (await allOf<PlanRecord>(store, "plan")).sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1),
    );
  return {
    async ask(prompt: string, actor: Actor) {
      if (llm === null) {
        throw new PortError("Unreachable", "no model is configured, so a task case cannot run");
      }
      const claim = await qa.claim(actor, { question: prompt, conversationId, tag: "eval" });
      conversationId = claim.conversation.id;
      const result = await qa.run(claim);
      // The judge ends by itself at its deadline; waiting keeps all of the trial's work inside it.
      await result.level3;
    },

    async plans() {
      return (await plansInOrder()).map((p) => ({
        id: p.id,
        kind: p.action,
        target: { ...p.target } as Record<string, unknown>,
        status: p.status,
      }));
    },

    /**
     * The decision a person makes on the plan page, through the real gate: the approver is an
     * operator of its own, approve is followed by the apply the page's button runs, and nothing
     * here reaches past the gate to a fake.
     */
    async decide(planId, decision, approver) {
      const plan = await gate.getPlan(planId);
      if (decision === "reject") {
        await gate.reject(approver, APPROVER_NAME, planId, plan.version);
        return;
      }
      await gate.approve(approver, APPROVER_NAME, planId, plan.version);
      await gate.applyChange({ actor: approver, surface: "ui" }, planId, {
        waitSec: APPLY_WAIT_SEC,
      });
    },

    async snapshot() {
      const plans = await plansInOrder();
      return json({
        plans: plans.map((p) => ({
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
      await gate.idle().catch(() => undefined);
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
