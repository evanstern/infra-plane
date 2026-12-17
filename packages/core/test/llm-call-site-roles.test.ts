// Spec 122 D1: each model call site passes its real role, so the router can pick its model. The
// call sites build a request deep inside services with many collaborators, so this reads the
// sources: the one `purpose:` of each file is the role the plan names.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const roleOf = (file: string): string[] => {
  const src = readFileSync(fileURLToPath(new URL(`../src/app/${file}`, import.meta.url)), "utf8");
  return [...src.matchAll(/\bpurpose: "(answer|judge|tools|draft|guard)"/g)].map(
    (m) => m[1] as string,
  );
};

describe("model call sites pass their role", () => {
  it.each([
    ["qa.ts", "answer"],
    ["qa-judge.ts", "judge"],
    ["knowledge-draft.ts", "draft"],
    ["incidents/service.ts", "draft"],
    ["logs/draft.ts", "draft"],
    ["reports/summarize.ts", "draft"],
    ["image-updates/summaries.ts", "draft"],
    ["guard/llm-judge.ts", "guard"],
  ])("%s asks as %s", (file, role) => {
    expect(roleOf(file)).toEqual([role]);
  });
});
