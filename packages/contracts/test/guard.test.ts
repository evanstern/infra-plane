import { describe, expect, it } from "vitest";
import {
  extCallOutcomeSchema,
  guardRequestSchema,
  guardVerdictSchema,
  MODEL_ROLES,
  worseDecision,
} from "../src/index.js";

describe("guard contract", () => {
  it("parses a request and a verdict", () => {
    const req = {
      stage: "tool_result",
      text: "demo text",
      origin: { kind: "tool", id: "ext.demo-web.search" },
      tool: "ext.demo-web.search",
    };
    expect(guardRequestSchema.parse(req)).toEqual(req);
    const v = {
      decision: "flag",
      reasons: [
        { code: "instruction-in-data", message: "The text tells the assistant what to do." },
      ],
      spans: [{ start: 0, end: 4 }],
      adapter: "heuristic",
      ms: 1,
    };
    expect(guardVerdictSchema.parse(v)).toEqual(v);
  });

  it("refuses an unknown stage or decision", () => {
    expect(
      guardRequestSchema.safeParse({ stage: "other", text: "", origin: { kind: "user" } }).success,
    ).toBe(false);
    expect(
      guardVerdictSchema.safeParse({
        decision: "allow",
        reasons: [],
        spans: [],
        adapter: "x",
        ms: 0,
      }).success,
    ).toBe(false);
  });

  it("ranks block over flag over pass", () => {
    expect(worseDecision("pass", "flag")).toBe("flag");
    expect(worseDecision("flag", "block")).toBe("block");
    expect(worseDecision("pass", "pass")).toBe("pass");
    expect(worseDecision("block", "pass")).toBe("block");
  });

  it("adds the guard role and carries a flag note on a relayed call", () => {
    expect(MODEL_ROLES).toContain("guard");
    const out = {
      ok: true,
      rendered: { kind: "text", text: "hi", truncated: false, notice: null, isError: false },
      guard: {
        decision: "flag",
        reasons: [{ code: "hidden-text", message: "Hidden characters." }],
      },
    };
    expect(extCallOutcomeSchema.parse(out)).toEqual(out);
  });
});
