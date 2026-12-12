import { describe, expect, it } from "vitest";
import {
  answerRecordSchema,
  citationEntrySchema,
  conversationRecordSchema,
  handleNumber,
  isHandle,
  sentenceEntrySchema,
  truncateQuestion,
} from "../src/domain/answer.js";

const actor = { kind: "agent", keyId: "k1" } as const;

const answer = () => ({
  id: "urn:infra-plane:answer:00000000-0000-7000-8000-000000000001",
  version: 1,
  createdAt: new Date(),
  schema: 1 as const,
  conversationId: "urn:infra-plane:conversation:00000000-0000-7000-8000-000000000002",
  turn: 1,
  actorKey: "agent:k1",
  actor,
  question: "What is the backup schedule?",
  state: "streaming" as const,
  sources: { routed: ["docs"], timedOut: [], failed: [] },
  handles: [],
  sentences: [],
  retracted: false,
  abstainReason: null,
  level3: "pending" as const,
  finishedAt: null,
});

describe("answer schemas", () => {
  it("accepts a fresh streaming answer", () => {
    expect(answerRecordSchema.safeParse(answer()).success).toBe(true);
  });
  it("reads a record written before FR-033 as not cut off", () => {
    const parsed = answerRecordSchema.parse(answer());
    expect(parsed.cutOff).toBe(false);
  });
  it("rejects an unknown state, a turn of 0 and a wrong schema version", () => {
    expect(answerRecordSchema.safeParse({ ...answer(), state: "done" }).success).toBe(false);
    expect(answerRecordSchema.safeParse({ ...answer(), turn: 0 }).success).toBe(false);
    expect(answerRecordSchema.safeParse({ ...answer(), schema: 2 }).success).toBe(false);
  });
  it("accepts a full sentence with citations and a handle entry", () => {
    const a = {
      ...answer(),
      state: "answered" as const,
      level3: "running" as const,
      handles: [
        {
          handle: "S1",
          source: "docs",
          itemId: "a",
          ref: { locator: "repo:x/y#L1-L2", version: "abc", url: null },
          updatedAt: "2026-01-01T00:00:00.000Z",
          kind: "document" as const,
          title: "T",
          chunkText: "text",
          carried: false,
        },
      ],
      sentences: [
        {
          index: 0,
          text: "Backups run nightly [S1].",
          uncited: false,
          droppedMarkers: 0,
          citations: [
            {
              handle: "S1",
              level1: "pass" as const,
              level2: "n/a" as const,
              level3: "checking" as const,
              level3Reason: null,
            },
          ],
        },
      ],
    };
    expect(answerRecordSchema.safeParse(a).success).toBe(true);
  });
  it("defaults a missing level3Reason to null and rejects an unknown one", () => {
    const c = { handle: "S1", level1: "pass", level2: "n/a", level3: "not-verified" };
    expect(citationEntrySchema.parse(c).level3Reason).toBeNull();
    expect(citationEntrySchema.safeParse({ ...c, level3Reason: "parse" }).success).toBe(true);
    expect(citationEntrySchema.safeParse({ ...c, level3Reason: "nope" }).success).toBe(false);
  });
  it("validates a conversation record and caps firstQuestion at 200", () => {
    const c = {
      id: "urn:infra-plane:conversation:00000000-0000-7000-8000-000000000002",
      version: 1,
      createdAt: new Date(),
      actorKey: "agent:k1",
      actor,
      lastTurn: 0,
      lastHandle: 0,
      runningAnswerId: null,
      firstQuestion: "q",
      lastTurnAt: "2026-01-01T00:00:00.000Z",
    };
    expect(conversationRecordSchema.safeParse(c).success).toBe(true);
    expect(
      conversationRecordSchema.safeParse({ ...c, firstQuestion: "x".repeat(201) }).success,
    ).toBe(false);
    expect(truncateQuestion("x".repeat(300))).toHaveLength(200);
  });
  it("handle helpers", () => {
    expect(isHandle("S1")).toBe(true);
    expect(isHandle("S0")).toBe(false);
    expect(isHandle("s1")).toBe(false);
    expect(handleNumber("S12")).toBe(12);
  });
});

describe("sentence entries (spec 069)", () => {
  it("reads a record from before provenance with null provenance and no disagreement", () => {
    const old = {
      index: 0,
      text: "Restores take ten minutes [S1].",
      uncited: false,
      droppedMarkers: 0,
      citations: [],
    };
    const parsed = sentenceEntrySchema.parse(old);
    expect(parsed.provenance).toBeNull();
    expect(parsed.disagreement).toBeUndefined();
  });
  it("accepts provenance and a disagreement and refuses an unknown value", () => {
    const base = { index: 0, text: "x", uncited: false, droppedMarkers: 0, citations: [] };
    const ok = sentenceEntrySchema.parse({
      ...base,
      provenance: "observed",
      disagreement: { a: "S1", b: "S2", live: "S2" },
    });
    expect(ok.disagreement).toEqual({ a: "S1", b: "S2", live: "S2" });
    expect(sentenceEntrySchema.safeParse({ ...base, provenance: "guess" }).success).toBe(false);
  });
});
