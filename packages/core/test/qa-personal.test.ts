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

const run = async (
  h: ReturnType<typeof withNotes>["h"],
  actor: Actor,
  personalSources: boolean | undefined,
) => {
  const claim = await h.qa.claim(actor, {
    question: "Where do backups of notes happen nightly?",
    ...(personalSources === undefined ? {} : { personalSources }),
  });
  const sink = collect();
  await h.qa.run(claim, sink.emit);
  await h.qa.idle();
  return readAnswer(h, claim.answer.id);
};

describe("personal sources (spec 071)", () => {
  it("are not searched by default", async () => {
    const { h, notes } = withNotes();
    const a = await run(h, operator, undefined);
    expect(notes.calls.search).toBe(0);
    expect(a.sources.routed).not.toContain("notes");
    expect(a.sources.optedIn).toEqual([]);
  });

  it("are not searched when the flag is false", async () => {
    const { h, notes } = withNotes();
    const a = await run(h, operator, false);
    expect(notes.calls.search).toBe(0);
    expect(a.sources.optedIn).toEqual([]);
  });

  it("are searched for an operator who opts in, and the record names them", async () => {
    const { h, notes } = withNotes();
    const a = await run(h, operator, true);
    expect(notes.calls.search).toBe(1);
    expect(a.sources.routed).toContain("notes");
    expect(a.sources.optedIn).toEqual(["notes"]);
  });

  it("stay excluded for an agent key that sends personalSources true", async () => {
    const { h, notes } = withNotes();
    const a = await run(h, agent, true);
    expect(notes.calls.search).toBe(0);
    expect(a.sources.routed).not.toContain("notes");
    expect(a.sources.optedIn).toEqual([]);
  });

  it("keep the non-personal sources searched either way", async () => {
    const { h } = withNotes();
    const a = await run(h, operator, false);
    expect(a.sources.routed).toEqual(["docs", "hypervisor"]);
  });

  it("read an old record, with no optedIn, as []", async () => {
    const { answerRecordSchema: answerSchema } = await import("../src/domain/answer.js");
    const { h } = withNotes();
    const a = await run(h, operator, undefined);
    const { optedIn: _drop, ...oldSources } = a.sources;
    const parsed = answerSchema.parse({ ...a, sources: oldSources });
    expect(parsed.sources.optedIn).toEqual([]);
  });
});
