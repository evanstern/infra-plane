// T001: lesson and decision record schemas and URNs (spec 072 D3).
import { describe, expect, it } from "vitest";
import { parseId } from "../src/domain/ids.js";
import {
  decisionRecordSchema,
  knowledgeDraftSchema,
  knowledgeRecordSchema,
  knowledgeTypeOfUrn,
  newKnowledgeUrn,
  recordFromDraft,
} from "../src/domain/knowledge.js";

const base = {
  title: "Pin the image tag",
  body: "A floating tag pulled a breaking release. [S1]",
  tags: ["images"],
  sources: [{ ref: "urn:infra-plane:answer:0190c3a0-0000-7000-8000-000000000002" }],
  conversationId: "urn:infra-plane:conversation:0190c3a0-0000-7000-8000-000000000001",
};
const meta = { createdBy: "operator:alice", createdAt: new Date("2026-01-01T00:00:00Z") };

describe("knowledge URNs", () => {
  it("mints lesson and decision URNs that parse back to their type", () => {
    for (const t of ["lesson", "decision"] as const) {
      const urn = newKnowledgeUrn(t);
      expect(urn).toMatch(new RegExp(`^urn:infra-plane:${t}:`));
      expect(parseId(urn)?.type).toBe(t);
      expect(knowledgeTypeOfUrn(urn)).toBe(t);
    }
    expect(
      knowledgeTypeOfUrn("urn:infra-plane:plan:0190c3a0-0000-7000-8000-000000000002"),
    ).toBeNull();
    expect(knowledgeTypeOfUrn("nonsense")).toBeNull();
  });
});

describe("lesson record", () => {
  it("is built from a draft with a version, author and time", () => {
    const id = newKnowledgeUrn("lesson");
    const r = recordFromDraft({ type: "lesson", ...base }, { id, ...meta });
    expect(r).toMatchObject({
      id,
      type: "lesson",
      schema: 1,
      createdBy: "operator:alice",
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    expect(knowledgeRecordSchema.parse(r)).toEqual(r);
  });

  it("refuses a decision URN on a lesson, an empty title, and reserved tags", () => {
    const wrong = newKnowledgeUrn("decision");
    expect(() => recordFromDraft({ type: "lesson", ...base }, { id: wrong, ...meta })).toThrow();
    const id = newKnowledgeUrn("lesson");
    expect(() =>
      recordFromDraft({ type: "lesson", ...base, title: "  " }, { id, ...meta }),
    ).toThrow();
    for (const tag of ["infra-plane:lesson", "urn:infra-plane:x", "two words", "a,b"]) {
      expect(() =>
        recordFromDraft({ type: "lesson", ...base, tags: [tag] }, { id, ...meta }),
      ).toThrow();
    }
  });
});

describe("decision record", () => {
  const draft = {
    type: "decision" as const,
    ...base,
    context: "Two ways to publish the image.",
    options: ["Floating tag", "Pinned digest"],
    choice: "Pinned digest",
    reasons: ["Reproducible", "Reviewable in a diff"],
  };

  it("adds context, options, choice and reasons", () => {
    const id = newKnowledgeUrn("decision");
    const r = recordFromDraft(draft, { id, ...meta });
    expect(decisionRecordSchema.parse(r)).toMatchObject({ choice: "Pinned digest", schema: 1 });
  });

  it("needs a choice, and a draft is told apart by its type", () => {
    expect(knowledgeDraftSchema.safeParse({ ...draft, choice: "" }).success).toBe(false);
    expect(knowledgeDraftSchema.safeParse({ ...base, type: "lesson" }).success).toBe(true);
    expect(knowledgeDraftSchema.safeParse({ ...base, type: "decision" }).success).toBe(false);
  });
});
