# Feature Specification: Incidents and postmortem drafts

**Feature Branch**: `claude/project-thread-moenit` (wave-3 runbook, lane A)

**Created**: 2026-12-12

**Status**: Draft

**Input**: Backlog TASK-70. "Alerts group into incidents with evidence, notes and resolution, and a
postmortem draft is filed as an artifact. Scope: incident objects (F2); postmortem drafts (F3).
Builds on alerts (TASK-68), the timeline (TASK-69), the incident-timeline record type (ADR-0011)."

## Context

Sources, in order of authority: the operator's rules (ports with pluggable adapters; configurable
in the app and/or by config); `docs/design/product/SPEC.md` §6.2 (Inbox kind "open incident"),
§9.1 (incident group on the Timeline), §9.2 (incident page, Acknowledge is a record write, no
list page); the additions proposal §1.2 (Incident family: `open` Siren action solid,
`acknowledged` UserCheck info mid, `resolved` CircleCheck:ring neutral pale) and §4.7 (incident
group); ADR-0009, ADR-0011, ADR-0013, ADR-0022, ADR-0030, ADR-0051; spec 059 (alerts), spec 072
(knowledge store port).

## Operator answers (decision cards, 2026-12-12 07:47Z)

- **Q-A. How an incident starts:** the operator declares it, from an alert group or any Inbox
  item; a critical alert group open over 15 minutes shows a "Declare incident" suggestion.
- **Q-B. Where a postmortem is filed:** the draft is a record in infra-plane; filing sends it to
  Akashic through the knowledge store port (spec 072), so it becomes citable.
- **Q-C. Who drafts:** when an incident is resolved the assistant drafts the postmortem from the
  incident's timeline, evidence and notes, with citations; the operator edits and files it.

## Decisions this spec makes

- **D1. Record.** A new record type `incident`, owned by infra-plane (ADR-0011's incident
  timeline): `{ id, title, severity, status: open|acknowledged|resolved, entities[], members[],
  notes[], plans[], declaredBy, declaredAt, acknowledgedBy?, resolution?, postmortem? }`.
  Members are references: alert group ids, Inbox item ids, Timeline event ids. Every change is a
  new version (compare-and-set) and an audit entry.
- **D2. Declare.** Operator-only record operation `incident_declare` with `{ title, severity,
  from: <inbox item id or alert group id>, entities? }`. The source item's entities become the
  incident's entities and the source becomes its first member. Preview names what will be
  grouped; inverse is `incident_delete` (only while it has no notes and no plans).
- **D3. Suggest.** An `alert.group` Inbox item whose group holds a critical alert open longer
  than `IP_INCIDENT_SUGGEST_AFTER_MINUTES` (default 15) gains a secondary action "Declare
  incident". No incident is ever created without the operator.
- **D4. Membership.** While an incident is open or acknowledged, a new alert group on one of its
  entities joins it as a member automatically, and an audit entry says so. The operator can add
  or remove members (`incident_members_set`). An alert group that is a member no longer shows its
  own `alert.group` Inbox item: the incident's item carries it (SPEC §6.2).
- **D5. Inbox.** Kind `incident.open` under Cannot wait, for open and acknowledged incidents,
  with the Incident pill. Evidence: the member alerts, the grouped events, and the chart of the
  first member that has one. Actions: Acknowledge (primary), Open incident, open a plan.
- **D6. Operations.** Read: `list_incidents` (status, entity, window) and `get_incident`, in the
  default agent tool set. Record, operator-only, each with preview and inverse:
  `incident_declare`, `incident_acknowledge` (optional note), `incident_note_add`,
  `incident_members_set`, `incident_plan_link`, `incident_resolve` (resolution text required),
  `incident_reopen`, `postmortem_edit`, `postmortem_file`. Through the assistant they ask first,
  as every record write does.
- **D7. Page.** `/incidents/:id`: header with the Incident pill, title, severity and entities;
  the evidence; the events as one Timeline group; notes (add); plans opened from it (open a plan
  links back); the resolution; the postmortem draft (edit, file). No list page.
