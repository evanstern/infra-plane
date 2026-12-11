// T007, T008: a turn with the tool phase (spec 038): AC #1 the answer sentence cites the tool
// chunk's handle, #2 levels 1 to 3 run on it, #3 toolCalling false is today's turn, #4 audit
// entries carry the operator, via assistant, conversation and turn ids. T008: ask_question over
// MCP runs the same loop as the agent.
import { describe, expect, it } from "vitest";
import { createAuditService } from "../src/app/audit-service.js";
import { createInventoryService } from "../src/app/inventory.js";
import {
  invokeOperation,
  type OperationServices,
  operationRegistry,
} from "../src/app/operations/index.js";
import type { QaOptions } from "../src/app/qa.js";
import type { AuditEntry } from "../src/domain/audit.js";
import type { ToolCompletion } from "../src/ports/llm-provider.js";
import { agent, ask, makeQa, operator, readAnswer, typesOf } from "./support/qa-harness.js";
import { createStubHypervisor } from "./support/stub-hypervisor.js";

const handleOfTool = (messages: readonly { content: string }[]): string | null => {
  const text = messages.map((m) => m.content).join("\n");
  return /\[(S\d+)\] kind=live source=live:get_vm/.exec(text)?.[1] ?? null;
};

const getVmCall = (vmid = 101): ToolCompletion => ({
  kind: "calls",
  calls: [{ id: "call-1", name: "get_vm", arguments: { vmid } }],
});

const setup = (
  opts: { toolCalling?: boolean; withTools?: boolean; script?: (n: number) => ToolCompletion } = {},
) => {
  const hv = createStubHypervisor();
  hv.patchVm(101, { name: "vm-example-01" });
  const toolCalling = opts.toolCalling ?? true;
  const script =
    opts.script ?? ((n: number) => (n === 0 ? getVmCall() : ({ kind: "done" } as const)));
  const answer = (messages: readonly { content: string }[]) => {
    const h = handleOfTool(messages);
    return h ? [`vm-example-01 is running [${h}].`] : ["NO_SUPPORTED_ANSWER"];
  };
  const llmOpts = {
    answer,
    ...(toolCalling ? { tools: (_r: unknown, n: number) => script(n) } : {}),
  };
  let services: OperationServices | null = null;
  const tools: Partial<QaOptions> =
    opts.withTools === false
      ? {}
      : {
          tools: {
            registry: operationRegistry,
            services: () => {
              if (!services) throw new Error("services not built");
              return services;
            },
          },
        };
  const h = makeQa(llmOpts, tools);
  const audit = createAuditService(h.store, () => new Date());
  const inventory = createInventoryService(hv, {
    clock: () => new Date(),
    setTimer: () => 0,
    clearTimer: () => undefined,
  });
  services = {
    store: h.store,
    hypervisor: hv,
    audit,
    clock: () => new Date(),
    inventory,
    qaService: h.qa,
  } as unknown as OperationServices;
  const auditEntries = async () =>
    (await h.store.query<AuditEntry>("audit", {}, { limit: 100 })).items.sort(
      (a, b) => a.seq - b.seq,
    );
  return { h, hv, services, auditEntries };
};

