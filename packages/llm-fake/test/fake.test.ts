import { describe, expect, it } from "vitest";
import { createFakeLlm } from "../src/index.js";

const req = (content: string, purpose: "answer" | "judge" = "answer") => ({
  purpose,
  messages: [{ role: "user" as const, content }],
  maxTokens: 10,
  deadline: new Date(Date.now() + 5000),
});

describe("llm-fake", () => {
  it("declares nativeCitations false by default", () => {
    expect(createFakeLlm().capabilities().nativeCitations).toBe(false);
  });
  it("picks scripted verdicts for the judge by prompt match", async () => {
    const llm = createFakeLlm({ judge: [{ match: "bad claim", deltas: ["unsupported"] }] });
    expect(await llm.complete(req("a bad claim", "judge"))).toBe("unsupported");
    expect(await llm.complete(req("other", "judge"))).toBe("supported");
    expect(llm.calls).toHaveLength(2);
  });
  it("fails with the scripted code", async () => {
    const llm = createFakeLlm({ answers: [{ match: "x", fail: "Invalid" }] });
    await expect(llm.complete(req("x"))).rejects.toMatchObject({ code: "Invalid" });
  });
  it("newest script wins", async () => {
    const llm = createFakeLlm();
    llm.script({ match: "q", deltas: ["a"] });
    llm.script({ match: "q", deltas: ["b"] });
    expect(await llm.complete(req("q"))).toBe("b");
  });
});

const toolReq = (rounds: never[] = []) => ({
  messages: [{ role: "user" as const, content: "is vm-example-01 running?" }],
  tools: [],
  rounds,
  maxTokens: 10,
  deadline: new Date(Date.now() + 5000),
});

describe("llm-fake tool calling", () => {
  it("is off by default and offers no completeWithTools", () => {
    const llm = createFakeLlm();
    expect(llm.capabilities().toolCalling).toBe(false);
    expect(llm.completeWithTools).toBeUndefined();
  });
  it("a script turns it on; batches come in order, then done", async () => {
    const llm = createFakeLlm({
      toolScript: [
        [{ name: "get_vm", arguments: { vmid: 100 } }],
        [{ name: "list_vms", arguments: {} }],
      ],
    });
    expect(llm.capabilities().toolCalling).toBe(true);
    const first = await llm.completeWithTools?.(toolReq());
    expect(first).toEqual({
      kind: "calls",
      calls: [{ id: "call-1-1", name: "get_vm", arguments: { vmid: 100 } }],
    });
    const second = await llm.completeWithTools?.(toolReq());
    expect(second).toMatchObject({ kind: "calls", calls: [{ name: "list_vms" }] });
    expect(await llm.completeWithTools?.(toolReq())).toEqual({ kind: "done" });
    expect(llm.toolRequests).toHaveLength(3);
  });
  it("an empty script answers done at once", async () => {
    const llm = createFakeLlm({ toolCalling: true, toolScript: [] });
    expect(await llm.completeWithTools?.(toolReq())).toEqual({ kind: "done" });
  });
  it("fails Unreachable past the deadline", async () => {
    const llm = createFakeLlm({ toolScript: [] });
    await expect(
      llm.completeWithTools?.({ ...toolReq(), deadline: new Date(Date.now() - 1) }),
    ).rejects.toMatchObject({ code: "Unreachable" });
  });
});
