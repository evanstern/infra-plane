// Spec 051 SC-001: no cast of server-sent event data remains in apps/web/app. Every stream is
// parsed with a contract schema and safeParse.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..", "app");
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return sources(p);
    return /\.tsx?$/.test(e.name) ? [p] : [];
  });

describe("event stream data is parsed, never cast", () => {
  const streamFiles = sources(root).filter((f) => readFileSync(f, "utf8").includes("EventSource"));

  it("finds the files that open an event stream", () => {
    const names = streamFiles.map((f) => f.slice(root.length + 1));
    expect(names).toEqual(
      expect.arrayContaining(["components/stack-logs.tsx", "routes/plans.$id.tsx"]),
    );
  });

  it("leaves no `as {` cast and no cast of parsed event data in those files", () => {
    for (const file of streamFiles) {
      const text = readFileSync(file, "utf8");
      expect(text, file).not.toMatch(/\bas \{/);
      expect(text, file).not.toMatch(/JSON\.parse\([^)]*\)[^;\n]*\bas\b/);
      expect(text, file).not.toMatch(/MessageEvent<string>\)\.data\)\s*as\b/);
    }
  });
});
