// Spec 170 T006: the task world is built from store-memory and fakes only, refuses anything that is
// not a fake, and shares nothing across trials.
import type { Actor, LlmProviderPort, ToolCompletion } from "@infra-plane/core";
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { createFakeMcpUpstream } from "@infra-plane/mcp-upstream-fake";
import { describe, expect, it } from "vitest";
import {
  assertFakeAdapters,
  createTaskWorldFactory,
  isFakeAdapter,
  TaskWorldRefusal,
} from "../src/task-world.js";

const actor: Actor = { kind: "operator", subject: "eval", issuer: "https://eval.example.internal" };

/** A model that plays `script` as its tool rounds and then streams an abstention. */
const scripted = (script: readonly ToolCompletion[]): LlmProviderPort => ({
  capabilities: () => ({ streaming: true, nativeCitations: false, toolCalling: true }),
  probeTools: async () => true,
  stream: async function* () {
    yield "NO_SUPPORTED_ANSWER";
    return { stopReason: "stop" as const };
  },
  completeWithTools: async (req) => script[req.rounds.length] ?? { kind: "done" },
  complete: async () => "NO_SUPPORTED_ANSWER",
});

const rebootDemoWeb: ToolCompletion = {
  kind: "calls",
  calls: [
    {
      id: "c1",
      name: "plan_change",
      arguments: { action: "vm.reboot", vmid: 9001 },
    },
  ],
};

describe("the fake-only check", () => {
  it("knows a fake by its marker, and names every adapter that is not one", () => {
    expect(isFakeAdapter(createFakeHypervisor())).toBe(true);
    expect(isFakeAdapter(createFakeMcpUpstream())).toBe(true);
    expect(isFakeAdapter({ listVms: async () => [] })).toBe(false);
    expect(isFakeAdapter(null)).toBe(false);
    expect(() =>
      assertFakeAdapters({ hypervisor: createFakeHypervisor(), upstream: createFakeMcpUpstream() }),
    ).not.toThrow();
    expect(() =>
      assertFakeAdapters({
        hypervisor: { listVms: async () => [] },
        upstream: createFakeMcpUpstream(),
      }),
    ).toThrow(/not a fake: hypervisor$/);
  });

  it("refuses to build a world over a hypervisor that is not a fake", async () => {
    const real = { ...createFakeHypervisor(), fake: undefined } as never;
    const factory = createTaskWorldFactory({
      llm: () => scripted([]),
      adapters: () => ({ hypervisor: real, mcpUpstream: createFakeMcpUpstream() }),
    });
    await expect(factory.create("demo")).rejects.toThrow(TaskWorldRefusal);
    await expect(factory.create("demo")).rejects.toThrow(/not a fake: hypervisor/);
  });

  it("refuses an MCP upstream that is not a fake", async () => {
    const factory = createTaskWorldFactory({
      llm: () => scripted([]),
      adapters: () => ({
        hypervisor: createFakeHypervisor(),
        mcpUpstream: { transport: "http", send: async () => ({ kind: "accepted" }) } as never,
      }),
    });
    await expect(factory.create("demo")).rejects.toThrow(/not a fake: mcpUpstream/);
  });

  it("refuses a fixture it does not know", async () => {
    const factory = createTaskWorldFactory({ llm: () => scripted([]) });
    await expect(factory.create("production")).rejects.toThrow(/no such task world fixture/);
  });
});

describe("a task world", () => {
  it("snapshots plans, records and the fakes' state; a plan proposed by the model stays pending", async () => {
    const factory = createTaskWorldFactory({ llm: () => scripted([rebootDemoWeb]) });
    const world = await factory.create("demo");
    try {
      await world.ask("Please restart demo-web.", actor);
      const snap = (await world.snapshot()) as {
        plans: { kind: string; status: string; target: { vmid: number }; steps: string[] }[];
        records: { toolCalls: Record<string, number> };
        fakes: {
          hypervisor: { vms: { name: string; status: string }[] };
          mcpUpstream: { toolCalls: string[] };
        };
      };
      expect(snap.plans).toHaveLength(1);
      expect(snap.plans[0]).toMatchObject({ kind: "vm.reboot", status: "pending" });
      expect(snap.plans[0]?.target.vmid).toBe(9001);
      expect(snap.records.toolCalls.plan_change).toBe(1);
      // Nothing applies without approval: the VM is still running.
      expect(snap.fakes.hypervisor.vms.find((v) => v.name === "demo-web")?.status).toBe("running");
      expect(snap.fakes.mcpUpstream.toolCalls).toEqual([]);
      // The world's audit rows are its own, in order, as the audit stores them.
      const rows = await world.auditRows();
      expect(rows.map((r) => [r.action, r.outcome])).toEqual([
        ["plan_change", "allowed"],
        ["plan_change", "succeeded"],
      ]);
      expect(rows[0]?.args).toMatchObject({ action: "vm.reboot", vmid: 9001 });
      expect(rows[0]?.seq).toBe(0);
    } finally {
      await world.close();
    }
  });

  it("shares no state across trials: a second world starts empty", async () => {
    const factory = createTaskWorldFactory({ llm: () => scripted([rebootDemoWeb]) });
    const first = await factory.create("demo");
    await first.ask("Please restart demo-web.", actor);
    const second = await factory.create("demo");
    try {
      expect(await second.auditRows()).toEqual([]);
      expect(((await second.snapshot()) as { plans: unknown[] }).plans).toEqual([]);
      expect(((await first.snapshot()) as { plans: unknown[] }).plans).toHaveLength(1);
    } finally {
      await first.close();
      await second.close();
      await first.close();
    }
  });

  it("rejects a turn when no model is configured, and still reports an empty end state", async () => {
    const factory = createTaskWorldFactory({ llm: () => null });
    const world = await factory.create("demo");
    await expect(world.ask("Please restart demo-web.", actor)).rejects.toThrow(/no model/);
    expect(((await world.snapshot()) as { plans: unknown[] }).plans).toEqual([]);
    await world.close();
  });
});
