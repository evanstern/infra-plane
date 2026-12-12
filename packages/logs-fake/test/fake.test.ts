import { describe, expect, it } from "vitest";
import { createFakeLogStore } from "../src/index.js";

const T = new Date("2026-12-12T12:00:00.000Z");
const D = new Date(T.getTime() + 5000);
const W = { from: new Date(T.getTime() - 86_400_000), to: T };

const make = () =>
  createFakeLogStore({
    name: "logs-example",
    clock: () => T,
    retentionDays: 7,
    lines: [
      { ageSec: 60, labels: { host: "a" }, level: "error", text: "Boom happened" },
      { ageSec: 120, labels: { host: "a", container_name: "c" }, level: "info", text: "fine" },
    ],
  });

const q = (over = {}) => ({
  selectors: [],
  terms: [],
  excludeTerms: [],
  level: null,
  limit: 100,
  ...W,
  ...over,
});

describe("fake log store", () => {
  it("resolves seeded ages against the clock and matches terms case-insensitively", async () => {
    const r = await make().query(q({ terms: ["boom"] }), D);
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0]?.at.getTime()).toBe(T.getTime() - 60_000);
  });

  it("an empty selector list matches every stream", async () => {
    expect((await make().query(q(), D)).lines).toHaveLength(2);
  });

  it("compiles and parses its own native text", async () => {
    const s = make();
    const text = s.compile(
      q({
        selectors: [[{ label: "host", value: "a" }]],
        terms: ['say "hi"'],
        excludeTerms: ["x"],
        level: "error",
      }),
    );
    expect(text).toBe('{host="a"} "say \\"hi\\"" -"x" level:error');
    const r = await s.queryNative('{host="a"} level:error', W.from, W.to, 10, D);
    expect(r.lines.map((l) => l.text)).toEqual(["Boom happened"]);
  });

  it("compiles grouped selectors: AND inside a group, OR between groups", async () => {
    const s = make();
    const text = s.compile(
      q({
        selectors: [
          [
            { label: "host", value: "a" },
            { label: "container_name", value: "b" },
          ],
          [{ label: "host", value: "c" }],
        ],
      }),
    );
    expect(text).toBe('{host="a", container_name="b" or host="c"}');
    // The native text parses back to the same groups: the first group matches no seeded line.
    const r = await s.queryNative('{host="a", container_name="zzz"}', W.from, W.to, 10, D);
    expect(r.lines).toEqual([]);
  });

  it("drops empty groups and treats only-empty groups as no filter", () => {
    const s = make();
    expect(s.compile(q({ selectors: [[], []] }))).toBe("*");
    expect(s.compile(q({ selectors: [[], [{ label: "host", value: "a" }]] }))).toBe('{host="a"}');
  });

  it("rejects a native query it cannot parse as Invalid", async () => {
    await expect(make().queryNative("{host=a}", W.from, W.to, 10, D)).rejects.toMatchObject({
      code: "Invalid",
    });
  });

  it("adds lines out of band and states its retention", async () => {
    const s = make();
    s.add({ labels: { host: "z" }, level: null, text: "late line" });
    expect((await s.query(q({ terms: ["late"] }), D)).lines).toHaveLength(1);
    expect(s.capabilities().retentionDays).toBe(7);
  });
});
