---
id: TASK-69
title: Unified change timeline
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T22:14:40Z'
labels:
  - roadmap
  - slice
milestone: m-5
dependencies: []
ordinal: 68000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** One timeline answers 'what changed before it broke?': one newest-first list of change events, read in place from the sources that exist (no copied records, ADR-0011), at /timeline and as the Changes tab of every entity page.

**Scope (spec 043, specs/043-unified-timeline):** event kinds that exist today (plan proposed, approved, rejected; change applied with outcome; backup runs; restore proofs; agent keys), from two sources (audit log, backup service); filters by window, entity, kind and actor in the address; cursor paging; unreachable sources named; GET /api/timeline; MCP read tool list_timeline; the timeline row (additions §4.7); the Changes tab on TASK-97's entity frame. Later slices add kinds (container actions, deploys, alerts, commits, board changes).

**Settled open question:** which sources ship first: the kinds that exist (SPEC §9.1); see research R2.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Phase 1 contracts and store: timeline schemas, two registry codes, record-store where 'any of' in both stores with contract cases
- [x] #2 Phase 2 core: merge and cursor, audit and backup event sources, timeline service with unreachable sources
- [x] #3 Phase 3: GET /api/timeline and MCP list_timeline, audited as reads
- [x] #4 Phase 4: /timeline page with the timeline row, filters in the address, paging, Clear, empty and error states
- [x] #5 Phase 5: Changes tab on the VM and node pages in TASK-97's entity frame
- [x] #6 Phase 6: e2e/timeline.spec.ts and docs; CI check, e2e, gitleaks and deny-list green
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec set at specs/043-unified-timeline (orchestrator-authored per the wave-1 runbook). Dispatch: one sonnet-implementer per phase; orchestrator's call: phases 1 and 2 grouped (contracts and the core they feed), phases 5 and 6 grouped. Phase 5 waits for TASK-97 (lane A) to merge.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives at /timeline, and as the Changes tab of every entity (the same list, filtered). Rows the assistant caused carry the operator's tag with 'via assistant' (docs/design/product/SPEC.md sections 9.1, 11.15). Carries the timeline row (docs/design/design-system/additions-proposal.md section 4.7); the timeline display block (phase 3) is designed here.

Spec: specs/043-unified-timeline

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(phases 1-2, T001-T013; served= from the implementer's report, the subagent transcript is not readable on this host. Deviations in specs/043-unified-timeline/deviations.md: thinner summaries, EventSource returns {events, unreachable}.)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(phase 3, T014-T017; served= from the implementer's report. Deviations D4-D6.)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(phase 4, T018-T020; served= from the implementer's report. Deviations D7-D10. No shell edit: lane A adds the Timeline top-bar link in TASK-97 and a tab registration point for the Changes tab.)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(merge of origin/main after TASK-90, list_timeline as a registry operation (D11), deny-list-safe fixtures, fixed-width row time; served= from the implementer's report.)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(merge of origin/main after TASK-97, phases 5-6 grouped, T021-T024; served= from the implementer's report. Deviations D12-D14. Changes-tab screenshots not taken (no dev stack running); the tab reuses the /timeline list screenshotted in phase 4.)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(e2e fix: loadTimeline exported from a route module was split out of the client chunk in the production build; moved to lib/timeline-load.ts with a guard test (D15); shell e2e updated for the Changes tab. served= from the implementer's report.)

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5
(merge of origin/main after TASK-92: mechanical conflict resolution, haiku tier as a narrow mechanical slice; served= from the implementer's report.)

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5
(view handles for the assistant panel after TASK-99 merged; served= from the implementer's report.)
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Unified change timeline (spec 043). One newest-first list of change events read in place from the audit log and the backup service (no copied records, ADR-0011): plans proposed, approved and rejected; changes applied with outcome; backup runs; restore proofs; agent keys. Record-store where 'any of' in both stores. GET /api/timeline and the registry read operation list_timeline (TASK-90 merged first). /timeline page with the timeline row, filters in the address, paging, Clear, unreachable-source notice; Changes tab on VM and node pages in TASK-97's frame; Timeline in the top bar; view handles for the assistant panel. e2e/timeline.spec.ts. Deviations D1-D15 in specs/043-unified-timeline/deviations.md. CI: check, e2e, gitleaks and deny-list green on the merge commit before merge.
<!-- SECTION:FINAL_SUMMARY:END -->
