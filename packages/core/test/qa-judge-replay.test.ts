// Spec 068 T004 (D6): replays of judge reply shapes, in invented text. A reply that holds a
// readable verdict parses; only an unreadable one records reason `parse`.
import { describe, expect, it } from "vitest";
import { judgeAnswer } from "../src/app/qa-judge.js";
import {
  buildJudgeMessages,
  JUDGE_SYSTEM_PROMPT,
  parseJudgeVerdict,
} from "../src/app/qa-prompts.js";
import { ANSWER_SCHEMA_VERSION, type AnswerRecord } from "../src/domain/answer.js";
import { createMiniStore } from "./support/mini-store.js";
import { operator } from "./support/qa-harness.js";
import { createStubLlm } from "./support/stub-llm.js";

describe("judge prompt", () => {
  it("asks for exactly one of three words and gives two examples", () => {
    for (const w of ["SUPPORTED", "PARTIAL", "UNSUPPORTED"]) {
      expect(JUDGE_SYSTEM_PROMPT).toContain(w);
    }
    expect(JUDGE_SYSTEM_PROMPT).toMatch(/exactly one word/);
    expect(JUDGE_SYSTEM_PROMPT.match(/^Example \d\./gm)).toHaveLength(2);
    // The user message keeps the shape the demo model reads.
    expect(buildJudgeMessages("c", "e").at(-1)?.content).toBe("Claim:\nc\n\nExcerpt:\ne");
  });
});

describe("parseJudgeVerdict replays", () => {
  it.each([
    // The canonical words, with surrounding punctuation, case and quotes.
    ["SUPPORTED.", "supported"],
    ["Supported!", "supported"],
    ["(unsupported)", "unsupported"],
    ["'UNSUPPORTED'", "unsupported"],
    ["“Supported”", "supported"],
    ["  \n\nsupported\n", "supported"],
    ["> Unsupported", "unsupported"],
    // A label before the word.
    ["Verdict: SUPPORTED", "supported"],
    ["verdict - unsupported", "unsupported"],
    ["**Verdict:** Supported", "supported"],
    ["Answer: UNSUPPORTED.", "unsupported"],
    ["Verdict = supported", "supported"],
    // A JSON object.
    ['{"verdict": "SUPPORTED"}', "supported"],
    ['{"verdict":"unsupported","reason":"the excerpt is about something else"}', "unsupported"],
    ['{"reason": "it matches", "verdict": "Supported"}', "supported"],
    ['```json\n{"verdict": "UNSUPPORTED"}\n```', "unsupported"],
    // A reply cut off inside the object still shows its verdict.
    ['{"verdict": "supported", "reas', "supported"],
    // A trailing explanation.
    ["SUPPORTED. The excerpt says the report goes out every Monday.", "supported"],
    ["Unsupported: the excerpt is about the cache, not the claim.", "unsupported"],
    ["SUPPORTED\n\nExplanation: the dates match.", "supported"],
    // PARTIAL: the excerpt does not carry the whole claim.
    ["PARTIAL", "unsupported"],
    ["Partial - only the first half is stated.", "unsupported"],
    // Unreadable.
    ["", "not-verified"],
    ["   ", "not-verified"],
    ["The excerpt supports the claim.", "not-verified"],
    ["It is SUPPORTED", "not-verified"],
    ["I cannot tell.", "not-verified"],
    ["Yes", "not-verified"],
    ["supportedness", "not-verified"],
    ["UNSUPPORTEDLY", "not-verified"],
    ['{"answer": 42}', "not-verified"],
    ['{"verdict": "maybe"}', "not-verified"],
    ["{}", "not-verified"],
    ["[1, 2, 3]", "not-verified"],
    ["Verdict:", "not-verified"],
  ] as const)("%j gives %s", (reply, want) => {
    expect(parseJudgeVerdict(reply)).toBe(want);
  });
});

const record = (): AnswerRecord => ({
  id: "urn:infra-plane:answer:01900000-0000-7000-8000-000000000042",
  version: 2,
  createdAt: new Date(),
  schema: ANSWER_SCHEMA_VERSION,
  conversationId: "urn:infra-plane:conversation:01900000-0000-7000-8000-000000000042",
  turn: 1,
  actorKey: "operator:https://idp.test|op-1",
  actor: operator,
  question: "q",
  state: "answered",
  sources: { routed: ["docs"], timedOut: [], failed: [], optedIn: [] },
  handles: [1, 2, 3, 4].map((n) => ({
    handle: `S${n}`,
    source: "docs",
    itemId: `i${n}`,
    ref: { locator: `l${n}`, version: "v1", url: null },
    updatedAt: "2026-01-01T00:00:00.000Z",
    kind: "document" as const,
    title: `t${n}`,
    chunkText: `chunk ${n}`,
    carried: false,
  })),
  sentences: [1, 2, 3, 4].map((n) => ({
    index: n - 1,
    text: `Claim ${n} [S${n}].`,
    uncited: false,
    droppedMarkers: 0,
    heading: false,
    provenance: null,
    citations: [
      {
        handle: `S${n}`,
        level1: "pass" as const,
        level2: "n/a" as const,
        level3: "checking" as const,
        level3Reason: null,
      },
    ],
  })),
  cutOff: false,
  budgetSkipped: [],
  retracted: false,
  abstainReason: null,
  level3: "running",
  finishedAt: null,
});

describe("judgeAnswer with replayed replies", () => {
  it("records parse only for the reply with nothing readable", async () => {
    const store = createMiniStore();
    const rec = record();
    store.seed("answer", rec);
    const replies: Record<string, string> = {
      "Claim 1": "Verdict: **SUPPORTED** - the excerpt matches.",
      "Claim 2": '{"verdict": "UNSUPPORTED"}',
      "Claim 3": "PARTIAL",
      "Claim 4": "Well, it depends on how you read the excerpt.",
    };
    const llm = createStubLlm({
      judge: (p) => replies[Object.keys(replies).find((k) => p.includes(k)) as string] as string,
    });
    const out = await judgeAnswer({ store, llm, clock: () => new Date(), deadlineMs: 1000 }, rec);
    const cites = out.sentences.flatMap((s) => s.citations);
    expect(cites.map((c) => c.level3)).toEqual([
      "supported",
      "unsupported",
      "unsupported",
      "not-verified",
    ]);
    expect(cites.map((c) => c.level3Reason)).toEqual([null, null, null, "parse"]);
  });
});
