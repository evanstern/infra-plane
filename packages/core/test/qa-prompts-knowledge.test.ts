// Spec 120 D2: answer-prompt rule 13 and the tool-phase rule, present only when knowledge_search
// is offered.
import { describe, expect, it } from "vitest";
import { buildAnswerMessages, buildToolMessages } from "../src/app/qa-prompts.js";

const system = (knowledgeTools?: boolean): string =>
  buildAnswerMessages({
    question: "What happened to the pool?",
    chunks: [],
    history: [],
    ...(knowledgeTools === undefined ? {} : { knowledgeTools }),
  })[0]?.content ?? "";

describe("answer rule 13 (spec 120 D2)", () => {
  it("is absent when the knowledge tools were not offered", () => {
    expect(system(false)).not.toContain("13.");
    expect(system()).not.toContain("knowledge_search");
  });

  it("says to search with a better query, fetch the best hits, cite, and never claim no notes before searching", () => {
    const text = system(true);
    expect(text).toContain("13.");
    expect(text).toContain("knowledge_search");
    expect(text).toContain("knowledge_fetch");
    expect(text).toContain("Never say there are no notes on a subject before searching");
    // Rule 9 stays.
    expect(text).toContain("9. Never state that no other");
  });

  it("adds the lookup rule to the tool-phase prompt only when the tools are offered", () => {
    const tool = (knowledgeTools?: boolean) =>
      buildToolMessages({
        question: "what happened to the pool?",
        sourceTitles: [],
        ...(knowledgeTools === undefined ? {} : { knowledgeTools }),
      })[0]?.content ?? "";
    expect(tool(true)).toContain("knowledge_search");
    expect(tool()).not.toContain("knowledge_search");
  });
});
