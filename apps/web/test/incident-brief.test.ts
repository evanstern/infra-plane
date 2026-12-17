// TASK-194 T001: the incident brief's sentence and the merge of notes into What happened.
import type { IncidentView, TimelineEventView } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { incidentBrief, planWaits, whatHappened } from "../app/lib/incidents";
import { incidentFixture, OPERATOR } from "./incident-fixtures";

const NOW = Date.parse("2026-12-12T08:30:00.000Z");
const ack = (over: Partial<IncidentView> = {}) =>
  incidentFixture({
    status: "acknowledged",
    acknowledgedAt: "2026-12-12T08:20:00.000Z",
    acknowledgedBy: { ...OPERATOR, name: "Sam" },
    ...over,
  });

describe("incidentBrief", () => {
  it("open, not acknowledged", () => {
    const b = incidentBrief(incidentFixture(), [], NOW);
    expect(b.sentence).toBe("Declared 30m ago by demo-operator; nobody has picked it up.");
  });

  it("acknowledged, with and without a plan waiting for approval", () => {
    expect(incidentBrief(ack(), [], NOW).sentence).toBe("Sam is on it since 10m ago.");
    expect(incidentBrief(ack(), [{ planId: "p1", status: "pending" }], NOW).sentence).toBe(
      "Sam is on it since 10m ago. A plan to fix it waits for you.",
    );
    expect(incidentBrief(ack(), [{ planId: "p1", status: "applied" }], NOW).sentence).toBe(
      "Sam is on it since 10m ago.",
    );
  });

  it("resolved, with the first sentence of the resolution, and with a filed postmortem", () => {
    const resolved = incidentFixture({
      status: "resolved",
      resolvedAt: "2026-12-12T08:10:00.000Z",
      resolution: {
        text: "Restarted the proxy. Then checked the logs.",
        by: OPERATOR,
        at: "2026-12-12T08:10:00.000Z",
      },
    });
    expect(incidentBrief(resolved, [], NOW).sentence).toBe(
      "Resolved 20m ago by demo-operator: Restarted the proxy.",
    );
    const filed = {
      ...resolved,
      postmortem: {
        urn: "urn:example:pm",
        store: "s",
        filedAt: "2026-12-12T08:20:00.000Z",
        filedBy: OPERATOR,
      },
    };
    expect(incidentBrief(filed, [], NOW).sentence).toBe(
      "Resolved 20m ago. The postmortem is filed.",
    );
  });

  it("names three entities and counts the rest; Now is the newest evidence row", () => {
    const b = incidentBrief(
      incidentFixture({
        entities: ["vm:1", "vm:2", "vm:3", "vm:4", "vm:5"],
        evidence: [
          { fact: "old", source: "a", at: "2026-12-12T07:00:00.000Z" },
          { fact: "new", source: "b", at: "2026-12-12T08:00:00.000Z" },
        ],
      }),
      [],
      NOW,
    );
    expect(b.touches).toEqual(["vm:1", "vm:2", "vm:3"]);
    expect(b.moreTouches).toBe(2);
    expect(b.now).toEqual({ fact: "new", source: "b" });
    expect(b.since.relative).toBe("30m ago");
    expect(incidentBrief(incidentFixture({ evidence: [] }), [], NOW).now).toBeNull();
  });

  it("a plan waits when pending or approved", () => {
    expect(planWaits("pending")).toBe(true);
    expect(planWaits("approved")).toBe(true);
    expect(planWaits("applied")).toBe(false);
    expect(planWaits("rejected")).toBe(false);
  });
});

const ev = (id: string, at: string, summary: string): TimelineEventView => ({
  id,
  at,
  kind: "incident",
  actor: OPERATOR,
  via: null,
  summary,
  entity: null,
  outcome: null,
  link: null,
  source: "incidents",
});

describe("whatHappened", () => {
  it("orders oldest first, puts a note after an event at the same time, and shows a note once", () => {
    const events = [
      ev("incident:e3", "2026-12-12T08:10:00.000Z", "Incident demo-web is down: Restarting nginx"),
      ev("incident:e2", "2026-12-12T08:10:00.000Z", "Incident acknowledged: demo-web is down"),
      ev("incident:e1", "2026-12-12T08:00:00.000Z", "Incident declared: demo-web is down"),
    ];
    const notes = [
      { id: "n1", at: "2026-12-12T08:10:00.000Z", by: OPERATOR, text: "Restarting nginx" },
    ];
    const out = whatHappened(events, notes);
    expect(out.map((e) => e.id)).toEqual(["incident:e1", "incident:e2", "note:n1"]);
    expect(out.filter((e) => e.summary.includes("Restarting nginx"))).toHaveLength(1);
    expect(out[2]?.summary).toBe("Note: Restarting nginx");
  });

  it("keeps a note whose event is not in the view", () => {
    const out = whatHappened(
      [],
      [{ id: "n1", at: "2026-12-12T08:10:00.000Z", by: OPERATOR, text: "Hello" }],
    );
    expect(out.map((e) => e.id)).toEqual(["note:n1"]);
  });
});
