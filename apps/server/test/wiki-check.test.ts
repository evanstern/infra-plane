// The wiki check (spec 096 D2): the real docs/help wiki is valid, runs in `pnpm check`.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { APP_PAGE_PATTERNS } from "@infra-plane/contracts";
import { createWikiFolder } from "@infra-plane/wiki-folder";
import { describe, expect, it } from "vitest";

const help = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "docs", "help");
const wiki = createWikiFolder({
  dir: help,
  name: "app-docs",
  label: "App docs",
  version: "test",
  pages: APP_PAGE_PATTERNS,
});

describe("docs/help wiki (spec 096 D2)", () => {
  it("validates with no problems", () => {
    expect(wiki.validate()).toEqual([]);
  });

  it("lists every note file exactly once in the index", () => {
    const files = readdirSync(help)
      .filter((f) => f.endsWith(".md") && f !== "INDEX.md")
      .map((f) => f.slice(0, -3))
      .sort();
    const listed = wiki
      .index()
      .flatMap((s) => s.notes.map((n) => n.name))
      .sort();
    expect(listed).toEqual(files);
    expect(files.length).toBeGreaterThanOrEqual(25);
  });

  it("starts at the overview and has the three groups", () => {
    expect(readFileSync(join(help, "INDEX.md"), "utf8")).toContain("Start at [[overview]]");
    expect(wiki.index().map((s) => s.heading)).toEqual(["Pages", "Tasks", "Concepts"]);
  });

  it("carries no site data", () => {
    for (const f of readdirSync(help)) {
      expect(readFileSync(join(help, f), "utf8")).not.toMatch(
        /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/,
      );
    }
  });
});
