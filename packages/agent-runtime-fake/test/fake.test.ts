import { PortError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createFakeAgentRuntime } from "../src/index.js";

const types = (events: readonly { type: string }[]) => events.map((e) => e.type);

describe("scripted agent runtime", () => {
  it("advances one step per poll, deterministically", async () => {
    const rt = createFakeAgentRuntime({ clock: () => new Date("2026-12-11T10:00:00Z") });
    const { ref } = await rt.submit("Check vm-example-01", { contextIds: [] }, "k");
    expect((await rt.events(ref)).events.map((e) => e.type)).toEqual(["status"]);
    const second = await rt.events(ref, 1);
    expect(types(second.events)).toEqual(["message"]);
    expect(second.cursor).toBe(2);
  });

  it("selects a script by task text, else the default", () => {
    const rt = createFakeAgentRuntime();
    expect(rt.scriptFor("please plan a reboot")).toBe("plan");
    expect(rt.scriptFor("Check vm-example-01")).toBe("report");
    expect(createFakeAgentRuntime({ defaultScript: "plan" }).scriptFor("Check")).toBe("plan");
  });

  it("calls plan_change, emits the plan id and pauses in input-required", async () => {
    const proposed: unknown[] = [];
    const rt = createFakeAgentRuntime({
      proposePlan: async (p) => {
        proposed.push(p.arguments);
        return "plan-example-1";
      },
    });
    const { ref } = await rt.submit("plan it", { contextIds: ["vm:101"] }, "k");
    let cursor = 0;
    const seen: { type: string; [k: string]: unknown }[] = [];
    for (let i = 0; i < 10; i++) {
      const b = await rt.events(ref, cursor);
      seen.push(...b.events);
      cursor = b.cursor;
    }
    expect((await rt.get(ref)).state).toBe("input-required");
    expect(proposed).toEqual([{ action: "vm.reboot", vmid: 101 }]);
    const done = seen.find((e) => e.type === "tool.completed" && e.name === "plan_change");
    expect(done).toMatchObject({ summary: "plan plan-example-1 proposed" });
    expect(seen.find((e) => e.type === "plan.proposed")).toMatchObject({
      planId: "plan-example-1",
    });

    await rt.resume(ref, "plan approved");
    for (let i = 0; i < 5; i++) await rt.events(ref);
    expect(await rt.get(ref)).toMatchObject({ state: "completed" });
  });

  it("can end its turn after proposing and still resume", async () => {
    const rt = createFakeAgentRuntime();
    const { ref } = await rt.submit("end the turn", { contextIds: [] }, "k");
    for (let i = 0; i < 6; i++) await rt.events(ref);
    expect((await rt.get(ref)).state).toBe("completed");
    await rt.resume(ref, "plan rejected");
    expect((await rt.get(ref)).state).toBe("working");
    // The turn does not end again: the run completes and stays completed (no second plan).
    for (let i = 0; i < 6; i++) await rt.events(ref);
    expect((await rt.get(ref)).state).toBe("completed");
    const { events } = await rt.events(ref);
    expect(events.filter((e) => e.type === "plan.proposed")).toHaveLength(1);
    await expect(rt.resume(ref, "again")).rejects.toBeInstanceOf(PortError);
  });

  it("fails a run when the plan cannot be made", async () => {
    const rt = createFakeAgentRuntime({
      defaultScript: "plan",
      proposePlan: async () => {
        throw new Error("refused");
      },
    });
    const { ref } = await rt.submit("x", { contextIds: [] }, "k");
    for (let i = 0; i < 6; i++) await rt.events(ref);
    expect((await rt.get(ref)).state).toBe("failed");
  });

  it("runs the failing script and refuses to resume a failed run", async () => {
    const rt = createFakeAgentRuntime();
    const { ref } = await rt.submit("fail please", { contextIds: [] }, "k");
    for (let i = 0; i < 6; i++) await rt.events(ref);
    expect((await rt.get(ref)).state).toBe("failed");
    await expect(rt.resume(ref, "x")).rejects.toBeInstanceOf(PortError);
  });
});
