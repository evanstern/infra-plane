import { describe, expect, it } from "vitest";
import { newId, TASK_LOG_MAX_LINES, taskLogId } from "../src/index.js";

describe("taskLogId", () => {
  it("derives from the plan uuid and the step index", () => {
    const planId = newId("plan");
    const uuid = planId.slice("urn:infra-plane:plan:".length);
    expect(taskLogId(planId, 0)).toBe(`urn:infra-plane:task-log:${uuid}:0`);
    expect(taskLogId(planId, 3)).toBe(`urn:infra-plane:task-log:${uuid}:3`);
  });

  it("is stable for one plan and step, distinct across steps", () => {
    const planId = newId("plan");
    expect(taskLogId(planId, 1)).toBe(taskLogId(planId, 1));
    expect(taskLogId(planId, 1)).not.toBe(taskLogId(planId, 2));
  });

  it("throws on a non-plan or malformed id", () => {
    expect(() => taskLogId(newId("approval"), 0)).toThrow();
    expect(() => taskLogId("not-a-urn", 0)).toThrow();
  });

  it("caps at 5000 lines", () => {
    expect(TASK_LOG_MAX_LINES).toBe(5000);
  });
});
