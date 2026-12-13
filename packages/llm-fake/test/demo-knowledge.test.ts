// The demo model's knowledge-search script (spec 120 D3): a question the first retrieval did not
// answer, naming a topic the demo notes cover, searches with a better query, then fetches the top
// hit; every other question asks for no search.
import { describe, expect, it } from "vitest";
import { demoToolStep } from "../src/index.js";

const TOOLS = ["knowledge_search", "knowledge_fetch", "docs_search", "docs_read"].map((name) => ({
  name,
  description: name,
  inputSchema: {},
}));
const step = (
  question: string,
  titles = "(none)",
  rounds: Parameters<typeof demoToolStep>[0]["rounds"] = [],
) =>
  demoToolStep({
    messages: [
      { role: "system", content: "x" },
      {
        role: "user",
        content: `Retrieved sources (titles only):\n${titles}\n\nQuestion: ${question}`,
      },
    ],
    tools: TOOLS,
    rounds,
    maxTokens: 100,
    deadline: new Date(Date.now() + 5000),
  });

describe("demo model, knowledge tool path", () => {
  it("searches with a better query, then fetches the top hit, then stops", () => {
    const first = step("How is the rack cabled?");
    expect(first).toMatchObject({
      kind: "calls",
      calls: [{ name: "knowledge_search", arguments: { query: "management network" } }],
    });
    const calls = first.kind === "calls" ? first.calls : [];
    const searched = [
      {
        calls,
        results: [
          {
            callId: "demo-know-1",
            name: "knowledge_search",
            ok: true,
            content: JSON.stringify({
              hits: {
                untrusted: true,
                source: "knowledge",
                content: [{ source: "docs", itemId: "network", title: "Network layout" }],
              },
            }),
          },
        ],
      },
    ];
    const second = step("How is the rack cabled?", "(none)", searched);
    expect(second).toMatchObject({
      kind: "calls",
      calls: [{ name: "knowledge_fetch", arguments: { source: "docs", itemId: "network" } }],
    });
    const read = [...searched, { calls: [], results: [] }];
    expect(step("How is the rack cabled?", "(none)", read)).toEqual({ kind: "done" });
  });

  it("fetches nothing when the search found nothing", () => {
    const empty = [
      {
        calls: [{ id: "c", name: "knowledge_search", arguments: {} }],
        results: [
          {
            callId: "c",
            name: "knowledge_search",
            ok: true,
            content: JSON.stringify({
              hits: { untrusted: true, source: "knowledge", content: [] },
            }),
          },
        ],
      },
    ];
    expect(step("How is the rack cabled?", "(none)", empty)).toEqual({ kind: "done" });
  });

  it("does not search when sources were supplied, or the question names no known topic", () => {
    expect(step("How is the rack cabled?", "- Network layout")).toEqual({
      kind: "done",
    });
    expect(step("Who painted the ceiling of the chapel?")).toEqual({ kind: "done" });
  });
});
