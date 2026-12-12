// Spec 054 T003: overviews through the LLM port, with citations and the no-model path.
import { describe, expect, it } from "vitest";
import { gatherDigest, numberSections } from "../src/app/reports/digest.js";
import {
  keepCitedSentences,
  NOTE_MODEL_FAILED,
  NOTE_NO_MODEL,
  summarizeSections,
} from "../src/app/reports/summarize.js";
import { fakeSources, fullWorld } from "./support/digest-fakes.js";
import { createStubLlm } from "./support/stub-llm.js";

const period = {
  start: "2026-12-07T00:00:00.000Z",
  end: "2026-12-14T00:00:00.000Z",
  timeZone: "UTC",
};
const clock = () => new Date("2026-12-14T07:00:00Z");

const sections = async () => numberSections(await gatherDigest(fakeSources(fullWorld()), period));

/** The first handle of the facts listed in a prompt. */
const firstHandle = (prompt: string): string => /\[(S\d+)\]/.exec(prompt)?.[1] ?? "S0";

describe("summarizeSections", () => {
  it("writes a cited overview for every section that has facts (SC1)", async () => {
    const llm = createStubLlm({
      judge: (prompt) => `Something happened this week. [${firstHandle(prompt)}]`,
    });
    const secs = await sections();
    const res = await summarizeSections(secs, "week", { llm, modelName: "model-a", clock });
    expect(res.model).toBe("model-a");
    expect(res.note).toBeNull();
    expect(res.sections).toHaveLength(5);
    for (const s of res.sections) {
      expect(s.overview).toHaveLength(1);
      const handles = new Set(s.facts.map((f) => f.handle));
      for (const sentence of s.overview) {
        expect(sentence.text).toBe("Something happened this week.");
        expect(sentence.citations.length).toBeGreaterThan(0);
        for (const c of sentence.citations) expect(handles.has(c)).toBe(true);
      }
    }
    // The facts list is the full record and is untouched.
    expect(res.sections.map((s) => s.facts)).toEqual(secs.map((s) => s.facts));
  });

  it("drops uncited sentences and markers of another section", async () => {
    const secs = await sections();
    const other = secs[1]?.facts[0]?.handle ?? "S99";
    const llm = createStubLlm({
      judge: (prompt) =>
        `Cited claim. [${firstHandle(prompt)}] Uncited claim. Wrong section. [${other}] Fake marker. [S999]`,
    });
    const res = await summarizeSections([secs[0] as never], "week", { llm, modelName: "m", clock });
    const first = res.sections[0];
    // The first section is "changed"; `other` belongs to "failed", so only the first claim stays.
    expect(first?.overview.map((o) => o.text)).toEqual(["Cited claim."]);
    expect(res.note).toContain("3 overview sentence(s)");
  });

  it("drops a sentence whose quote appears in none of its cited facts", () => {
    const section = {
      id: "changed",
      title: "Changed",
      omitted: 0,
      moreLink: null,
      overview: [],
      facts: [
        {
          handle: "S1",
          sourceId: "x",
          text: "Snapshot of vm-example-01",
          at: null,
          entity: null,
          link: null,
        },
      ],
    } as never;
    const r = keepCitedSentences(
      'It said "a snapshot of the whole fleet" today. [S1] A snapshot happened. [S1]',
      section,
    );
    expect(r.kept.map((k) => k.text)).toEqual(["A snapshot happened."]);
    expect(r.dropped).toBe(1);
  });

  it("writes no overviews and a note when no provider is configured", async () => {
    const secs = await sections();
    const res = await summarizeSections(secs, "week", { llm: null, modelName: null, clock });
    expect(res.model).toBeNull();
    expect(res.note).toBe(NOTE_NO_MODEL);
    expect(res.sections.every((s) => s.overview.length === 0)).toBe(true);
    expect(res.sections.map((s) => s.facts)).toEqual(secs.map((s) => s.facts));
  });

  it("writes no overviews and a note when the model fails part way", async () => {
    let calls = 0;
    const llm = createStubLlm({
      judge: (prompt) => {
        calls += 1;
        if (calls === 3) throw new Error("boom");
        return `Fine. [${firstHandle(prompt)}]`;
      },
    });
    const res = await summarizeSections(await sections(), "week", { llm, modelName: "m", clock });
    expect(res.note).toBe(NOTE_MODEL_FAILED);
    expect(res.model).toBeNull();
    expect(res.sections.every((s) => s.overview.length === 0)).toBe(true);
  });

  it("treats the model's refusal as no overview, and says so", async () => {
    const llm = createStubLlm({ judge: () => "NO_SUPPORTED_ANSWER" });
    const res = await summarizeSections(await sections(), "week", { llm, modelName: "m", clock });
    expect(res.model).toBeNull();
    expect(res.note).toContain("no overview");
  });

  it("does not call the model for an empty section", async () => {
    const llm = createStubLlm({ judge: (prompt) => `Ok. [${firstHandle(prompt)}]` });
    const w = fullWorld();
    w.checks = [];
    const secs = numberSections(await gatherDigest(fakeSources(w), period));
    const res = await summarizeSections(secs, "week", { llm, modelName: "m", clock });
    expect(llm.calls).toHaveLength(4);
    expect(res.sections.find((s) => s.id === "health")?.overview).toEqual([]);
  });
});
