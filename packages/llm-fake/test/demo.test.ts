// The demo model's why-question script (spec 070): the decision record, then the pull request.
import { describe, expect, it } from "vitest";
import { createDemoLlm } from "../src/index.js";

const source = (handle: string, source: string, title: string, text: string) =>
  `[${handle}] kind=document source=${source} title=${JSON.stringify(title)} version=v1\n${text}`;

const prompt = (question: string, ...sources: string[]) =>
  `Sources:\n\n${sources.join("\n\n")}\n\nQuestion: ${question}`;

const ask = (user: string) =>
  createDemoLlm({ answerDelayMs: 0, judgeDelayMs: 0 }).complete({
    purpose: "answer",
    messages: [{ role: "user", content: user }],
    maxTokens: 100,
    deadline: new Date(Date.now() + 5000),
  });

describe("demo model, why-question", () => {
  const adr = source("S1", "docs", "ADR", "The image is pinned to a fixed tag. Bump it by review.");
  const merged = source(
    "S2",
    "history",
    "#11 Pin the image",
    "Pull request #11 in example/infra: Pin the image\nState: merged\nDescription:\nA floating tag changed on restart. It is now pinned.",
  );

  it("cites the document and the merged pull request, each by its own handle", async () => {
    const out = await ask(prompt("Why is demo-web configured like this?", adr, merged));
    expect(out).toContain("The image is pinned to a fixed tag [S1].");
    expect(out).toContain(
      "Pull request #11 made the change: A floating tag changed on restart [S2].",
    );
  });

  it("does not cite a history commit for any other question", async () => {
    const commit = source("S1", "history", "Pin", "Commit abc in example/infra\nMessage:\nPin it");
    const out = await ask(prompt("Where is the runbook?", commit));
    expect(out).toContain("NO_SUPPORTED_ANSWER");
  });
});
