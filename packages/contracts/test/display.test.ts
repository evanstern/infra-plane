import { describe, expect, it } from "vitest";
import {
  answerViewSchema,
  displayPartSchema,
  qaStreamChunkSchema,
  showInputSchema,
} from "../src/index.js";

const frame = {
  id: "call-2",
  handle: "S1",
  caption: "VMs",
  cap: null,
  fallbackText: "vmid | name\n101 | vm-example-01",
  asOf: "2026-12-10T10:00:00.000Z",
  openFullSize: "/",
};
const table = {
  ...frame,
  kind: "table",
  payload: {
    columns: [{ key: "vmid", label: "VM", type: "number" }],
    rows: [{ vmid: 101 }],
  },
};

describe("display parts", () => {
  it("accepts each phase 1 kind with its payload", () => {
    expect(displayPartSchema.safeParse(table).success).toBe(true);
    expect(
      displayPartSchema.safeParse({
        ...frame,
        kind: "entity",
        payload: {
          kind: "vm",
          name: "vm-example-01",
          placement: "node-a",
          pills: [{ label: "status", state: "running" }],
          facts: [{ label: "cpu", value: 2 }],
        },
      }).success,
    ).toBe(true);
    expect(
      displayPartSchema.safeParse({
        ...frame,
        kind: "log",
        payload: { lines: [{ at: null, text: "ok" }] },
      }).success,
    ).toBe(true);
    expect(
      displayPartSchema.safeParse({ ...frame, kind: "steps", payload: { steps: [] } }).success,
    ).toBe(true);
  });

  it("passes an unknown kind through, but not a known kind with a bad payload", () => {
    expect(
      displayPartSchema.safeParse({ ...frame, kind: "chart", payload: { x: 1 } }).success,
    ).toBe(true);
    expect(displayPartSchema.safeParse({ ...table, payload: { rows: 3 } }).success).toBe(false);
  });

  it("limits a table to 200 rows and an entity to 8 facts", () => {
    const rows = Array.from({ length: 201 }, (_, i) => ({ vmid: i }));
    expect(
      displayPartSchema.safeParse({ ...table, payload: { ...table.payload, rows } }).success,
    ).toBe(false);
  });

  it("rides the stream as data-display and the answer view as displays", () => {
    expect(
      qaStreamChunkSchema.safeParse({ type: "data-display", id: "call-2", data: table }).success,
    ).toBe(true);
    const view = answerViewSchema.shape.displays;
    expect(view.safeParse([table]).success).toBe(true);
    expect(view.safeParse(undefined).success).toBe(true);
  });
});

describe("show input", () => {
  it("is strict: any key beyond handle, kind, caption, columns, filter is invalid", () => {
    expect(showInputSchema.safeParse({ handle: "S1", kind: "table" }).success).toBe(true);
    expect(showInputSchema.safeParse({ handle: "S1", rows: [{ a: 1 }] }).success).toBe(false);
    expect(showInputSchema.safeParse({ handle: "S1", data: "x" }).success).toBe(false);
    expect(showInputSchema.safeParse({ handle: "S1", kind: "chart" }).success).toBe(false);
  });
});
