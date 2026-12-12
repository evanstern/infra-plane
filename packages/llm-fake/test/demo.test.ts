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

describe("demo model, capture drafts (spec 072)", () => {
  const draftOf = async (system: string, user: string) =>
    JSON.parse(
      await createDemoLlm({ answerDelayMs: 0, judgeDelayMs: 0 }).complete({
        purpose: "answer",
        messages: [
          {
            role: "system",
            content: `You turn a finished conversation about an infrastructure environment into a durable record.\n${system}`,
          },
          { role: "user", content: user },
        ],
        maxTokens: 100,
        deadline: new Date(Date.now() + 5000),
      }),
    );
  const conversation =
    'Sources:\n[S1] "Backup runbook" (docs)\n\nConversation:\nQuestion: How long does a restore take?\nAnswer: A restore takes ten minutes [S1]. Plan for it.';

  it("drafts a lesson from the last question and answer", async () => {
    const d = await draftOf("Write a lesson learned: {...}", conversation);
    expect(d.title).toBe("Lesson: How long does a restore take?");
    expect(d.body).toContain("A restore takes ten minutes [S1].");
    expect(d.tags).toContain("lesson");
  });

  it("drafts a decision with its fields", async () => {
    const d = await draftOf("Write a decision record: {...}", conversation);
    expect(d.context).toBe("How long does a restore take?");
    expect(d.choice).toBe("A restore takes ten minutes [S1].");
  });

  it("drafts the runbook file by appending to the current content", async () => {
    const d = await draftOf(
      "Write the new content of one runbook file in markdown: {...}",
      `${conversation}\n\nFile: runbooks/a.md\nCurrent content:\n"""\n# A\n"""`,
    );
    expect(d.content.startsWith("# A\n\n## Lesson from a conversation")).toBe(true);
    expect(d.content).toContain("A restore takes ten minutes [S1].");
  });
});
