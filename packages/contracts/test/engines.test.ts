// Spec 082 D4: the engine contracts. A response has no URL, token, header or secret field, and
// a schema that forbids extra keys would refuse one.
import { describe, expect, it } from "vitest";
import {
  assistContextSchemas,
  CAPABILITY_STATES,
  ENGINE_CAPABILITY_IDS,
  ENGINE_NAME_RESERVED,
  ENGINE_STATES,
  engineDetailSchema,
  engineListSchema,
  engineSummarySchema,
  RESERVED_ENGINE_NAMES,
} from "../src/index.js";

const summary = {
  name: "notes",
  adapter: "source-mcp",
  personal: true,
  kind: "document",
  state: "reachable",
  lastSearch: { outcome: "ok", at: "2026-12-12T10:00:00.000Z", ms: 120 },
  versions: "as-indexed",
  citations: { count: 4, answersCiting: 2, answers: 10 },
  needsYou: 0,
} as const;

describe("engine contracts", () => {
  it("parses a list row, a list and a detail", () => {
    expect(engineSummarySchema.parse(summary)).toEqual(summary);
    expect(engineListSchema.parse({ engines: [summary], adapters: 1 }).adapters).toBe(1);
    const detail = engineDetailSchema.parse({
      engine: summary,
      capabilities: [{ id: "search", state: "reported", sentence: "Searched." }],
      latency: { medianMs: 100, p95Ms: 200, searches: 3 },
      lastAnsweredAt: null,
      runsOn: null,
    });
    expect(detail.capabilities[0]?.id).toBe("search");
  });

  it("allows no latency before any search, and no last search", () => {
    const row = { ...summary, lastSearch: null, state: "not-searched" };
    expect(engineSummarySchema.parse(row).lastSearch).toBeNull();
    expect(
      engineDetailSchema.safeParse({
        engine: row,
        capabilities: [],
        latency: { medianMs: null, p95Ms: null, searches: 0 },
        lastAnsweredAt: null,
        runsOn: null,
      }).success,
    ).toBe(true);
  });

  it("has no field that could hold a URL, a token or a header", () => {
    const keys = (schema: { shape: Record<string, unknown> }) => Object.keys(schema.shape);
    const all = [
      ...keys(engineSummarySchema),
      ...keys(engineDetailSchema),
      ...keys(engineSummarySchema.shape.citations),
      ...keys(engineDetailSchema.shape.latency),
    ].join(" ");
    expect(all).not.toMatch(/url|token|header|secret|endpoint|password/i);
  });

  it("names the state and capability vocabularies the pills use", () => {
    expect(ENGINE_STATES).toEqual(["reachable", "slow", "unreachable", "not-searched"]);
    expect(CAPABILITY_STATES).toEqual(["reported", "in-part", "not-reported", "unknown"]);
    expect(ENGINE_CAPABILITY_IDS).toEqual(["search", "fetch", "versions"]);
  });

  it("reserves `new`, with a shared error code", () => {
    expect(RESERVED_ENGINE_NAMES).toContain("new");
    expect(ENGINE_NAME_RESERVED).toBe("engine-name-reserved");
  });

  it("gives the engine assist profiles strict, id-only contexts", () => {
    expect(assistContextSchemas["estate.engines"].safeParse({}).success).toBe(true);
    expect(assistContextSchemas["estate.engines"].safeParse({ engine: "x" }).success).toBe(false);
    expect(assistContextSchemas["estate.engine"].safeParse({ engine: "notes" }).success).toBe(true);
    expect(assistContextSchemas["estate.engine"].safeParse({}).success).toBe(false);
    expect(
      assistContextSchemas["estate.engine"].safeParse({ engine: "notes", url: "x" }).success,
    ).toBe(false);
  });
});