- **D8. Timeline.** Event kind `incident` (declared, acknowledged, note, resolved, reopened,
  postmortem filed) and the incident group row of SPEC §9.1: member events group under it, with
  a link to the incident. Filtering the Timeline by kind `incident` lists all incidents.
- **D9. Postmortem draft.** On resolve, a job drafts a `postmortem` record through the LLM port
  with a fixed prompt from the incident's timeline, evidence, notes and resolution. Every claim
  cites a member event, alert, note or audit entry by id, and is checked by the existing citation
  check (ADR-0010); a sentence with no citation is marked [inferred] (ADR-0050). Sections:
  summary, impact, timeline, cause, what went well, what to change, follow-ups. The fake model
  drafts a deterministic template for tests and the demo. With no LLM configured the draft is
  the same template, filled from the records, with no model prose.
- **D10. Filing.** `postmortem_file` writes the edited draft to the knowledge store named by
  `IP_INCIDENT_KNOWLEDGE_STORE` (default: the one `IP_KNOWLEDGE_STORE` configures) with
  `KnowledgeStorePort.put`, URN `urn:infra-plane:postmortem:<incident id>`, tagged
  `postmortem`, and records the URN on the incident. Inverse: `KnowledgeStorePort.delete`. No
  store configured: the draft stays in infra-plane and Filing says why.
- **D11. States.** The Incident family from the additions proposal, added to the state table
  and gallery.
- **D12. ADR-0045** records incidents as infra-plane records, declare-only creation, and
  postmortems filed through the knowledge store port.

## User Scenarios & Testing

### User Story 1: Declare and work an incident (P1)

A critical alert group has been open 20 minutes; its Inbox item offers "Declare incident". The
operator declares it; the alert group's item disappears and an `incident.open` item appears under
Cannot wait. The operator acknowledges with a note, adds another note, and opens a reboot plan
from the incident page; the plan links back. **Test:** with the fake alerts, each step is visible
on the page, in the Inbox and on the Timeline, and audited.

### User Story 2: Resolve and file a postmortem (P1)

The operator resolves the incident with a resolution. A postmortem draft appears on the page
with cited sections. The operator edits it and files it; the page shows the knowledge store URN.
**Test:** with the fake model and the fake knowledge store, the draft cites member events, and
filing writes one record that `get` returns.

### User Story 3: Declare from any item (P2)

From a `check.down` or `storage.will-fill` item the operator declares an incident; that item
becomes the first member.

### Edge cases

- A new alert on the incident's entity after resolve: it does not join; it is a new alert group.
- Reopen: a resolved incident reopens with its draft kept; filing again replaces the URN's record
  only after a confirm (delete, then put).
- Two incidents on one entity: a new alert group joins the most recently declared open one.
- The LLM fails or times out: the template draft is used and the page says so.
- The knowledge store refuses: the error is named; the draft stays.

## Requirements

- **FR-001** Incidents are records per D1; every change is versioned and audited.
- **FR-002** Only an operator declares, acknowledges, notes, resolves, edits and files (D2, D6).
- **FR-003** The suggestion follows D3 with a configurable threshold.
- **FR-004** Membership and Inbox suppression follow D4; the Inbox item follows D5.
- **FR-005** The incident page and Timeline group follow D7 and D8; there is no list page.
- **FR-006** Postmortem drafts follow D9; filing follows D10.
- **FR-007** Read tools `list_incidents` and `get_incident` join the default agent tool set.
- **FR-008** No secret appears in a draft, record, log or audit entry.

## Success Criteria

- **SC-001** An operator goes from a suggested alert to a declared, acknowledged incident in two
  clicks.
- **SC-002** Every sentence in a model-written draft carries a citation or the [inferred] mark.
- **SC-003** A filed postmortem is returned by the knowledge store by its URN.
- **SC-004** No incident is created or changed by an agent without the operator.

## Assumptions

- No live LLM or Akashic call runs in tests; the fake model and fake knowledge store are used.
- Severity follows the alert severities of spec 059.
