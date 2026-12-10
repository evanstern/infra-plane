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
