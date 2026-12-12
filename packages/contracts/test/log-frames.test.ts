// Spec 051: the frames of the plan task-log stream and the workload log stream's closing frames.
import { describe, expect, it } from "vitest";
import {
  planLogEndFrameSchema,
  planLogLineFrameSchema,
  planLogTruncatedFrameSchema,
  workloadLogEndFrameSchema,
} from "../src/index.js";

describe("planLogLineFrameSchema", () => {
  it("accepts a line with and without a receive time", () => {
    expect(planLogLineFrameSchema.safeParse({ step: 0, n: 0, text: "starting..." }).success).toBe(
      true,
    );
    const timed = { step: 1, n: 4, text: "TASK OK", at: "2026-12-12T10:00:00.000Z" };
    expect(planLogLineFrameSchema.parse(timed)).toEqual(timed);
  });
  it("rejects a frame missing a field or with a wrong type", () => {
    for (const bad of [
      {},
      { step: 0, n: 0 },
      { step: "0", n: 0, text: "x" },
      { step: 0, n: 0, text: 5 },
      { step: -1, n: 0, text: "x" },
      { step: 0, n: 0, text: "x", at: 12 },
      null,
      "text",
    ]) {
      expect(planLogLineFrameSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
});

describe("planLogTruncatedFrameSchema", () => {
  it("accepts step and after", () => {
    expect(planLogTruncatedFrameSchema.parse({ step: 2, after: 3 })).toEqual({ step: 2, after: 3 });
  });
  it("rejects a missing or non-numeric after", () => {
    for (const bad of [{ step: 0 }, { step: 0, after: "3" }, { after: 1 }, [], 7]) {
      expect(planLogTruncatedFrameSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
});

describe("planLogEndFrameSchema", () => {
  it("accepts a final status with an outcome or null", () => {
    expect(planLogEndFrameSchema.parse({ status: "applied", outcome: "succeeded" })).toEqual({
      status: "applied",
      outcome: "succeeded",
    });
    expect(planLogEndFrameSchema.safeParse({ status: "rejected", outcome: null }).success).toBe(
      true,
    );
  });
  it("rejects an unknown status or outcome, and a missing outcome", () => {
    for (const bad of [
      { status: "exploded", outcome: null },
      { status: "applied", outcome: "great" },
      { status: "applied" },
      {},
    ]) {
      expect(planLogEndFrameSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
});

describe("workloadLogEndFrameSchema", () => {
  it("accepts the empty end frame and an error frame with a code", () => {
    expect(workloadLogEndFrameSchema.parse({})).toEqual({});
    expect(workloadLogEndFrameSchema.parse({ code: "runtime.unreachable" })).toEqual({
      code: "runtime.unreachable",
    });
  });
  it("rejects a non-object or a non-string code", () => {
    for (const bad of [null, "end", 3, { code: 5 }]) {
      expect(workloadLogEndFrameSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
});
