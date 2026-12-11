// Spec 042 T001: profile ids, strict contexts, intent inputs and the ui-intent part.
import { describe, expect, it } from "vitest";
import {
  ASSIST_PROFILE_IDS,
  assistContextSchemas,
  qaStreamChunkSchema,
  turnRequestSchema,
  uiIntentInputSchemas,
} from "../src/index.js";

describe("assist contexts", () => {
  it("has a strict schema for every profile id", () => {
    expect(Object.keys(assistContextSchemas).sort()).toEqual([...ASSIST_PROFILE_IDS].sort());
  });

  it("accepts ids and rejects unknown keys and wrong types", () => {
    expect(
      assistContextSchemas["inbox.item"].safeParse({ itemId: "plan.pending:p1" }).success,
    ).toBe(true);
    expect(assistContextSchemas["inbox.item"].safeParse({}).success).toBe(false);
    expect(
      assistContextSchemas["inbox.item"].safeParse({ itemId: "x", title: "a fact" }).success,
    ).toBe(false);
    expect(assistContextSchemas["estate.vm"].safeParse({ vmid: 101 }).success).toBe(true);
    expect(assistContextSchemas["estate.vm"].safeParse({ vmid: "101" }).success).toBe(false);
    expect(assistContextSchemas.base.safeParse({ vmid: 1 }).success).toBe(false);
    expect(assistContextSchemas.timeline.safeParse({}).success).toBe(true);
  });
});

describe("ui intent inputs", () => {
  it("are strict", () => {
    expect(
      uiIntentInputSchemas.filter.safeParse({ field: "entity", value: "vm:101" }).success,
    ).toBe(true);
    expect(
      uiIntentInputSchemas.filter.safeParse({ field: "entity", value: "x", extra: 1 }).success,
    ).toBe(false);
    expect(uiIntentInputSchemas.navigate.safeParse({ to: "/estate" }).success).toBe(true);
    expect(uiIntentInputSchemas.navigate.safeParse({ to: "//evil.example" }).success).toBe(false);
    expect(uiIntentInputSchemas.navigate.safeParse({ to: "https://evil.example" }).success).toBe(
      false,
    );
  });
});

describe("turn request and stream part", () => {
  it("accepts a profile, context and leftOut", () => {
    const r = turnRequestSchema.safeParse({
      question: "q",
      profileId: "estate.vm",
      context: { vmid: 1 },
      leftOut: true,
    });
    expect(r.success).toBe(true);
    expect(turnRequestSchema.safeParse({ question: "q", profileId: "nope" }).success).toBe(false);
  });

  it("accepts a data-ui-intent chunk", () => {
    const chunk = {
      type: "data-ui-intent",
      id: "c1",
      data: { callId: "c1", intent: "filter", input: { field: "entity", value: "vm:101" } },
    };
    expect(qaStreamChunkSchema.safeParse(chunk).success).toBe(true);
    expect(
      qaStreamChunkSchema.safeParse({ ...chunk, data: { ...chunk.data, intent: "dance" } }).success,
    ).toBe(false);
  });
});
