// SC-001: the first answer token appears within 10 seconds of the question. Fake model and fake
// sources run under a configured network delay; the budget is checked on the streamed events.
import { type Actor, createQa, type QaEvent } from "@infra-plane/core";
import { createFakeLlm } from "@infra-plane/llm-fake";
import { createFakeSource } from "@infra-plane/source-fake";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";

const BUDGET_MS = 10_000;
/** Delay each source call and the model's first token, as a slow network would. */
const SEARCH_DELAY_MS = 300;
const FIRST_TOKEN_DELAY_MS = 500;

const actor: Actor = {
  kind: "operator",
  subject: "operator",
  issuer: "https://id.example.internal",
};

describe("SC-001: first answer token", () => {
  it("arrives within 10 seconds with delayed sources and a delayed model", async () => {
    const docs = createFakeSource({
      name: "docs",
      items: [{ id: "runbook", title: "Backup runbook", content: "Backups run nightly at 02:00." }],
    });
    // The fake source answers at once; wrap each call in the configured delay.
    const delayed = (s: typeof docs) => ({
      ...s,
      capabilities: () => s.capabilities(),
      search: async (q: string, d: Date) => {
        await new Promise((r) => setTimeout(r, SEARCH_DELAY_MS));
        return s.search(q, d);
      },
      fetch: async (id: string, d: Date) => {
        await new Promise((r) => setTimeout(r, SEARCH_DELAY_MS));
        return s.fetch(id, d);
      },
      currentVersion: s.currentVersion.bind(s),
    });
    const llm = createFakeLlm({
      delayMs: FIRST_TOKEN_DELAY_MS,
      answers: [{ match: /backups/i, deltas: ["Backups run nightly [S1]. "] }],
    });
    const qa = createQa({
      store: createMemoryStore(),
      llm,
      sources: [delayed(docs)],
      sourceDeadlineMs: 4000,
      maxTurns: 10,
      clock: () => new Date(),
    });

    const started = performance.now();
    const claim = await qa.claim(actor, { question: "When do backups run nightly?" });
    let firstSentenceAt: number | null = null;
    const events: QaEvent[] = [];
    const result = await qa.run(claim, (e) => {
      events.push(e);
      if (e.type === "sentence" && firstSentenceAt === null) firstSentenceAt = performance.now();
    });
    await result.level3;

    expect(result.answer.state).toBe("answered");
    expect(firstSentenceAt).not.toBeNull();
    const elapsed = (firstSentenceAt ?? Number.POSITIVE_INFINITY) - started;
    // The delays are a floor; the rest of the path must add little on top.
    expect(elapsed).toBeGreaterThanOrEqual(SEARCH_DELAY_MS * 2 + FIRST_TOKEN_DELAY_MS);
    expect(elapsed).toBeLessThan(BUDGET_MS);
  });
});
