import { describe, expect, it } from "vitest";
import type { Actor } from "../src/domain/audit.js";
import { agent, collect, makeQa, operator, readAnswer } from "./support/qa-harness.js";
import { createStubSource } from "./support/stub-source.js";

const NOTE = "The spare switch lives in the demo closet. Backups of notes happen nightly.";

const withNotes = () => {
  const notes = createStubSource({
    name: "notes",
    personal: true,
    items: [{ id: "n1", title: "Closet note", content: NOTE }],
  });
  const h = makeQa({}, {});
  // Rebuild with the personal source added next to the harness sources.
  const h2 = makeQa({}, { sources: [h.docs, notes, h.live] });
  return { h: h2, notes };
};

const run = async (h: ReturnType<typeof withNotes>["h"], actor: Actor) => {
  const claim = await h.qa.claim(actor, { question: "Where do backups of notes happen nightly?" });
  const sink = collect();
  await h.qa.run(claim, sink.emit);
  await h.qa.idle();
  return { answer: await readAnswer(h, claim.answer.id), events: sink.events };
};

// Spec 071 D4: a configured personal source is searched for every question; `personal` is a label.
describe("a configured personal source (spec 071)", () => {
  it("is searched for an operator", async () => {
    const { h, notes } = withNotes();
    const { answer } = await run(h, operator);
    expect(notes.calls.search).toBe(1);
    expect(answer.sources.routed).toContain("notes");
  });

  it("is searched for an agent key alike", async () => {
    const { h, notes } = withNotes();
    const { answer } = await run(h, agent);
    expect(notes.calls.search).toBe(1);
    expect(answer.sources.routed).toContain("notes");
  });

  it("is searched alongside the other sources", async () => {
    const { h } = withNotes();
    const { answer } = await run(h, operator);
    expect(answer.sources.routed).toEqual(["docs", "notes", "hypervisor"]);
  });

  it("reads an old record that still carries optedIn", async () => {
    const { answerRecordSchema: answerSchema } = await import("../src/domain/answer.js");
    const { h } = withNotes();
    const { answer } = await run(h, operator);
    const parsed = answerSchema.parse({
      ...answer,
      sources: { ...answer.sources, optedIn: ["notes"] },
    });
    expect(parsed.sources).toEqual(answer.sources);
  });
});
