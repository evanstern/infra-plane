// Spec 075 T007: filtering and merging findings across sources.
import { describe, expect, it } from "vitest";
import {
  applyFilter,
  findingIdOf,
  mergeFindings,
  type SourceFinding,
  typeRank,
} from "../src/index.js";

const f = (over: Partial<SourceFinding> = {}): SourceFinding => ({
  image: "registry.example.internal/shop/web",
  current: "4.2.0",
  candidate: "4.3.0",
  updateType: "minor",
  uses: [{ host: "node-a", stack: "shop", unit: "web", file: "shop/compose.yaml", line: 3 }],
  notes: { text: null, url: null },
  proposal: null,
  ...over,
});

const pr = (state: "open" | "merged" | "closed", n = 1) => ({
  kind: "pull-request" as const,
  repo: "owner/repo",
  number: n,
  url: `https://forge.example.internal/owner/repo/pull/${n}`,
  state,
});

describe("applyFilter", () => {
  const filter = { ignore: [], ignoreStacks: [], majors: "include" as const };

  it("drops an ignored image by glob, never a finding of another image", () => {
    const out = applyFilter([f(), f({ image: "registry.example.internal/mirror/caddy" })], {
      ...filter,
      ignore: ["registry.example.internal/mirror/*"],
    });
    expect(out.map((x) => x.image)).toEqual(["registry.example.internal/shop/web"]);
  });

  it("removes the lines of an ignored stack and drops the finding when none are left", () => {
    const two = f({
      uses: [
        { host: "node-a", stack: "shop", unit: "web", file: "shop/compose.yaml", line: 3 },
        { host: "node-b", stack: "lab", unit: "web", file: "lab/compose.yaml", line: 3 },
      ],
    });
    expect(applyFilter([two], { ...filter, ignoreStacks: ["node-b/lab"] })[0]?.uses).toHaveLength(
      1,
    );
    expect(applyFilter([two], { ...filter, ignoreStacks: ["lab"] })[0]?.uses).toHaveLength(1);
    expect(applyFilter([two], { ...filter, ignoreStacks: ["node-*/*"] })).toEqual([]);
  });

  it("keeps a finding that never named a stack", () => {
    expect(applyFilter([f({ uses: [] })], { ...filter, ignoreStacks: ["*"] })).toHaveLength(1);
  });

  it("excludes majors only in exclude mode", () => {
    const major = f({ updateType: "major", candidate: "5.0.0" });
    expect(applyFilter([major], { ...filter, majors: "exclude" })).toEqual([]);
    expect(applyFilter([major], { ...filter, majors: "separate" })).toHaveLength(1);
    expect(applyFilter([major], filter)).toHaveLength(1);
  });
});

describe("mergeFindings", () => {
  it("merges the same image and candidate across sources and names both", () => {
    const out = mergeFindings([
      { sourceId: "reg", findings: [f()] },
      {
        sourceId: "bot",
        findings: [
          f({
            notes: { text: "notes", url: "https://notes.example.internal/x" },
            proposal: pr("open", 4),
            uses: [
              { host: "node-a", stack: "shop", unit: "web", file: "shop/compose.yaml", line: 3 },
              { host: "node-a", stack: "shop", unit: "web2", file: "shop/compose.yaml", line: 9 },
            ],
          }),
        ],
      },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      id: "registry.example.internal/shop/web@4.3.0",
      sourceIds: ["bot", "reg"],
      notes: { text: "notes", url: "https://notes.example.internal/x" },
      proposal: { number: 4 },
    });
    expect(out[0]?.uses).toHaveLength(2);
  });

  it("keeps different candidates of one image apart and orders major first, then by image", () => {
    const out = mergeFindings([
      {
        sourceId: "reg",
        findings: [
          f({ image: "b/x", candidate: "1.0.1", updateType: "patch" }),
          f({ image: "a/x", candidate: "2.0.0", updateType: "major" }),
          f({ image: "a/x", candidate: "1.1.0", updateType: "minor" }),
        ],
      },
    ]);
    expect(out.map((x) => x.id)).toEqual(["a/x@2.0.0", "a/x@1.1.0", "b/x@1.0.1"]);
  });

  it("prefers an open pull request over a merged one", () => {
    const out = mergeFindings([
      { sourceId: "a", findings: [f({ proposal: pr("merged", 2) })] },
      { sourceId: "b", findings: [f({ proposal: pr("open", 3) })] },
    ]);
    expect(out[0]?.proposal?.number).toBe(3);
  });

  it("ids are image@candidate and types rank major first", () => {
    expect(findingIdOf("a/b", "1.2")).toBe("a/b@1.2");
    expect(
      ["other", "patch", "major", "digest", "minor"].sort(
        (a, b) => typeRank(a as never) - typeRank(b as never),
      ),
    ).toEqual(["major", "minor", "patch", "digest", "other"]);
  });
});
