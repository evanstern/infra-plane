// The demo model's how-to script over the app's help wiki (spec 096 D4, D6): a tool path
// (docs_search, then docs_read on the top hit) and an answer from the note it read.
import { describe, expect, it } from "vitest";
import { createDemoLlm, demoToolStep } from "../src/index.js";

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

const note = source(
  "S2",
  "app-docs",
  "App docs: Create a schedule",
  "Page: /agents\n\n# Create a schedule\n\nA schedule runs a job on a repeat. It is made on the [[agents]] page.\n\n## Steps\n\nChoose New schedule.",
);
const unrelated = source("S1", "docs", "Backups", "Backups run nightly at 02:00. See the runbook.");

const TOOLS = ["docs_index", "docs_search", "docs_read"].map((name) => ({
  name,
  description: name,
  inputSchema: {},
}));
const step = (question: string, rounds: Parameters<typeof demoToolStep>[0]["rounds"] = []) =>
  demoToolStep({
    messages: [
      { role: "system", content: "x" },
      {
        role: "user",
        content: `Retrieved sources (titles only):\n(none)\n\nQuestion: ${question}`,
      },
    ],
    tools: TOOLS,
    rounds,
    maxTokens: 100,
    deadline: new Date(Date.now() + 5000),
  });

describe("demo model, how-to tool path", () => {
  it("searches the wiki for a how-to question, then reads the top hit, then stops", () => {
    const first = step("How do I create a schedule?");
    expect(first).toMatchObject({
      kind: "calls",
      calls: [{ name: "docs_search", arguments: { query: "How do I create a schedule?" } }],
    });
    const calls = first.kind === "calls" ? first.calls : [];
    const searched = [
      {
        calls,
        results: [
          {
            callId: "demo-docs-1",
            name: "docs_search",
            ok: true,
            content: JSON.stringify({
              hits: [{ name: "create-a-schedule", title: "Create a schedule" }, { name: "agents" }],
            }),
          },
        ],
      },
    ];
    expect(step("How do I create a schedule?", searched)).toMatchObject({
      kind: "calls",
      calls: [{ name: "docs_read", arguments: { note: "create-a-schedule" } }],
    });
    const read = [...searched, { calls: [], results: [] }];
    expect(step("How do I create a schedule?", read)).toEqual({ kind: "done" });
  });

  it("reads nothing when the search found nothing", () => {
    const empty = [
      {
        calls: [{ id: "x", name: "docs_search", arguments: {} }],
        results: [{ callId: "x", name: "docs_search", ok: true, content: '{"hits":[]}' }],
      },
    ];
    expect(step("How do I zebra?", empty)).toEqual({ kind: "done" });
  });

  it("reads nothing when the top hit's title shares no word with the question", () => {
    const weak = [
      {
        calls: [{ id: "x", name: "docs_search", arguments: {} }],
        results: [
          {
            callId: "x",
            name: "docs_search",
            ok: true,
            content: JSON.stringify({ hits: [{ name: "plan-page", title: "Plan page" }] }),
          },
        ],
      },
    ];
    expect(step("How do I restart demo-web?", weak)).toEqual({ kind: "done" });
  });

  it("calls no docs tool for a question that is not a how-to, or when the tools are not offered", () => {
    expect(step("Which VMs are running?")).toEqual({ kind: "done" });
    expect(step("How long do restores take?")).toEqual({ kind: "done" });
    expect(
      demoToolStep({
        messages: [{ role: "user", content: "Question: How do I create a schedule?" }],
        tools: [],
        rounds: [],
        maxTokens: 1,
        deadline: new Date(),
      }),
    ).toEqual({ kind: "done" });
  });
});

describe("demo model, how-to answer from the note it read", () => {
  it("states the first sentence and names the page, citing the note", async () => {
    const out = await ask(prompt("How do I create a schedule?", unrelated, note));
    expect(out).toContain("A schedule runs a job on a repeat [S2].");
    expect(out).toContain("page /agents [S2].");
    expect(out).not.toContain("[S1]");
  });

  it("does not cite the note for a question that is not a how-to", async () => {
    const out = await ask(prompt("Which VMs are running?", unrelated, note));
    expect(out).not.toContain("[S2]");
  });
});
