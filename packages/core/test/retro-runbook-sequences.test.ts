// Spec 183 T002: sessions and the repeated-sequence detector (pure). Synthetic data only.
import { describe, expect, it } from "vitest";
import {
  buildSessions,
  coveredBy,
  findRepeatedSequences,
  type SeqOp,
  type SessionRow,
} from "../src/app/retrospective/miners/runbook-sequences.js";

const op = (id: string, change = true, shape = "vmid"): SeqOp => ({ op: id, shape, change });
const A = op("vm_snapshot");
const B = op("vm_restart");
const C = op("vm_resize");
const R = op("get_vm", false);
const OPTS = { minLen: 3, minCount: 3 };

describe("findRepeatedSequences", () => {
  it("finds a 3-step sequence repeated in 3 sessions", () => {
    const s = [
      [A, B, C],
      [A, B, C],
      [A, B, C],
    ];
    const out = findRepeatedSequences(s, OPTS);
    expect(out).toHaveLength(1);
    expect(out[0]?.ops).toEqual(["vm_snapshot", "vm_restart", "vm_resize"]);
    expect(out[0]?.count).toBe(3);
  });

  it("ignores it at 2 sessions and honours the configured count", () => {
    const s = [
      [A, B, C],
      [A, B, C],
    ];
    expect(findRepeatedSequences(s, OPTS)).toEqual([]);
    expect(findRepeatedSequences(s, { minLen: 3, minCount: 2 })).toHaveLength(1);
  });

  it("honours the configured length", () => {
    const s = [
      [A, B],
      [A, B],
      [A, B],
    ];
    expect(findRepeatedSequences(s, OPTS)).toEqual([]);
    expect(findRepeatedSequences(s, { minLen: 2, minCount: 3 })).toHaveLength(1);
  });

  it("keeps the longest and does not also propose the part inside it", () => {
    const s = [
      [A, B, C, R, A],
      [A, B, C, R, B],
      [A, B, C, R, C],
    ];
    const out = findRepeatedSequences(s, OPTS);
    expect(out).toHaveLength(1);
    expect(out[0]?.ops).toHaveLength(4);
  });

  it("treats a different argument shape as a different step", () => {
    const s = [
      [A, B, C],
      [A, B, C],
      [A, B, op("vm_resize", true, "vmid,cores")],
    ];
    expect(findRepeatedSequences(s, OPTS)).toEqual([]);
  });

  it("needs a change in the sequence and caps length at 8", () => {
    const reads = [R, op("list_vms", false), op("get_node", false)];
    expect(findRepeatedSequences([reads, reads, reads], OPTS)).toEqual([]);
    const long = Array.from({ length: 10 }, (_, i) => op(`op_${i}`));
    const out = findRepeatedSequences([long, long, long], OPTS);
    expect(out.every((x) => x.ops.length <= 8)).toBe(true);
  });

  it("has a key that does not depend on where it was found", () => {
    const a = findRepeatedSequences(
      [
        [A, B, C],
        [A, B, C],
        [A, B, C],
      ],
      OPTS,
    );
    const b = findRepeatedSequences(
      [
        [R, A, B, C, R],
        [A, B, C],
        [A, B, C],
        [A, B, C],
      ],
      OPTS,
    );
    expect(a[0]?.key).toBe(b[0]?.key);
  });
});

describe("buildSessions", () => {
  const MIN = 60_000;
  const row = (seq: number, min: number, o: SeqOp, actor = "operator:a|1"): SessionRow => ({
    ...o,
    seq,
    atMs: min * MIN,
    actor,
  });
  it("splits on a gap, per operator, and trims reads off the edges", () => {
    const rows = [
      row(1, 0, R),
      row(2, 1, A),
      row(3, 2, R),
      row(4, 3, B),
      row(5, 4, R),
      row(6, 60, A), // new session
      row(7, 61, C),
      row(8, 2, A, "operator:b|2"),
    ];
    const s = buildSessions(rows, 30);
    expect(s.map((x) => x.map((r) => r.seq))).toEqual([[2, 3, 4], [6, 7], [8]]);
  });

  it("drops a session with no change", () => {
    expect(buildSessions([row(1, 0, R), row(2, 1, R)], 30)).toEqual([]);
  });
});

describe("coveredBy", () => {
  it("is true when an existing runbook has every op as a cell in order", () => {
    expect(coveredBy(["a", "b", "c"], [["x", "a", "y", "b", "c"]])).toBe(true);
    expect(coveredBy(["a", "b", "c"], [["a", "c", "b"]])).toBe(false);
    expect(coveredBy(["a", "b"], [])).toBe(false);
  });
});
