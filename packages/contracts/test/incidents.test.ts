// Spec 066: the incident and postmortem wire schemas.
import { describe, expect, it } from "vitest";
import {
  incidentDeclareRequestSchema,
  incidentIdSchema,
  incidentMembersSetRequestSchema,
  incidentPlanLinkRequestSchema,
  incidentResolveRequestSchema,
  incidentsQuerySchema,
  POSTMORTEM_SECTIONS,
  postmortemEditRequestSchema,
  postmortemFileRequestSchema,
  postmortemUrnOf,
  timelineKindSchema,
} from "../src/index.js";

const ID = "0197a000-0000-7000-8000-000000000001";

describe("incident ids and URNs", () => {
  it("accepts a UUID and refuses anything else", () => {
    expect(incidentIdSchema.safeParse(ID).success).toBe(true);
    expect(incidentIdSchema.safeParse("incident-1").success).toBe(false);
  });

  it("names the filed postmortem by the incident id", () => {
    expect(postmortemUrnOf(ID)).toBe(`urn:infra-plane:postmortem:${ID}`);
  });
});

describe("requests", () => {
  it("declare needs a title, a severity and a source, and takes nothing extra", () => {
    const ok = { title: "Pool filling", severity: "critical", from: "alert.group:g1" };
    expect(incidentDeclareRequestSchema.safeParse(ok).success).toBe(true);
    expect(incidentDeclareRequestSchema.safeParse({ ...ok, title: " " }).success).toBe(false);
    expect(incidentDeclareRequestSchema.safeParse({ ...ok, extra: 1 }).success).toBe(false);
    expect(incidentDeclareRequestSchema.safeParse({ ...ok, severity: "bad" }).success).toBe(false);
  });

  it("resolve needs a resolution; the version is a positive integer", () => {
    expect(incidentResolveRequestSchema.safeParse({}).success).toBe(false);
    expect(incidentResolveRequestSchema.safeParse({ resolution: "Fixed." }).success).toBe(true);
    expect(
      incidentResolveRequestSchema.safeParse({ resolution: "Fixed.", expectedVersion: 0 }).success,
    ).toBe(false);
  });

  it("members and plan links validate their parts", () => {
    expect(
      incidentMembersSetRequestSchema.safeParse({
        add: [{ kind: "alert-group", id: "g1" }],
      }).success,
    ).toBe(true);
    expect(
      incidentMembersSetRequestSchema.safeParse({ add: [{ kind: "nope", id: "g1" }] }).success,
    ).toBe(false);
    expect(incidentPlanLinkRequestSchema.safeParse({ planId: "p1", unlink: true }).success).toBe(
      true,
    );
  });

  it("list_incidents takes a window such as 7d or 36h and refuses others", () => {
    expect(incidentsQuerySchema.safeParse({ window: "7d" }).success).toBe(true);
    expect(incidentsQuerySchema.safeParse({ window: "36h", status: "open" }).success).toBe(true);
    for (const w of ["0d", "7", "7w", "1000d"]) {
      expect(incidentsQuerySchema.safeParse({ window: w }).success).toBe(false);
    }
  });
});

describe("postmortem", () => {
  it("has the seven sections in order", () => {
    expect([...POSTMORTEM_SECTIONS]).toEqual([
      "summary",
      "impact",
      "timeline",
      "cause",
      "went-well",
      "what-to-change",
      "follow-ups",
    ]);
  });

  it("an edit names known sections only", () => {
    expect(
      postmortemEditRequestSchema.safeParse({ sections: [{ id: "cause", body: "Text." }] }).success,
    ).toBe(true);
    expect(
      postmortemEditRequestSchema.safeParse({ sections: [{ id: "blame", body: "x" }] }).success,
    ).toBe(false);
    expect(postmortemEditRequestSchema.safeParse({ sections: [] }).success).toBe(false);
  });

  it("file takes an optional confirmReplace", () => {
    expect(postmortemFileRequestSchema.safeParse({}).success).toBe(true);
    expect(postmortemFileRequestSchema.safeParse({ confirmReplace: true }).success).toBe(true);
    expect(postmortemFileRequestSchema.safeParse({ confirmReplace: "yes" }).success).toBe(false);
  });
});

describe("timeline", () => {
  it("knows the incident kind", () => {
    expect(timelineKindSchema.safeParse("incident").success).toBe(true);
  });
});
