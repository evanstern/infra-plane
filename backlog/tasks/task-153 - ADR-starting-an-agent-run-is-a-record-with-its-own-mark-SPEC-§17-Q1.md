---
id: TASK-153
title: 'ADR: starting an agent run is a record with its own mark (SPEC §17 Q1)'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-13T06:31:59Z'
updated_date: '2026-12-13T06:33:27Z'
labels:
  - assistant
dependencies: []
priority: medium
ordinal: 142000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Operator answered SPEC §17 Q1 on 2026-12-13 by decision card: 'Record with its own mark'. Starting an agent run stays a record-class operation carrying the 'starts a run' mark: one confirm card in chat, audited, undoable where it can be, no plan. The run itself reads and proposes plans; changes stay gated by ADR-0009. A new ADR (0116) settles ADR-0022 item 9's deferral; SPEC §17 Q1 and the §11.7 effect table record the answer.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 ADR-0116 records the class (record) and the mark, extends ADR-0022 item 9 without rewriting it, and is listed in docs/adr/README.md
- [x] #2 docs/design/product/SPEC.md §17 Q1 and the effect table say the answer and cite ADR-0116
- [x] #3 Code comments that call the class open point at ADR-0116; no behaviour change
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Operator answer 2026-12-13 (decision card): Record with its own mark. Code already had effect record + run mark; audit kind change via auditKindOfEffect.
Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
ADR-0116 settles ADR-0022 item 9: starting an agent run is a record-class operation with its own starts-a-run mark; SPEC §17 Q1 and §11.7 updated; comment in investigation.ts cites it. No behaviour change.
<!-- SECTION:FINAL_SUMMARY:END -->
