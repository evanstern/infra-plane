import { describe, expect, it } from "vitest";
import { buildAnswerMessages, buildToolMessages } from "../src/app/qa-prompts.js";

const system = (docsTools?: boolean, canNavigate?: boolean): string => {
  const messages = buildAnswerMessages({
    question: "How do I create a schedule?",
    chunks: [],
    history: [],
    ...(docsTools === undefined ? {} : { docsTools }),
    ...(canNavigate === undefined ? {} : { canNavigate }),
  });
  return messages[0]?.content ?? "";
};

describe("app-docs answer rule 12 (spec 096 D5)", () => {
  it("is absent when the docs tools were not offered", () => {
    expect(system(false, true)).not.toContain("12.");
    expect(system()).not.toContain("docs_read");
  });

  it("tells the model to look how-to questions up, cite the note and name the page", () => {
    const text = system(true);
    expect(text).toContain("12.");
    expect(text).toContain("docs_search");
    expect(text).toContain("docs_read");
    expect(text).toContain("name the page");
    expect(text).toContain("Do not answer how-to questions from memory");
    expect(text).not.toContain("offer to go");
  });

  it("offers to go there only when navigation is offered on the turn", () => {
    const text = system(true, true);
    expect(text).toContain("offer to go");
    expect(text).toContain("only if the operator asked to go");
  });

  it("adds the lookup rule to the tool-phase prompt only when the tools are offered", () => {
    const tool = (docsTools?: boolean) =>
      buildToolMessages({
        question: "how do I create a schedule?",
        sourceTitles: [],
        ...(docsTools === undefined ? {} : { docsTools }),
      })[0]?.content ?? "";
    expect(tool(true)).toContain("docs_search");
    expect(tool()).not.toContain("docs_search");
  });
});
