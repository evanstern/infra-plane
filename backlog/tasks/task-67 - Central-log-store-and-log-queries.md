---
id: TASK-67
title: Central log store and log queries
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T01:52:32Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-5
dependencies:
  - TASK-45
ordinal: 66000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Logs from all containers and hosts are searchable in one place with retention. Natural-language questions become a query the operator can see and edit before it runs.

**Scope (from the design research feature map):**
- Central log store with retention (E2).
- Log patterns and 'what is new since yesterday' (E3).
- Natural-language log and metric queries, shown and editable (E4).

**Builds on:** inventory (TASK-45), the LLM port, cited Q&A (log lines as cited live state).

**New ports or adapters:** a log-store port and a first adapter (for example VictoriaLogs or Loki).

**Open questions for the spec:**
- Which store and collector.
- Whether infra-plane deploys the store or only reads one.

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Assistant design: the Log-query port is the source for the log display and the count-over-time chart. (Proposed 2026-12-11, docs/design/assistant/capabilities.md.)

Product design (TASK-96): Lives on the Logs tab of node, VM, stack and service pages, and as the Logs report for a query across the estate; the log block's 'Open full size' lands there with the same filter (docs/design/product/SPEC.md sections 7.2, 7.3, 11.11). Uses the built LogStream; no new family.
<!-- SECTION:NOTES:END -->
