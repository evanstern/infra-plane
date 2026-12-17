// Spec 171 T011 (D8, SC4): with the tool gateway unreachable, a chat turn still answers from its
// knowledge sources and says the MCP tools are unavailable; an `ext.call` apply fails with
// `gateway.unavailable` and is not retried as a write.
import type { ExtCallOutcome, ExtCatalog } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  buildExtOperations,
  type OperationServices,
  ToolGatewayError,
  type ToolGatewayPort,
} from "../src/index.js";
import { makeHarness, opCaller, operator } from "./support/harness.js";
import { ask, readAnswer, typesOf } from "./support/qa-harness.js";
import { callsOf, setupToolTurn } from "./support/tool-turn.js";

const NOTICE = "Tools from MCP servers are unavailable right now.";

const down: ToolGatewayPort = {
  extCatalog: async () => {
    throw new ToolGatewayError();
  },
  callExt: async () => ({ ok: false, code: "gateway.unavailable", message: "down" }),
};

describe("a chat turn with the gateway unavailable", () => {
  it("answers from the knowledge source, runs its core tools, and carries the notice", async () => {
    const { h } = setupToolTurn({
      script: [callsOf({ name: "get_vm", arguments: { vmid: 101 } })],
      answer: () => ["Backups run nightly [S1]."],
      extraServices: { gateway: down },
    });
    const { events, claim } = await ask(h, "when do backups run nightly");
    const types = typesOf(events);
    expect(types).toContain("sentence");
    expect(types).not.toContain("error");
    const steps = events.flatMap((e) => (e.type === "tool" ? [e.data] : []));
    const notice = steps.find((s) => s.operation === "ext.unavailable");
    expect(notice).toMatchObject({ state: "failed", summary: NOTICE });
    // The core tool still ran.
    expect(steps.some((s) => s.operation === "get_vm" && s.state === "succeeded")).toBe(true);
    const rec = await readAnswer(h, claim.answer.id);
    expect(rec.state).toBe("answered");
    expect(rec.toolCalls?.some((t) => t.summary === NOTICE)).toBe(true);
    expect(rec.sentences.length).toBeGreaterThan(0);
  });

  it("has no notice when the gateway answers", async () => {
    const reachable: ToolGatewayPort = {
      extCatalog: async () => ({ entries: [] }),
      callExt: down.callExt,
    };
    const { h } = setupToolTurn({
      script: [],
      answer: () => ["Backups run nightly [S1]."],
      extraServices: { gateway: reachable },
    });
    const { events } = await ask(h, "when do backups run nightly");
    const steps = events.flatMap((e) => (e.type === "tool" ? [e.data] : []));
    expect(steps.some((s) => s.operation === "ext.unavailable")).toBe(false);
  });
});

describe("the ext operations with the gateway unavailable", () => {
  it("are empty, and nothing throws", async () => {
    const services = { gateway: down } as unknown as OperationServices;
    expect(await buildExtOperations(services, { servers: "*" })).toEqual([]);
  });
});

describe("an ext.call apply with the gateway unavailable", () => {
  const catalog: ExtCatalog = {
    entries: [
      {
        server: "demo",
        tool: "restart_thing",
        effect: "change",
        state: "offered",
        detail: null,
        description: "Restarts a thing",
        inputSchema: { type: "object" },
      },
    ],
  };

  const run = async (callExt: () => Promise<ExtCallOutcome>) => {
    let calls = 0;
    const port: ToolGatewayPort = {
      extCatalog: async () => catalog,
      callExt: async () => {
        calls++;
        return callExt();
      },
    };
    const h = makeHarness({ ext: { gateway: () => port } });
    const plan = await h.gate.planChange(opCaller, {
      action: "ext.call",
      params: { server: "demo", tool: "restart_thing", arguments: {}, surface: "assistant" },
    });
    const approved = await h.gate.approve(operator, "Op", plan.id, plan.version);
    const done = await h.gate.applyChange(opCaller, approved.id);
    return { h, done, plan, calls: () => calls };
  };

  it("fails the run with the code when the outcome says unavailable, and does not retry", async () => {
    const r = await run(async () => ({
      ok: false,
      code: "gateway.unavailable",
      message: "The tool gateway can't be reached right now.",
    }));
    expect(r.done.outcome).toBe("failed");
    expect(r.done.steps[0]?.status).toBe("failed");
    expect(r.done.steps[0]?.message).toContain("gateway.unavailable");
    expect(r.calls()).toBe(1);
    await expect(r.h.gate.applyChange(opCaller, r.plan.id)).rejects.toBeDefined();
    expect(r.calls()).toBe(1);
  });

  it("fails the run with the code when the port throws unavailable", async () => {
    const r = await run(async () => {
      throw new ToolGatewayError();
    });
    expect(r.done.outcome).toBe("failed");
    expect(r.done.steps[0]?.message).toContain("gateway.unavailable");
    expect(r.calls()).toBe(1);
  });
});
