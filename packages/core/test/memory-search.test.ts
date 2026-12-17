// Memory search terms and ranking (spec 179 D2): stopwords and short terms never match.
import type { MemoryNote } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { memoryTerms, rankMemory } from "../src/domain/memory.js";

const note = (id: string, over: Partial<MemoryNote> = {}): MemoryNote => ({
  id,
  state: "accepted",
  title: "Backup share",
  body: "The backup share is mounted read-only on purpose",
  tags: [],
  createdAt: "2026-12-11T10:00:00.000Z",
  acceptedAt: "2026-12-11T10:00:00.000Z",
  expiresAt: null,
  version: 1,
  provenance: {
    proposer: { kind: "assistant", id: "assistant" },
    auditSeqs: [],
    tainted: false,
    verdicts: [],
  },
  ...over,
});

describe("memoryTerms", () => {
  it("drops stopwords, terms under three characters and repeats", () => {
    expect(memoryTerms("What is the warranty on the coffee machine? Is it ok")).toEqual([
      "warranty",
      "coffee",
      "machine",
    ]);
  });

  it("a query of only stopwords has no terms", () => {
    expect(memoryTerms("What is the, on of to?")).toEqual([]);
  });
});

describe("rankMemory", () => {
  const a = note("01HZ0000000000000000000001");

  it("a stopword-only query returns nothing", () => {
    expect(rankMemory([a], "What is the warranty on the", 5)).toEqual([]);
    expect(rankMemory([a], "what is the on of it", 5)).toEqual([]);
  });

  it("an unrelated question does not match a note about a read-only share", () => {
    expect(rankMemory([a], "What is the warranty on the coffee machine?", 5)).toEqual([]);
  });

  it("ranks by meaningful terms matched, then recency", () => {
    const one = note("01HZ0000000000000000000002", { title: "Share", body: "mounted" });
    const both = note("01HZ0000000000000000000003", {
      acceptedAt: "2026-12-01T10:00:00.000Z",
    });
    const newer = note("01HZ0000000000000000000004", {
      acceptedAt: "2026-12-12T10:00:00.000Z",
    });
    const ids = rankMemory([one, both, newer], "backup share mounted", 5).map((n) => n.id);
    expect(ids).toEqual([newer.id, both.id, one.id]);
  });
});
