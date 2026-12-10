// Spec 021: a carried chunk returned by a later query keeps its handle and is not re-added.
import { describe, expect, it } from "vitest";
import type { ConversationRecord } from "../src/domain/conversation.js";
import { ask, makeQa, readAnswer } from "./support/qa-harness.js";
import { createStubSource } from "./support/stub-source.js";

const citeAll = (m: readonly { content: string }[]): string[] => {
  const user = m.at(-1)?.content ?? "";
  return [[...user.matchAll(/\[(S\d+)\]/g)].map((x) => `Fact [${x[1]}].`).join(" ")];
};

describe("carried chunk dedupe", () => {
  it("keeps one handle for a kept carried chunk returned again and uses no slot", async () => {
    const h = makeQa({ answer: () => ["Backups run nightly [S1]."] });
    const t1 = await ask(h, "backups nightly");
    await t1.level3;
    const t2 = await ask(h, "backups nightly", { conversationId: t1.claim.conversation.id });
    await t2.level3;
    const a2 = await readAnswer(h, t2.claim.answer.id);
    expect(a2.handles.map((x) => [x.handle, x.carried, x.itemId])).toEqual([
      ["S1", true, "runbook"],
    ]);
    expect(a2.budgetSkipped).toEqual([]);
    const conv = await h.store.get<ConversationRecord>("conversation", t1.claim.conversation.id);
    expect(conv?.lastHandle).toBe(1);
  });

  it("allocates a carried chunk dropped by the carry cap when it is returned again", async () => {
    // Five items of three distinct chunks each: 15 chunks, all cited, all carried next turn.
    const items = Array.from({ length: 5 }, (_, i) => ({
      id: `d${i}`,
      content: Array.from({ length: 90 }, (_, k) => `d${i} alpha note ${k} retention.`).join(" "),
    }));
    const docs = createStubSource({ name: "docs", items });
    const h = makeQa({ answer: citeAll }, { sources: [docs] });
    const t1 = await ask(h, "alpha");
    await t1.level3;
    const a1 = await readAnswer(h, t1.claim.answer.id);
    expect(a1.handles).toHaveLength(15);
    const t2 = await ask(h, "alpha", { conversationId: t1.claim.conversation.id });
    await t2.level3;
    const a2 = await readAnswer(h, t2.claim.answer.id);
    // S1-S3 (the three d0 chunks) are cap-dropped. The other 12 stay carried and are not re-added.
    expect(a2.handles.filter((x) => x.carried).map((x) => x.handle)).toEqual(
      Array.from({ length: 12 }, (_, i) => `S${i + 4}`),
    );
    expect(a2.handles.filter((x) => !x.carried).map((x) => [x.handle, x.itemId])).toEqual([
      ["S16", "d0"],
      ["S17", "d0"],
      ["S18", "d0"],
    ]);
    expect(a2.budgetSkipped).toEqual([]);
  });

  it("does not deduplicate a live chunk", async () => {
    const live = createStubSource({
      name: "hypervisor",
      kind: "live",
      items: [{ id: "inventory", title: "Inventory", content: "vm-1 has 8 GB" }],
    });
    live.search = async () => [{ id: "inventory", title: "Inventory", snippet: null, rank: 1 }];
    const h = makeQa({ answer: () => ["vm-1 has 8 GB [S1]."] }, { sources: [live] });
    const t1 = await ask(h, "vm-1 memory");
    await t1.level3;
    const t2 = await ask(h, "vm-1 memory", { conversationId: t1.claim.conversation.id });
    await t2.level3;
    const a2 = await readAnswer(h, t2.claim.answer.id);
    expect(a2.handles.map((x) => [x.handle, x.carried, x.kind])).toEqual([
      ["S1", true, "live"],
      ["S2", false, "live"],
    ]);
  });
});
