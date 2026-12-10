// Spec 021: the retrieval budget reserves slots for live state and records what it skips.
import { describe, expect, it } from "vitest";
import { SYSTEM_PROMPT } from "../src/app/qa-prompts.js";
import { parseAnswerRecord } from "../src/domain/answer.js";
import { ask, makeQa, readAnswer } from "./support/qa-harness.js";
import { createStubSource } from "./support/stub-source.js";

/** About 3000 characters in one paragraph: splits into several windows, three kept. */
const longText = (tag: string): string =>
  `${tag} backups ${"nightly retention policy ".repeat(120)}`;

const manyDocs = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `doc${i + 1}`,
    title: `Doc ${i + 1}`,
    content: longText(`doc${i + 1}`),
  }));

/** Docs ranked 1..n, then one live item ranked last. */
const pressure = (docCount: number) => {
  const items = manyDocs(docCount);
  const docs = createStubSource({
    name: "docs",
    items,
    hitIds: items.map((i) => i.id),
  });
  const live = createStubSource({
    name: "hypervisor",
    kind: "live",
    items: [{ id: "inventory", title: "Inventory", content: "vm-1 has 8 GB" }],
  });
  live.search = async () => [{ id: "inventory", title: "Inventory", snippet: null, rank: 20 }];
  return makeQa({ answer: () => ["Backups run nightly [S1]."] }, { sources: [docs, live] });
};

describe("budgetSkipped on the answer record", () => {
  it("lists each skipped item once, in rank order, and keeps the live chunk", async () => {
    const h = pressure(7);
    const { claim, level3 } = await ask(h, "backups nightly");
    await level3;
    const stored = await readAnswer(h, claim.answer.id);
    expect(stored.handles.filter((x) => x.kind === "live")).toHaveLength(1);
    expect(stored.budgetSkipped).toEqual([
      { source: "docs", itemId: "doc6", kind: "document" },
      { source: "docs", itemId: "doc7", kind: "document" },
    ]);
  });

  it("stores an empty list when nothing is skipped", async () => {
    const h = makeQa({ answer: () => ["Backups run nightly [S1]."] });
    const { claim, level3 } = await ask(h, "backups nightly");
    await level3;
    expect((await readAnswer(h, claim.answer.id)).budgetSkipped).toEqual([]);
  });

  it("reads a record written before the field existed as an empty list", async () => {
    const h = makeQa({ answer: () => ["Backups run nightly [S1]."] });
    const { claim, level3 } = await ask(h, "backups nightly");
    await level3;
    const { budgetSkipped: _drop, ...old } = await readAnswer(h, claim.answer.id);
    expect(parseAnswerRecord(old).budgetSkipped).toEqual([]);
  });
});

describe("live state wins under budget pressure", () => {
  it("puts a disagreeing document and live chunk, with labels and the rule, in the prompt", async () => {
    const items = manyDocs(7);
    // Doc 1 holds the disagreeing claim; docs 1..7 give 21 chunks ranked above the live chunk.
    items[0] = { id: "doc1", title: "Doc 1", content: `vm-1 has 4 GB. ${longText("doc1")}` };
    const docs = createStubSource({ name: "docs", items, hitIds: items.map((i) => i.id) });
    const live = createStubSource({
      name: "hypervisor",
      kind: "live",
      items: [{ id: "inventory", title: "Inventory", content: "vm-1 has 8 GB" }],
    });
    live.search = async () => [{ id: "inventory", title: "Inventory", snippet: null, rank: 20 }];
    const h = makeQa({ answer: () => ["vm-1 has 8 GB [S1]."] }, { sources: [docs, live] });
    const { level3 } = await ask(h, "vm-1 memory backups");
    await level3;
    const call = h.llm.calls.find((c) => c.purpose === "answer");
    const messages = call?.messages ?? [];
    expect(messages[0]?.content).toContain(SYSTEM_PROMPT);
    expect(messages[0]?.content).toContain("follow the live source");
    const user = messages.at(-1)?.content ?? "";
    expect(user).toMatch(/kind=document source=docs title="Doc 1"[^\n]*\nvm-1 has 4 GB/);
    expect(user).toMatch(/kind=live source=hypervisor title="Inventory"[^\n]*\nvm-1 has 8 GB/);
  });
});
