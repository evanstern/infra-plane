// Spec 069 T003: deriveProvenance, one table row per rule of D2 and D4.
import { describe, expect, it } from "vitest";
import { deriveProvenance, liveSideOf } from "../src/domain/provenance.js";

const handles = [
  { handle: "S1", kind: "document" as const },
  { handle: "S2", kind: "document" as const },
  { handle: "S3", kind: "live" as const },
  { handle: "S4", kind: "live" as const },
];
type V = "checking" | "supported" | "unsupported" | "not-verified";
const cite = (handle: string, level3: V = "checking") => ({ handle, level3 });
const base = { heading: false, inferred: false, citations: [] as ReturnType<typeof cite>[] };

describe("deriveProvenance", () => {
  const rows: [string, Parameters<typeof deriveProvenance>[0], string | null][] = [
    ["heading", { ...base, heading: true }, null],
    ["uncited without marker", base, null],
    ["one document handle", { ...base, citations: [cite("S1")] }, "documented"],
    [
      "two document handles, one supported",
      { ...base, citations: [cite("S1", "unsupported"), cite("S2", "supported")] },
      "documented",
    ],
    [
      "document handle not verified",
      { ...base, citations: [cite("S1", "not-verified")] },
      "documented",
    ],
    [
      "every handle unsupported",
      { ...base, citations: [cite("S1", "unsupported"), cite("S3", "unsupported")] },
      null,
    ],
    ["a live handle", { ...base, citations: [cite("S3")] }, "observed"],
    [
      "live and document",
      { ...base, citations: [cite("S1"), cite("S3", "supported")] },
      "observed",
    ],
    [
      "live unsupported, document stands",
      { ...base, citations: [cite("S1", "supported"), cite("S3", "unsupported")] },
      "documented",
    ],
    ["marker, no citations", { ...base, inferred: true }, "inferred"],
    [
      "marker with citations",
      { ...base, inferred: true, citations: [cite("S3"), cite("S1")] },
      "inferred",
    ],
    [
      "marker with unsupported citations",
      { ...base, inferred: true, citations: [cite("S1", "unsupported")] },
      "inferred",
    ],
    ["heading even with a marker", { ...base, heading: true, inferred: true }, null],
    ["a handle the record does not hold", { ...base, citations: [cite("S9")] }, null],
    [
      "disagreement, one live side",
      {
        ...base,
        citations: [cite("S1"), cite("S3")],
        disagreement: { a: "S1", b: "S3", live: "S3" },
      },
      "observed",
    ],
    [
      "disagreement, live side first",
      {
        ...base,
        citations: [cite("S3"), cite("S2")],
        disagreement: { a: "S3", b: "S2", live: "S3" },
      },
      "observed",
    ],
    [
      "disagreement, two live sides",
      {
        ...base,
        citations: [cite("S3"), cite("S4")],
        disagreement: { a: "S3", b: "S4", live: "S3" },
      },
      "observed",
    ],
    [
      "disagreement, two documents",
      {
        ...base,
        citations: [cite("S1"), cite("S2")],
        disagreement: { a: "S1", b: "S2", live: null },
      },
      "documented",
    ],
  ];
  it.each(rows)("%s", (_name, sentence, expected) => {
    expect(deriveProvenance(sentence, handles)).toBe(expected);
  });
});

describe("liveSideOf", () => {
  it("names the live side, a first, or null for two documents", () => {
    expect(liveSideOf({ a: "S1", b: "S3" }, handles)).toBe("S3");
    expect(liveSideOf({ a: "S3", b: "S1" }, handles)).toBe("S3");
    expect(liveSideOf({ a: "S1", b: "S2" }, handles)).toBeNull();
  });
});
