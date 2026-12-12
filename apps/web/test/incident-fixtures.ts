// Fixtures for the incident screens (spec 066): an incident view and a postmortem view built to the
// contract schemas, so the real client parses them. Not a test file itself.
import {
  type IncidentView,
  POSTMORTEM_SECTION_TITLES,
  POSTMORTEM_SECTIONS,
  type PostmortemView,
} from "@infra-plane/contracts";

export const INCIDENT_ID = "01930000-0000-7000-8000-000000000001";
export const OPERATOR = {
  kind: "operator" as const,
  subject: "demo-operator",
  issuer: "https://issuer.example.internal",
};

export const incidentFixture = (over: Partial<IncidentView> = {}): IncidentView => ({
  id: INCIDENT_ID,
  title: "demo-web is down",
  severity: "critical",
  status: "open",
  entities: ["vm:101"],
  declaredAt: "2026-12-12T08:00:00.000Z",
  declaredBy: OPERATOR,
  acknowledgedAt: null,
  resolvedAt: null,
  memberCount: 1,
  noteCount: 0,
  link: `/incidents/${INCIDENT_ID}`,
  postmortem: null,
  version: 1,
  members: [
    {
      kind: "alert-group",
      id: "group-1",
      addedAt: "2026-12-12T08:00:00.000Z",
      addedBy: OPERATOR,
      auto: false,
      label: "http-down on vm:101",
      link: "/inbox/alert.group%3Agroup-1",
    },
  ],
  notes: [],
  plans: [],
  acknowledgedBy: null,
  resolution: null,
  evidence: [
    {
      fact: "HttpDown (critical, firing): seen 3 times",
      source: "alerts: sender-example",
      at: "2026-12-12T07:40:00.000Z",
    },
  ],
  events: [
    {
      id: "incident:e1",
      at: "2026-12-12T08:00:00.000Z",
      kind: "incident",
      actor: OPERATOR,
      via: null,
      summary: "Incident declared: demo-web is down",
      entity: "vm:101",
      outcome: null,
      link: `/incidents/${INCIDENT_ID}`,
      source: "incidents",
    },
  ],
  hasDraft: false,
  ...over,
});

export const postmortemFixture = (over: Partial<PostmortemView> = {}): PostmortemView => ({
  incidentId: INCIDENT_ID,
  version: 1,
  status: "draft",
  origin: "template",
  fallback: "no-model",
  note: "No model is configured, so this draft is a template filled from the records.",
  draftedAt: "2026-12-12T09:00:00.000Z",
  editedAt: null,
  sources: [
    {
      handle: "S1",
      kind: "event",
      ref: "incident:e1",
      at: "2026-12-12T08:00:00.000Z",
      label: "Incident declared",
    },
  ],
  sections: POSTMORTEM_SECTIONS.map((id) => ({
    id,
    title: POSTMORTEM_SECTION_TITLES[id],
    body: id === "summary" ? "demo-web was down for an hour. [S1]" : `${id} text [inferred]`,
    sentences:
      id === "summary"
        ? [{ text: "demo-web was down for an hour.", handles: ["S1"], inferred: false }]
        : [{ text: `${id} text`, handles: [], inferred: true }],
  })),
  filed: null,
  filing: { available: true, reason: null, store: "knowledge-example" },
  ...over,
});
