// Spec 091: QaOptions.entityNames is read once per 60 s, never fails a turn, and feeds retrieval.
import { describe, expect, it } from "vitest";
import { ENTITY_NAMES_TTL_MS } from "../src/app/qa.js";
import { ask, makeQa } from "./support/qa-harness.js";

const NOW = new Date("2026-03-01T10:00:00Z");
const question = "what about runbook backups";

describe("entityNames in the Q&A path", () => {
  it("searches each source for a matched name too", async () => {
    const h = makeQa(
      { answer: () => ["Backups run nightly [S1]. "] },
      { clock: () => NOW, entityNames: async () => ["runbook"] },
    );
    await (await ask(h, question)).level3;
    expect(h.docs.calls.search).toBe(2);
  });

  it("treats a throwing or slow entityNames as no names", async () => {
    const throwing = makeQa(
      { answer: () => ["Backups run nightly [S1]. "] },
      {
        clock: () => NOW,
        entityNames: async () => {
          throw new Error("down");
        },
      },
    );
    const a = await ask(throwing, question);
    await a.level3;
    expect(throwing.docs.calls.search).toBe(1);
    expect(a.result.answer).toMatchObject({ state: "answered" });

    const slow = makeQa(
      { answer: () => ["Backups run nightly [S1]. "] },
      {
        clock: () => NOW,
        sourceDeadlineMs: 20,
        entityNames: () => new Promise((r) => setTimeout(() => r(["runbook"]), 200).unref()),
      },
    );
    await (await ask(slow, question)).level3;
    expect(slow.docs.calls.search).toBe(1);
  });

  it("caches the list for 60 seconds on the injected clock", async () => {
    let t = NOW.getTime();
    let reads = 0;
    const h = makeQa(
      { answer: () => ["Backups run nightly [S1]. "] },
      {
        clock: () => new Date(t),
        entityNames: async () => {
          reads++;
          return ["runbook"];
        },
      },
    );
    await (await ask(h, question)).level3;
    await (await ask(h, question)).level3;
    expect(reads).toBe(1);
    t += ENTITY_NAMES_TTL_MS;
    await (await ask(h, question)).level3;
    expect(reads).toBe(2);
  });
});

describe("the no-further-notes rule", () => {
  it("is in the system prompt as rule 9", async () => {
    const { SYSTEM_PROMPT } = await import("../src/app/qa-prompts.js");
    expect(SYSTEM_PROMPT).toMatch(/^9\. Never state that no other or no further notes/m);
  });
});
