---

number: 0045
title: Incidents are infra-plane records, declared by an operator, with postmortems filed through the knowledge store port
date: 2026-12-12
status: Accepted
tags: [architecture, incidents, records, knowledge, citations]
---

# ADR-0045: Incidents are infra-plane records, declared by an operator, with postmortems filed through the knowledge store port

## Context

Alert grouping (ADR-0030, spec 059) collapses a burst of alerts into groups, but an operator who
is working a failure needs one place that holds the groups, the checks, the notes, the plans and
what was done, and afterwards a written account that can be kept. ADR-0011 already names an
incident timeline among the records infra-plane owns. Two risks shape the design: a system that
declares incidents on its own will declare noise, and a postmortem written by a model is only
useful if every claim in it can be traced to something that happened (ADR-0010, ADR-0050).

## Decision

1. **An incident is a record.** Record type `incident`, owned by infra-plane, versioned with
   compare-and-set, and audited on every change. It holds its members as references (alert group
   ids, Inbox item ids, Timeline event ids), never copies. The store has no delete, so a deleted
   incident is a tombstone.
2. **Only an operator declares.** `incident_declare` is operator only. The system may suggest one
   (an "Declare incident" action on an `alert.group` item whose critical alert has been open longer
   than `IP_INCIDENT_SUGGEST_AFTER_MINUTES`) and may add a new alert group on an incident's entity
   to that open incident as a member, with an audit entry. It never creates or resolves one.
3. **Every write is a record operation.** Declare, acknowledge, note, members, plan link, resolve,
   reopen, delete and the postmortem edit, file and unfile are operator-only `record` operations
   with a preview and an inverse (ADR-0022). Agents get the two reads, `list_incidents` and
   `get_incident`.
4. **One Inbox item and one Timeline group.** Kind `incident.open` carries an incident that is open
   or acknowledged; its member alert groups lose their own `alert.group` item. Timeline events of
   kind `incident` mark the lifecycle, and member events are grouped under the incident.
5. **The postmortem is drafted from records, with citations.** When an incident is resolved a job
   drafts a `postmortem` from the incident's events, member alerts, notes and audit entries,
   through the LLM port, with a fixed prompt. Each claim cites a numbered source; the existing
   citation check validates the markers, and a sentence the model concludes itself is marked
   `[inferred]`. With no model, or when the model fails or answers unreadably, the draft is a
   template filled from the same records, with no model prose, and the view says why.
6. **Filing goes through the knowledge store port.** `postmortem_file` writes the edited draft with
   `KnowledgeStorePort.put` under `urn:infra-plane:postmortem:<incident id>` and records the URN
   on the incident. The store is `IP_INCIDENT_KNOWLEDGE_STORE`, else the one `IP_KNOWLEDGE_STORE`
   configures. With none, the draft stays in infra-plane and filing says why. Replacing a filed
   postmortem needs an explicit confirmation. The knowledge domain gains a third record type,
   `postmortem`, which has no conversation and carries the incident id instead.
7. **The incident id is a UUIDv7**, so the postmortem URN parses like every other knowledge URN.

## Consequences

- An operator is never surprised by an incident they did not open, and a noisy alert source cannot
  fill the board with them.
- An incident can be reopened and the draft is kept, so edits to it are not lost; a new draft is
  made only when none exists.
- A postmortem in the knowledge store is a lesson-like record other conversations can cite, and
  deleting it from the store is a supported inverse.
- Each knowledge adapter must accept the `postmortem` type in its capabilities; one that does not
  is reported as unable to file.
- The incident service needs only the record store, so reading incidents works in every
  deployment; filing and drafting depend on the knowledge store and the LLM port.

## References

- ADR-0010 (citations), ADR-0011 (record ownership), ADR-0022 (operations), ADR-0030 (alert
  intake), ADR-0050 (sentence provenance), ADR-0051 (knowledge capture).
- `specs/066-incidents/spec.md`; `docs/incidents.md`.
