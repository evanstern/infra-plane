// Spec 066 D9: the demo model's scripted postmortem draft. Deterministic, seven sections, every
// marker it writes was supplied in the prompt, and the cause carries [inferred].
import { INCIDENT_DRAFT_PROMPT_START } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createDemoLlm, demoPostmortemDraft } from "../src/demo.js";

const USER = [
  'Incident: "Pool example-pool is filling"',
  "Severity: critical",
  "Entities: node:node-a",
  "Declared: 2026-12-11T10:00:00.000Z",
  'Resolution: "Pruned old snapshots."',
  "",
  "Sources:",
  "[S1] kind=event id=e1 at=2026-12-11T10:00:00.000Z",
  "Declared: Pool example-pool is filling",
  "",
  "[S2] kind=alert id=a1 at=2026-12-11T10:01:00.000Z",
  "Pool example-pool is 96 percent full",
  "",
  "[S3] kind=event id=e2 at=2026-12-11T10:30:00.000Z",
  "Resolved: Pruned old snapshots.",
].join("\n");

describe("demoPostmortemDraft", () => {
  it("writes all seven sections, citing only supplied handles, with an inferred cause", () => {
    const out = JSON.parse(demoPostmortemDraft(USER)) as Record<string, string>;
    expect(Object.keys(out)).toEqual([
      "summary",
      "impact",
      "timeline",
      "cause",
      "went-well",
      "what-to-change",
      "follow-ups",
    ]);
    const cited = Object.values(out).flatMap((t) =>
      [...t.matchAll(/\[(S\d+)\]/g)].map((m) => m[1]),
    );
    expect(cited.length).toBeGreaterThan(0);
    for (const h of cited) expect(["S1", "S2", "S3"]).toContain(h);
    expect(out.cause).toContain("[inferred]");
  });

  it("is deterministic", () => {
    expect(demoPostmortemDraft(USER)).toBe(demoPostmortemDraft(USER));
  });

  it("answers the draft system prompt through the model", async () => {
    const llm = createDemoLlm();
    const reply = await llm.complete({
      messages: [
        {
          role: "system",
          content: `${INCIDENT_DRAFT_PROMPT_START} for an infrastructure incident.`,
        },
        { role: "user", content: USER },
      ],
      maxTokens: 3000,
      deadline: new Date(Date.now() + 5000),
    } as never);
    expect(JSON.parse(reply)).toHaveProperty("summary");
  });
});
