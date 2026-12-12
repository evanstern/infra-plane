// Spec 066 T001: the Timeline kind `incident` and the incident group data (D8).
import { describe, expect, it } from "vitest";
import { createTimelineService } from "../src/app/timeline.js";
import { createAlertEventSource } from "../src/app/timeline-alerts.js";
import { createIncidentEventSource, createIncidentGrouper } from "../src/app/timeline-incidents.js";
import { declareFromDisk, MIN, operator, setupIncidents } from "./support/incidents.js";

const timelineOf = (s: ReturnType<typeof setupIncidents>) =>
  createTimelineService({
    sources: [createIncidentEventSource(s.store), createAlertEventSource(s.store)],
    decorate: createIncidentGrouper(s.store),
  });

describe("incident events", () => {
  it("maps declared, acknowledged, note, resolved and reopened to kind incident", async () => {
    const s = setupIncidents({ llm: null, startDraft: () => undefined });
    const { view } = await declareFromDisk(s);
    s.advance(MIN);
    await s.incidents.acknowledge(operator, view.id);
    await s.incidents.addNote(operator, view.id, { text: "Looking at the logs" });
    await s.incidents.resolve(operator, view.id, { resolution: "Rotated" });
    await s.incidents.reopen(operator, view.id);
    const page = await timelineOf(s).list({ kind: "incident" });
    expect(page.events.map((e) => e.summary.split(":")[0])).toEqual(
      expect.arrayContaining([
        "Incident declared",
        "Incident acknowledged",
        "Incident Disk full",
        "Incident resolved",
        "Incident reopened",
      ]),
    );
    for (const e of page.events) {
      expect(e).toMatchObject({
        kind: "incident",
        source: "incidents",
        entity: "vm:101",
        link: `/incidents/${view.id}`,
        incident: { id: view.id, title: "Disk full", link: `/incidents/${view.id}` },
      });
      expect(e.summary.length).toBeLessThanOrEqual(160);
    }
  });

  it("filtering by kind incident lists the incidents; other kinds skip the source", async () => {
    const s = setupIncidents({ llm: null });
    await declareFromDisk(s, "One");
    const only = await timelineOf(s).list({ kind: "alert.fired" });
    expect(only.events.every((e) => e.kind === "alert.fired")).toBe(true);
    const all = await timelineOf(s).list({ kind: "incident" });
    expect(all.events).toHaveLength(1);
  });
});

describe("incident group data", () => {
  it("marks the events of a member alert group with the incident, and leaves other events alone", async () => {
    const s = setupIncidents({ llm: null });
    const { view } = await declareFromDisk(s);
    await s.post([{ id: "other", name: "Other", severity: "info", entity: "node:node-z" }]);
    const page = await timelineOf(s).list({});
    const fired = page.events.filter((e) => e.kind === "alert.fired");
    const grouped = fired.find((e) => e.summary.includes("Disk almost full"));
    const loose = fired.find((e) => e.summary.includes("Other"));
    expect(grouped?.incident).toEqual({
      id: view.id,
      title: "Disk full",
      link: `/incidents/${view.id}`,
    });
    expect(loose?.incident).toBeUndefined();
  });

  it("the incident view carries its events as one group, newest first", async () => {
    const s = setupIncidents({ llm: null });
    const { view } = await declareFromDisk(s);
    s.advance(MIN);
    const next = await s.incidents.addNote(operator, view.id, { text: "x" });
    const kinds = next.view.events.map((e) => e.kind);
    expect(kinds).toContain("incident");
    expect(kinds).toContain("alert.fired");
    expect(next.view.events.every((e) => e.incident?.id === view.id)).toBe(true);
    const times = next.view.events.map((e) => e.at);
    expect([...times].sort().reverse()).toEqual(times);
  });

  it("a timeline-event member groups that event by id", async () => {
    const s = setupIncidents({ llm: null });
    const { view } = await declareFromDisk(s);
    await s.incidents.setMembers(operator, view.id, {
      add: [{ kind: "timeline-event", id: "alert:uptime:disk-full:1:fired" }],
    });
    const grouper = createIncidentGrouper(s.store);
    const out = await grouper([
      {
        id: "alert:uptime:disk-full:1:fired",
        at: "2026-12-11T10:00:00.000Z",
        kind: "alert.fired",
        actor: { kind: "system" },
        via: null,
        summary: "x",
        entity: null,
        outcome: null,
        link: null,
        source: "alerts",
      },
    ]);
    expect(out[0]?.incident?.id).toBe(view.id);
  });
});