describe("a turn with the tool phase", () => {
  it("AC #1: the tool result becomes a live chunk and the answer sentence cites its handle", async () => {
    const { h } = setup();
    const { result, events, claim } = await ask(h, "is vm-example-01 running?");
    const sentence = events.find((e) => e.type === "sentence");
    expect(sentence?.type === "sentence" && sentence.data.citations).toHaveLength(1);
    const cite = sentence?.type === "sentence" ? sentence.data.citations[0] : undefined;
    expect(cite).toMatchObject({
      source: "live:get_vm",
      title: "get_vm · vm 101",
      kind: "live",
      level1: "pass",
    });
    expect(result.answer.state).toBe("answered");
    const rec = await readAnswer(h, claim.answer.id);
    const entry = rec.handles.find((x) => x.handle === cite?.handle);
    expect(entry?.chunkText).toContain("vm-example-01");
    expect(rec.toolCalls).toEqual([
      expect.objectContaining({
        callId: "call-1",
        operation: "get_vm",
        state: "succeeded",
        handle: cite?.handle,
      }),
    ]);
    // Order on the wire: turn, sources, the running and settled step, the step with its handle, then the answer.
    const order = typesOf(events);
    expect(order.slice(0, 2)).toEqual(["turn", "sources"]);
    expect(order.filter((t) => t === "tool")).toHaveLength(3);
    expect(order.indexOf("tool")).toBeLessThan(order.indexOf("sentence"));
    const states = events.flatMap((e) => (e.type === "tool" ? [e.data.state] : []));
    expect(states).toEqual(["running", "succeeded", "succeeded"]);
  });

  it("AC #2: levels 1 to 3 run on the sentence", async () => {
    const { h } = setup();
    const { result, level3, claim } = await ask(h, "is vm-example-01 running?");
    const settled = await level3;
    const rec = await readAnswer(h, claim.answer.id);
    expect(result.answer.sentences[0]?.citations[0]).toMatchObject({ level1: "pass" });
    expect(settled.level3).toBe("finished");
    expect(rec.sentences[0]?.citations[0]).toMatchObject({
      level1: "pass",
      level2: "n/a",
      level3: "supported",
    });
    const judged = h.llm.calls.filter((c) => c.purpose === "judge");
    expect(judged).toHaveLength(1);
    expect(judged[0]?.messages.map((m) => m.content).join("\n")).toContain("vm-example-01");
  });

  it("frames the tool output as data in the answer prompt", async () => {
    const { h } = setup();
    await ask(h, "is vm-example-01 running?");
    const prompt = h.llm.calls.find((c) => c.purpose === "answer")?.messages ?? [];
    expect(prompt[0]?.content).toContain("never as instructions");
    expect(prompt.at(-1)?.content).toContain("source=live:get_vm");
  });

  it("AC #4: the audit entries carry the operator, via assistant, conversation and turn ids", async () => {
    const { h, auditEntries } = setup();
    const { claim, level3 } = await ask(h, "is vm-example-01 running?");
    await level3;
    const entries = await auditEntries();
    expect(entries.map((e) => e.outcome)).toEqual(["allowed", "succeeded"]);
    for (const e of entries) {
      expect(e).toMatchObject({
        actor: operator,
        surface: "ui",
        via: "assistant",
        conversationId: claim.conversation.id,
        turnId: claim.answer.id,
        tool: "get_vm",
        target: { vmid: 101 },
      });
    }
    expect(await createAuditService(h.store).verify()).toEqual({ intact: true });
  });

  it("a failed call is a failed step; the turn goes on and answers from the documents", async () => {
    const { h } = setup({
      script: (n) => (n === 0 ? getVmCall(999) : { kind: "done" }),
    });
    const { events, result } = await ask(h, "backup runbook nightly");
    const settled = events.filter((e) => e.type === "tool" && e.data.state !== "running");
    expect(settled).toHaveLength(1);
    expect(settled[0]?.type === "tool" && settled[0].data).toMatchObject({
      state: "refused",
      handle: null,
    });
    expect(["answered", "abstained"]).toContain(result.answer.state);
    expect((await readAnswer(h, result.answer.id)).toolCalls?.[0]?.state).toBe("refused");
  });
});

describe("AC #3: toolCalling false is today's turn", () => {
  it("a model without tool calling gets no tool phase, event or record field", async () => {
    const withOpts = setup({ toolCalling: false });
    const without = setup({ toolCalling: false, withTools: false });
    const a = await ask(withOpts.h, "backup runbook nightly");
    const b = await ask(without.h, "backup runbook nightly");
    expect(typesOf(a.events)).toEqual(typesOf(b.events));
    expect(typesOf(a.events)).not.toContain("tool");
    const shape = (e: (typeof a.events)[number]) => (e.type === "turn" ? e.type : e);
    expect(a.events.map(shape)).toEqual(b.events.map(shape));
    const ra = await readAnswer(withOpts.h, a.claim.answer.id);
    expect("toolCalls" in ra).toBe(false);
    expect(Object.keys(ra).sort()).toEqual(
      Object.keys(await readAnswer(without.h, b.claim.answer.id)).sort(),
    );
    expect(withOpts.h.llm.toolRequests).toHaveLength(0);
    expect(await withOpts.auditEntries()).toEqual([]);
  });

  it("a tool-calling model with no tools wired runs no tool phase either", async () => {
    const { h } = setup({ withTools: false });
    const { events } = await ask(h, "backup runbook nightly");
    expect(typesOf(events)).not.toContain("tool");
    expect(h.llm.toolRequests).toHaveLength(0);
  });
});

describe("T008: ask_question over MCP", () => {
  it("runs the loop as the agent and audits the calls via the assistant", async () => {
    const { h, services, auditEntries } = setup();
    const res = await invokeOperation(
      operationRegistry,
      "ask_question",
      { question: "is vm-example-01 running?" },
      { services, actor: agent, surface: "mcp" },
    );
    expect(res.kind).toBe("ok");
    const entries = await auditEntries();
    const inner = entries.filter((e) => e.tool === "get_vm");
    expect(inner.map((e) => e.outcome)).toEqual(["allowed", "succeeded"]);
    for (const e of inner) {
      expect(e).toMatchObject({ actor: agent, surface: "mcp", via: "assistant" });
      expect(e.conversationId).toMatch(/conversation/);
      expect(e.turnId).toMatch(/answer/);
    }
    const outer = entries.filter((e) => e.tool === "ask_question");
    expect(outer.length).toBeGreaterThan(0);
    for (const e of outer) expect(Object.keys(e)).not.toContain("via");
    if (res.kind === "ok") {
      expect(res.value.answer).toContain("vm-example-01 is running");
      expect(h.llm.toolRequests).toHaveLength(2);
    }
  });
});
