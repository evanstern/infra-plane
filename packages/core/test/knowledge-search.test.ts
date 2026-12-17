// Spec 120 (TASK-149): the assistant searches the knowledge sources with its own query.
import type { ToolStepView } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  ASSIST_BASE_TOOLS,
  ASSIST_PROFILES,
  type AuditInput,
  createKnowledgeService,
  DEFAULT_AGENT_TOOL_SET,
  invokeOperation,
  type OperationServices,
  operationRegistry,
  portFeatures,
  resolveProfileToolSet,
  runToolPhase,
} from "../src/index.js";
import { ask, operator } from "./support/qa-harness.js";
import { createStubLlm } from "./support/stub-llm.js";
import { createStubSource } from "./support/stub-source.js";
import { callsOf, setupToolTurn } from "./support/tool-turn.js";

const NOW = new Date("2026-12-13T10:00:00Z");
const clock = () => NOW;

const NOTE = "The media pool is rebuilt from the cold copy on the second Sunday of the month.";
const notes = () =>
  createStubSource({
    name: "notes",
    items: [
      { id: "pool-rebuild", title: "Pool rebuild", content: NOTE, version: "v7" },
      { id: "other", title: "Other", content: "Unrelated text about printers." },
    ],
    hitIds: ["pool-rebuild", "other"],
  });
const live = () =>
  createStubSource({
    name: "hypervisor",
    kind: "live",
    items: [{ id: "inventory", title: "Inventory", content: "vm-example-01 running" }],
    hitIds: ["inventory"],
  });
const personal = () =>
  createStubSource({
    name: "mynotes",
    personal: true,
    items: [{ id: "p1", title: "Mine", content: "private" }],
    hitIds: ["p1"],
  });

const service = (sources = [notes(), live(), personal()]) =>
  createKnowledgeService({ sources, deadlineMs: 200, clock });

const makeServices = (knowledge?: ReturnType<typeof service>) => {
  const entries: AuditInput[] = [];
  const services = {
    audit: {
      record: async (i: AuditInput) => {
        entries.push(i);
        return i as never;
      },
      verify: async () => ({ intact: true as const }),
    },
    clock,
    ...(knowledge ? { knowledge } : {}),
  } as unknown as OperationServices;
  return { services, entries };
};

const invoke = (services: OperationServices, name: string, args: unknown) =>
  invokeOperation(operationRegistry, name, args, {
    services,
    actor: operator,
    surface: "ui",
    via: "assistant",
  });

describe("the knowledge service", () => {
  it("searches document sources only: no live source, no personal notes", async () => {
    const k = service();
    expect(k.names()).toEqual(["notes"]);
    const r = await k.search("media pool rebuild");
    expect(r.searched).toEqual(["notes"]);
    expect(r.hits.map((h) => `${h.source}:${h.itemId}`)).toEqual([
      "notes:pool-rebuild",
      "notes:other",
    ]);
    expect(r.hits[0]).toMatchObject({ title: "Pool rebuild", snippet: null });
  });

  it("honours the limit and the source filter, and names a failed and a timed-out source", async () => {
    const down = createStubSource({ name: "down", items: [{ id: "x", content: "x" }] });
    down.down = true;
    const slow = createStubSource({ name: "slow", items: [{ id: "y", content: "pool" }] });
    slow.delayMs = 400;
    const k = service([notes(), down, slow]);
    const r = await k.search("pool", { limit: 1 });
    expect(r.hits).toHaveLength(1);
    expect(r.failed).toEqual(["down"]);
    expect(r.timedOut).toEqual(["slow"]);
    const only = await k.search("pool", { sources: ["notes"] });
    expect(only.searched).toEqual(["notes"]);
    expect(only.failed).toEqual([]);
  });

  it("asks an opt-in source only when asked to, or when the caller says it is the assistant (spec 179 D3)", async () => {
    const memory = createStubSource({
      name: "memory",
      optIn: true,
      items: [{ id: "m1", content: "pool note" }],
      hitIds: ["m1"],
    });
    const k = service([notes(), memory]);
    expect(k.names()).toEqual(["notes", "memory"]);
    expect((await k.search("pool")).searched).toEqual(["notes"]);
    expect((await k.search("pool", { includeOptIn: true })).searched).toEqual(["notes", "memory"]);
    expect((await k.search("pool", { sources: ["memory"] })).searched).toEqual(["memory"]);
  });

  it("fetches through the source and its cache; an unknown source is null", async () => {
    const src = notes();
    const k = service([src]);
    const a = await k.fetch("notes", "pool-rebuild");
    expect(a?.item?.content).toBe(NOTE);
    await k.fetch("notes", "pool-rebuild");
    expect(src.calls.fetch).toBe(1);
    expect(await k.fetch("hypervisor", "inventory")).toBeNull();
    expect((await k.fetch("notes", "missing"))?.item).toBeNull();
  });
});

