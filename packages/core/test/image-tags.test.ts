// Spec 075 T003: tag parsing and comparison (R3) and image reference helpers, as tables.
import { describe, expect, it } from "vitest";
import {
  classifyUpdate,
  globMatches,
  isLiteralImage,
  parseTag,
  pickCandidate,
  splitImageRef,
} from "../src/app/image-updates/tags.js";

describe("parseTag", () => {
  it.each([
    ["1.2.3", { prefix: "", shape: "version", nums: [1, 2, 3], suffix: "", pre: false }],
    ["v1.2", { prefix: "v", shape: "version", nums: [1, 2], suffix: "", pre: false }],
    ["16", { prefix: "", shape: "version", nums: [16], suffix: "", pre: false }],
    ["16-alpine", { prefix: "", shape: "version", nums: [16], suffix: "alpine", pre: false }],
    [
      "14.2-rootless",
      { prefix: "", shape: "version", nums: [14, 2], suffix: "rootless", pre: false },
    ],
    ["1.2.3.4", { prefix: "", shape: "version", nums: [1, 2, 3, 4], suffix: "", pre: false }],
    ["1.3.0-rc1", { prefix: "", shape: "version", nums: [1, 3, 0], suffix: "", pre: true }],
    [
      "1.3.0-beta.2-alpine",
      { prefix: "", shape: "version", nums: [1, 3, 0], suffix: "alpine", pre: true },
    ],
    ["2026-12-12", { prefix: "", shape: "date", nums: [2026, 12, 12], suffix: "", pre: false }],
    [
      "2026.12.12-ls3",
      { prefix: "", shape: "date", nums: [2026, 12, 12], suffix: "ls3", pre: false },
    ],
  ])("%s", (tag, want) => {
    expect(parseTag(tag)).toMatchObject(want);
  });

  it.each([
    "latest",
    "release",
    "main",
    "stable",
    "",
    "1.2.3.4.5",
    "abc123",
    "1..2",
    "v",
    "sha-abc",
  ])("%j is not comparable", (tag) => {
    expect(parseTag(tag)).toBeNull();
  });
});

describe("classifyUpdate", () => {
  it.each([
    ["1.2.3", "2.0.0", "major"],
    ["1.2.3", "1.3.0", "minor"],
    ["1.2.3", "1.2.4", "patch"],
    ["1.2.3.4", "1.2.3.5", "patch"],
    ["16", "17", "major"],
    ["16-alpine", "17-alpine", "major"],
    ["v1.2", "v1.3", "minor"],
    ["2026-11-01", "2026-12-12", "other"],
    ["1.3.0-rc1", "1.3.0", "other"],
  ])("%s to %s is %s", (a, b, want) => {
    expect(classifyUpdate(a, b)).toBe(want);
  });
});

describe("pickCandidate", () => {
  const tags = [
    "1.2.3",
    "1.2.4",
    "1.3.0",
    "2.0.0",
    "latest",
    "1.3.0-rc1",
    "2.1.0-beta.1",
    "v1.9.0",
    "1.2",
    "16-alpine",
    "oops",
  ];

  it("takes the highest tag of the same shape, prefix and suffix, skipping pre-releases", () => {
    const r = pickCandidate("1.2.3", tags, { prerelease: false });
    expect(r.candidate).toBe("2.0.0");
    expect(r.updateType).toBe("major");
  });

  it("counts the tags it could not compare", () => {
    const r = pickCandidate("1.2.3", tags, { prerelease: false });
    // latest, oops
    expect(r.notComparable).toBe(2);
  });

  it("includes pre-releases only when asked", () => {
    const r = pickCandidate("2.0.0", tags, { prerelease: true });
    expect(r.candidate).toBe("2.1.0-beta.1");
    expect(pickCandidate("2.0.0", tags, { prerelease: false }).candidate).toBeNull();
  });

  it("keeps v prefix, part count and suffix", () => {
    expect(pickCandidate("v1.2.0", tags, { prerelease: false }).candidate).toBe("v1.9.0");
    expect(pickCandidate("15-alpine", tags, { prerelease: false }).candidate).toBe("16-alpine");
    expect(pickCandidate("1.2", tags, { prerelease: false }).candidate).toBeNull();
    expect(pickCandidate("15-slim", tags, { prerelease: false }).candidate).toBeNull();
  });

  it("returns nothing when the current tag is not comparable or already highest", () => {
    expect(pickCandidate("latest", tags, { prerelease: false })).toMatchObject({
      candidate: null,
      comparable: false,
    });
    expect(pickCandidate("2.0.0", ["1.0.0", "2.0.0"], { prerelease: false })).toMatchObject({
      candidate: null,
      comparable: true,
    });
  });

  it("compares numerically, not as text", () => {
    expect(pickCandidate("1.9.0", ["1.10.0", "1.9.1"], { prerelease: false }).candidate).toBe(
      "1.10.0",
    );
  });

  it("does not mix date and version shapes", () => {
    expect(
      pickCandidate("2026-11-01", ["2026-12-12", "2027.1.1", "3.0.0"], { prerelease: false })
        .candidate,
    ).toBe("2026-12-12");
  });

  it("prefers the release over its own pre-release when both are offered", () => {
    expect(pickCandidate("1.2.0", ["1.3.0-rc1", "1.3.0"], { prerelease: true }).candidate).toBe(
      "1.3.0",
    );
  });
});

describe("splitImageRef", () => {
  it.each([
    ["nginx:1.25", { image: "nginx", tag: "1.25", digest: null }],
    ["nginx", { image: "nginx", tag: null, digest: null }],
    [
      "registry.example.internal:5000/team/web:1.2.0",
      { image: "registry.example.internal:5000/team/web", tag: "1.2.0", digest: null },
    ],
    [
      "registry.example.internal:5000/team/web",
      { image: "registry.example.internal:5000/team/web", tag: null, digest: null },
    ],
    ["team/web:1.2.0@sha256:abcdef", { image: "team/web", tag: "1.2.0", digest: "sha256:abcdef" }],
    ["team/web@sha256:abcdef", { image: "team/web", tag: null, digest: "sha256:abcdef" }],
  ])("%s", (ref, want) => {
    expect(splitImageRef(ref)).toEqual(want);
  });
});

describe("isLiteralImage", () => {
  it.each([
    ["nginx:1.25", true],
    ["registry.example.internal/team/web:${TAG}", false],
    ["{{ image }}:1.0", false],
    ["web:$TAG", false],
  ])("%s", (ref, want) => {
    expect(isLiteralImage(ref)).toBe(want);
  });
});

describe("globMatches", () => {
  it.each([
    ["nginx", "nginx", true],
    ["nginx", "ngin", false],
    ["registry.example.internal/*", "registry.example.internal/team/web", true],
    ["*/web", "team/web", true],
    ["libra?y/x", "library/x", true],
    ["a.b", "axb", false],
  ])("%s ~ %s", (pat, image, want) => {
    expect(globMatches(pat, image)).toBe(want);
  });
});
