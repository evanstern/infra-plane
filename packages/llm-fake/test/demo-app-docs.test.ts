// The demo model's how-to script over the app's own guides (spec 096 D4, D5).
import { describe, expect, it } from "vitest";
import { createDemoLlm } from "../src/index.js";

const source = (handle: string, source: string, title: string, text: string) =>
  `[${handle}] kind=document source=${source} title=${JSON.stringify(title)} version=1.0.0\n${text}`;

const prompt = (question: string, ...sources: string[]) =>
  `Sources:\n\n${sources.join("\n\n")}\n\nQuestion: ${question}`;

const ask = (user: string) =>
  createDemoLlm({ answerDelayMs: 0, judgeDelayMs: 0 }).complete({
    purpose: "answer",
    messages: [{ role: "user", content: user }],
    maxTokens: 200,
    deadline: new Date(Date.now() + 5000),
  });

const guide = source(
  "S2",
  "app-docs",
  "Schedules and agents: Create a schedule",
  'Page: /agents\n\nIn the "Schedules" section choose "New schedule". Fill in the form.',
);
const unrelated = source("S1", "docs", "Backups", "Backups run nightly at 02:00. See the runbook.");

describe("demo model, how-to over the app's guides", () => {
  it("states the step and names the page, citing the guide", async () => {
    const out = await ask(prompt("How do I create a schedule?", unrelated, guide));
    expect(out).toContain('choose "New schedule" [S2].');
    expect(out).toContain("Schedules and agents page: /agents [S2].");
    expect(out).not.toContain("[S1]");
  });

  it("does not cite a guide whose section the question does not name", async () => {
    const out = await ask(prompt("How do I restart demo-web?", unrelated, guide));
    expect(out).not.toContain("[S2]");
  });
});