describe("knowledge_search and knowledge_fetch", () => {
  it("are read operations offered only with a knowledge source configured", () => {
    for (const id of ["knowledge_search", "knowledge_fetch"]) {
      const op = operationRegistry.get(id);
      expect(op?.effect).toBe("read");
      expect(op?.requires).toEqual({ port: "knowledge", feature: "configured" });
      expect(DEFAULT_AGENT_TOOL_SET.operations).toContain(id);
      expect(ASSIST_BASE_TOOLS).toContain(id);
    }
    const hv = { capabilities: () => ({}) } as never;
    expect(portFeatures({ hypervisor: hv, knowledge: service() })).toHaveProperty("knowledge");
    expect(portFeatures({ hypervisor: hv })).not.toHaveProperty("knowledge");
    expect(portFeatures({ hypervisor: hv, knowledge: service([live()]) })).not.toHaveProperty(
      "knowledge",
    );
  });

  it("knowledge_search returns hits inside the untrusted envelope and audits a read", async () => {
    const { services, entries } = makeServices(service());
    const out = await invoke(services, "knowledge_search", { query: "media pool rebuild" });
    expect(out.kind).toBe("ok");
    if (out.kind !== "ok") return;
    expect(out.value).toMatchObject({
      searched: ["notes"],
      count: 2,
      failed: [],
      timedOut: [],
      hits: { untrusted: true, source: "knowledge" },
    });
    expect(entries.map((e) => e.kind)).toEqual(["read", "read"]);
  });

  it("knowledge_search includes opt-in sources for an operator's assistant and leaves them out for an agent", async () => {
    const memory = createStubSource({
      name: "memory",
      optIn: true,
      items: [{ id: "m1", content: "pool note" }],
      hitIds: ["m1"],
    });
    const { services } = makeServices(service([notes(), memory]));
    const asOperator = await invoke(services, "knowledge_search", { query: "pool" });
    const asAgent = await invokeOperation(
      operationRegistry,
      "knowledge_search",
      { query: "pool" },
      {
        services,
        actor: { kind: "agent", keyId: "k1", keyName: "k" } as never,
        surface: "mcp",
      },
    );
    expect(asOperator.kind === "ok" && asOperator.value.searched).toEqual(["notes", "memory"]);
    expect(asAgent.kind === "ok" && asAgent.value.searched).toEqual(["notes"]);
  });

  it("refuses an unknown source and an unknown item as not-found", async () => {
    const { services } = makeServices(service());
    for (const [name, args] of [
      ["knowledge_search", { query: "pool", sources: ["nope"] }],
      ["knowledge_search", { query: "pool", sources: ["hypervisor"] }],
      ["knowledge_fetch", { source: "nope", itemId: "x" }],
      ["knowledge_fetch", { source: "hypervisor", itemId: "inventory" }],
      ["knowledge_fetch", { source: "notes", itemId: "missing" }],
    ] as const) {
      const out = await invoke(services, name, args);
      expect(out.kind, `${name} ${JSON.stringify(args)}`).toBe("refused");
      if (out.kind === "refused") expect(out.code).toBe("not-found");
    }
  });

  it("knowledge_fetch wraps the item and reports a source that failed as not found", async () => {
    const src = notes();
    const { services } = makeServices(service([src]));
    const ok = await invoke(services, "knowledge_fetch", {
      source: "notes",
      itemId: "pool-rebuild",
    });
    expect(ok.kind === "ok" && ok.value).toMatchObject({
      found: true,
      item: {
        version: "v7",
        content: {
          untrusted: true,
          source: "notes",
          content: { title: "Pool rebuild", text: NOTE },
        },
      },
    });
    src.down = true;
    const bad = await invoke(services, "knowledge_fetch", { source: "notes", itemId: "other" });
    expect(bad.kind === "ok" && bad.value).toMatchObject({ found: false, outcome: "failed" });
  });

  it("refuses as unsupported when no knowledge service is configured", async () => {
    const { services } = makeServices();
    const out = await invoke(services, "knowledge_search", { query: "pool" });
    expect(out.kind).toBe("refused");
  });
});

