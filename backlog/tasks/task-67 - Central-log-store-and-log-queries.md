---
id: TASK-67
title: Central log store and log queries
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T05:15:34Z'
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

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Log-query port with a fake and the operator's first adapter; read-only, retention is the store's
- [x] #2 Logs report queries across the estate with count over time; Logs tabs read the store (node, VM, stack, service) with the runtime kept as live mode
- [x] #3 New since yesterday lists new and rising patterns
- [x] #4 Natural-language questions draft an editable query shown with its native text; nothing runs until Run
- [x] #5 Read operations serve agents and the assistant; log lines are cited and untrusted
- [x] #6 Open questions Q-A and Q-B answered by the operator
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 061 (specs/061-log-store). Phases: 1 ADR-0033, contracts, port, logs-fake, logs-victoria; 2 core (mapping, service, patterns, draft, operations, Q&A); 3 server, API, web, e2e, docs. One sonnet-implementer per phase. Q-A (store) and Q-B (deploy or read) asked by decision card 2026-12-12; building on recommended answers (VictoriaLogs; read only).
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Assistant design: the Log-query port is the source for the log display and the count-over-time chart. (Proposed 2026-12-11, docs/design/assistant/capabilities.md.)

Product design (TASK-96): Lives on the Logs tab of node, VM, stack and service pages, and as the Logs report for a query across the estate; the log block's 'Open full size' lands there with the same filter (docs/design/product/SPEC.md sections 7.2, 7.3, 11.11). Uses the built LogStream; no new family.

Operator answers 2026-12-12: Q-A = Loki (first adapter; VictoriaLogs, built before the answer, stays as a second adapter); Q-B = only read. Spec amended; D4 settled as grouped selectors (OR of AND-groups).
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(phase 1, T001-T005; served= from the implementer's report)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(T005a, T005b, phase 2 T006-T010; served= from the implementer's report)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(phase 3, T011-T015; served= from the implementer's report)
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(review fixes: ADR-0033 Loki first, stale-results notice after Draft, counts chart; served= from the implementer's report)

Merged origin/main (alerts, drift, drills, dependencies) as a union; logs demo control port moved to 9506 (9503 alerts; 9504 and 9505 reserved for storage and mount). pnpm check green except store-postgres#test (no Docker). e2e logs, gallery, alerts specs pass against a native demo stack.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Central log store: log-query port with fake, Loki and VictoriaLogs adapters (read-only), Logs report with counts and native query, New since yesterday patterns, drafted queries shown before Run, Logs tabs on the store, assistant and agent operations with cited untrusted lines. ADR-0033, spec 061. Up to date with main; demo control port 9506.
<!-- SECTION:FINAL_SUMMARY:END -->
