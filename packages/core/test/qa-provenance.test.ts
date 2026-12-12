// Spec 069 T004: provenance on release and after level 3, the two markers, and the prompt rules.
import { describe, expect, it } from "vitest";
import { SYSTEM_PROMPT } from "../src/app/qa-prompts.js";
import { answerView } from "../src/app/qa-review.js";
import { parseAnswerRecord } from "../src/domain/answer.js";
import { ask, makeQa, readAnswer } from "./support/qa-harness.js";
import { createStubSource } from "./support/stub-source.js";

/** Handles by kind, read from the labelled sources in the prompt. */
const handlesOf = (messages: readonly { content: string }[]) => {
  const user = messages.at(-1)?.content ?? "";
  const of = (kind: string) =>
    [...user.matchAll(new RegExp(`\\[(S\\d+)\\] kind=${kind}`, "g"))].map((m) => m[1] as string);
  return { doc: of("document")[0] as string, live: of("live")[0] as string };
};

const mixed = (answer: (h: { doc: string; live: string }) => string[], judge?: () => string) =>
  makeQa(
    {
      answer: (m) => answer(handlesOf(m)),
      ...(judge ? { judge } : {}),
    },
    {
      sources: [
        createStubSource({
          name: "docs",
          items: [{ id: "runbook", title: "Runbook", content: "Backups run nightly at 02:00." }],
          hitIds: ["runbook"],
        }),
        createStubSource({
          name: "hypervisor",
          kind: "live",
          items: [{ id: "inventory", title: "Inventory", content: "Backups run weekly now." }],
          hitIds: ["inventory"],
        }),
      ],
    },
  );

describe("sentence provenance", () => {
  it("sets provenance on release from handle kinds, and keeps it after level 3", async () => {
    const h = mixed((x) => [
      `Backups run nightly [${x.doc}]. `,
      `They run weekly now [${x.live}]. `,
      `So a restore is likely recent [${x.doc}] [inferred]. `,
      "A bare claim.",
    ]);
    const { events, level3, claim } = await ask(h, "when do backups run");
    const sent = events.flatMap((e) => (e.type === "sentence" ? [e.data] : []));
    expect(sent.map((s) => s.provenance)).toEqual(["documented", "observed", "inferred", null]);
    expect(sent[2]?.text).not.toContain("[inferred]");
    expect(sent[3]?.uncited).toBe(true);
    const final = await level3;
    expect(final.sentences.map((s) => s.provenance)).toEqual([
      "documented",
      "observed",
      "inferred",
      null,
    ]);
    expect((await readAnswer(h, claim.answer.id)).sentences[1]?.provenance).toBe("observed");
    expect(answerView(final).sentences.map((s) => s.provenance)).toEqual([
      "documented",
      "observed",
      "inferred",
      null,
    ]);
  });

  it("recomputes when level 3 rules the live citation unsupported", async () => {
    const h = mixed(
      (x) => [`They run weekly now [${x.live}] and nightly [${x.doc}].`],
      () => "UNSUPPORTED",
    );
    const { events, level3 } = await ask(h, "when do backups run");
    const first = events.find((e) => e.type === "sentence");
    expect(first?.type === "sentence" && first.data.provenance).toBe("observed");
    const final = await level3;
    expect(final.sentences[0]?.provenance).toBeNull();
  });

  it("stores a disagreement with its live side, cites both handles and strips the marker", async () => {
    const h = mixed((x) => [
      `The runbook says nightly, the system says weekly [${x.doc} differs ${x.live}].`,
    ]);
    const { events, level3 } = await ask(h, "when do backups run");
    const s = events.flatMap((e) => (e.type === "sentence" ? [e.data] : []))[0];
    const hs = handlesOf(h.llm.calls.find((c) => c.purpose === "answer")?.messages ?? []);
    expect(s?.disagreement).toEqual({ a: hs.doc, b: hs.live, live: hs.live });
    expect(s?.provenance).toBe("observed");
    expect(s?.text).not.toContain("differs");
    expect(s?.citations.map((c) => c.handle).sort()).toEqual([hs.doc, hs.live].sort());
    const final = await level3;
    expect(final.sentences[0]?.disagreement?.live).toBe(hs.live);
    expect(answerView(final).sentences[0]?.disagreement).toEqual(s?.disagreement);
  });

  it("drops a disagreement marker naming an unsupplied handle and counts it", async () => {
    const h = mixed((x) => [`Two views differ [${x.doc} differs S9].`]);
    const { events } = await ask(h, "when do backups run");
    const s = events.flatMap((e) => (e.type === "sentence" ? [e.data] : []))[0];
    expect(s?.disagreement).toBeUndefined();
    expect(s?.text).not.toContain("differs");
    expect(s?.uncited).toBe(true);
    expect(s?.provenance).toBeNull();
    const rec = await readAnswer(h, events[0]?.type === "turn" ? events[0].data.answerId : "");
    expect(rec.sentences[0]?.droppedMarkers).toBe(1);
  });

  it("reads a record written before spec 069 as no provenance", async () => {
    const h = makeQa({ answer: () => ["Backups run nightly [S1]."] });
    const { claim, level3 } = await ask(h, "when do backups run");
    await level3;
    const rec = await readAnswer(h, claim.answer.id);
    const old = {
      ...rec,
      sentences: rec.sentences.map(({ provenance: _p, disagreement: _d, ...rest }) => rest),
    };
    const parsed = parseAnswerRecord(old);
    expect(parsed.sentences[0]?.provenance).toBeNull();
    expect(parsed.sentences[0]?.disagreement).toBeUndefined();
    expect(answerView(parsed).sentences[0]?.provenance).toBeNull();
  });
});

describe("the answering prompt", () => {
  it("states the disagreement and inference rules and keeps the abstain rule", () => {
    expect(SYSTEM_PROMPT).toContain("[S2 differs S5]");
    expect(SYSTEM_PROMPT).toContain("[inferred]");
    expect(SYSTEM_PROMPT).toContain("follow the live source");
    expect(SYSTEM_PROMPT).toContain(
      "5. When no supplied source supports an answer, reply with the single line NO_SUPPORTED_ANSWER and nothing else.",
    );
  });
});
