import { describe, expect, it } from "vitest";
import {
  APP_DOCS_SOURCE_NAME,
  buildAnswerMessages,
  type PromptChunk,
} from "../src/app/qa-prompts.js";

const chunk = (source: string): PromptChunk => ({
  handle: "S1",
  source,
  title: "Schedules and agents: Create a schedule",
  kind: "document",
  version: "1.0.0",
  text: "Page: /agents\n\nChoose New schedule.",
});

const system = (chunks: PromptChunk[], canNavigate?: boolean): string => {
  const messages = buildAnswerMessages({
    question: "How do I create a schedule?",
    chunks,
    history: [],
    ...(canNavigate === undefined ? {} : { canNavigate }),
  });
  return messages[0]?.content ?? "";
};

describe("app-docs answer rule (spec 096 D4)", () => {
  it("is named app-docs", () => {
    expect(APP_DOCS_SOURCE_NAME).toBe("app-docs");
  });

  it("is absent when no app-docs chunk is supplied", () => {
    expect(system([chunk("akashic")], true)).not.toContain("Page:");
  });

  it("names the page when an app-docs chunk is supplied", () => {
    const text = system([chunk("app-docs")]);
    expect(text).toContain("Page:");
    expect(text).toContain("name the page");
    expect(text).not.toContain("offer to go");
  });

  it("offers to go there only when navigation is offered on the turn", () => {
    const text = system([chunk("app-docs")], true);
    expect(text).toContain("offer to go");
    expect(text).toContain("only if the operator asked to go");
  });
});
