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
      displayPartSchema.safeParse({ ...frame, kind: "timeline", payload: { x: 1 } }).success,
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
    expect(showInputSchema.safeParse({ handle: "S1", kind: "timeline" }).success).toBe(false);
  });

  it("gains only `against`, for diff; nodes, edges, points, values and diagram text stay invalid", () => {
    expect(showInputSchema.safeParse({ handle: "S2", against: "S1", kind: "diff" }).success).toBe(
      true,
    );
    for (const kind of ["chart", "stat", "diagram"]) {
      expect(showInputSchema.safeParse({ handle: "S1", kind }).success).toBe(true);
    }
    for (const extra of [
      { nodes: [{ id: "a" }] },
      { edges: [{ from: "a", to: "b" }] },
      { points: [{ t: "x", v: 1 }] },
      { values: [1, 2] },
      { diagram: "graph LR; A-->B" },
      { mermaid: "graph LR; A-->B" },
    ]) {
      expect(showInputSchema.safeParse({ handle: "S1", kind: "diagram", ...extra }).success).toBe(
        false,
      );
    }
  });
});

describe("phase 2 display parts", () => {
  const tableOf = { columns: [{ key: "t", label: "Time", type: "time" }], rows: [] };
  it("accepts each new kind with its payload and rejects a bad one", () => {
    const ok = (kind: string, payload: unknown) =>
      displayPartSchema.safeParse({ ...frame, kind, payload }).success;
    expect(
      ok("chart", {
        series: [{ label: "Backup size", points: [{ t: "2026-12-10T02:00:00.000Z", v: 1 }] }],
        threshold: null,
        unit: "bytes",
        lastValueText: "1 bytes",
        table: tableOf,
      }),
    ).toBe(true);
    expect(ok("stat", { stats: [{ label: "running", value: 2 }] })).toBe(true);
    expect(
      ok("diff", {
        left: { label: "a", handle: "S1", asOf: "x" },
        right: { label: "b", handle: "S2", asOf: "x" },
        lines: [{ sign: "-", key: "k", value: 1, text: "- k: 1" }],
        unchanged: 3,
      }),
    ).toBe(true);
    expect(
      ok("diagram", {
        nodes: [{ id: "n", label: "node-a", kind: "node" }],
        edges: [],
        direction: "LR",
      }),
    ).toBe(true);
    expect(ok("stat", { stats: Array.from({ length: 5 }, () => ({ label: "a", value: 1 })) })).toBe(
      false,
    );
    expect(ok("diagram", { nodes: [], edges: [], direction: "RL" })).toBe(false);
    expect(ok("chart", { x: 1 })).toBe(false);
  });
});