describe("the assist budget", () => {
  it("keeps every profile within 15 tools with the wiki and knowledge tools on", () => {
    const features = {
      hypervisor: { taskLog: true },
      wikis: { configured: true },
      knowledge: { configured: true },
    };
    for (const p of ASSIST_PROFILES) {
      const r = resolveProfileToolSet(operationRegistry, p, features);
      expect(r.all.length, p.id).toBeLessThanOrEqual(15);
      expect(
        r.all.map((o) => o.id),
        p.id,
      ).toContain("knowledge_fetch");
    }
  });
});

describe("chunks from the tool loop", () => {
  const phase = async (calls: { name: string; args: unknown }[]) => {
    const { services } = makeServices(service());
    const llm = createStubLlm({
      tools: (_r, step) =>
        step === 0
          ? {
              kind: "calls",
              calls: calls.map((c, i) => ({ id: `c${i}`, name: c.name, arguments: c.args })),
            }
          : { kind: "done" },
    });
    const events: ToolStepView[] = [];
    return runToolPhase({
      llm,
      operations: ["knowledge_search", "knowledge_fetch"].flatMap((id) => {
        const op = operationRegistry.get(id);
        return op ? [op] : [];
      }),
      services,
      actor: operator,
      surface: "ui",
      conversationId: "urn:c1",
      turnId: "urn:a1",
      question: "when is the pool rebuilt?",
      sourceTitles: [],
      deadline: new Date(NOW.getTime() + 60_000),
      clock,
      emit: (s) => events.push(s),
    });
  };

  it("a fetch makes a document chunk with the item's version and unwrapped text", async () => {
    const out = await phase([
      { name: "knowledge_fetch", args: { source: "notes", itemId: "pool-rebuild" } },
    ]);
    expect(out.chunks).toHaveLength(1);
    expect(out.chunks[0]).toMatchObject({
      source: "notes",
      itemId: "pool-rebuild",
      kind: "document",
      title: "Pool rebuild",
      ref: { version: "v7" },
    });
    expect(out.chunks[0]?.text).toBe(NOTE);
  });

  it("a search makes no chunk, and nor does a refused fetch", async () => {
    const out = await phase([
      { name: "knowledge_search", args: { query: "pool rebuild" } },
      { name: "knowledge_fetch", args: { source: "notes", itemId: "missing" } },
    ]);
    expect(out.chunks).toEqual([]);
    expect(out.steps.map((s) => s.state)).toEqual(["succeeded", "refused"]);
  });
});

describe("a first retrieval that misses, then a tool search that finds the note", () => {
  it("cites the fetched note as documented, not live", async () => {
    // The question shares no word with the note, so the first retrieval supplies nothing.
    const src = createStubSource({
      name: "notes",
      items: [{ id: "pool-rebuild", title: "Pool rebuild", content: NOTE, version: "v7" }],
    });
    const t = setupToolTurn({
      sources: [src],
      script: [
        callsOf({ name: "knowledge_search", arguments: { query: "media pool rebuild" } }),
        callsOf({
          name: "knowledge_fetch",
          arguments: { source: "notes", itemId: "pool-rebuild" },
        }),
      ],
      answer: (messages) => {
        const text = messages.map((m) => m.content).join("\n");
        const h = /\[(S\d+)\] kind=document source=notes/.exec(text)?.[1];
        return h ? [`The pool is rebuilt monthly [${h}].`] : ["NO_SUPPORTED_ANSWER"];
      },
      extraServices: {
        knowledge: createKnowledgeService({ sources: [src], deadlineMs: 200, clock }),
      },
    });
    const { events, claim } = await ask(t.h, "zzqq when does it happen");
    const sources = events.flatMap((e) => (e.type === "sources" ? [e.data] : []));
    expect(sources[0]?.searched).toEqual(["notes"]);
    expect(sources[0]).toBeDefined();
    const steps = events.flatMap((e) =>
      e.type === "tool" && e.data.state !== "running" ? [e.data] : [],
    );
    expect(steps.map((s) => s.operation)).toEqual(["knowledge_search", "knowledge_fetch"]);
    const sent = events.flatMap((e) => (e.type === "sentence" ? [e.data] : []));
    expect(sent[0]?.provenance).toBe("documented");
    expect(sent[0]?.citations[0]?.kind).toBe("document");
    // The first retrieval fetched nothing: the only fetch was the tool's.
    expect(src.calls.fetch).toBe(1);
    expect(claim.answer.id).toBeTruthy();
  });
});
