import { describe, expect, it } from "vitest";
import {
  agentReportSchema,
  DIGEST_SECTION_IDS,
  digestJobInputSchema,
  REPORT_SCHEMA_VERSION,
  reportSentenceSchema,
  writeReportRequestSchema,
} from "../src/index.js";

const at = "2026-12-11T10:00:00.000Z";

const section = (id: (typeof DIGEST_SECTION_IDS)[number]) => ({
  id,
  title: id,
  facts: [
    {
      handle: "S1",
      sourceId: "plan:1",
      text: "A plan was applied",
      at,
      entity: null,
      link: "/plans/1",
    },
  ],
  omitted: 0,
  moreLink: null,
  overview: [{ text: "One plan was applied.", citations: ["S1"] }],
});

describe("agent report contracts", () => {
  it("parses a weekly digest with five sections", () => {
    const report = {
      id: "urn:infra-plane:agent-report:1",
      kind: "weekly-digest",
      schemaVersion: REPORT_SCHEMA_VERSION,
      period: { start: at, end: at, timeZone: "UTC" },
      sections: DIGEST_SECTION_IDS.map(section),
      model: null,
      note: "Overviews were skipped: no model is configured.",
      createdBy: { kind: "system" },
      createdAt: at,
      version: 1,
    };
    expect(agentReportSchema.safeParse(report).success).toBe(true);
  });

  it("refuses an overview sentence with no citation", () => {
    expect(reportSentenceSchema.safeParse({ text: "x", citations: [] }).success).toBe(false);
  });

  it("refuses unknown sections and fields in requests", () => {
    expect(writeReportRequestSchema.safeParse({ sections: ["nope"] }).success).toBe(false);
    expect(writeReportRequestSchema.safeParse({ extra: 1 }).success).toBe(false);
    expect(digestJobInputSchema.safeParse({ periodStart: "yesterday" }).success).toBe(false);
    expect(digestJobInputSchema.safeParse({}).success).toBe(true);
  });
});
