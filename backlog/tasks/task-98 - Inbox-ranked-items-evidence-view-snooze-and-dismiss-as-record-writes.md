---
id: TASK-98
title: 'Inbox: ranked items, evidence view, snooze and dismiss as record writes'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T19:44:30Z'
updated_date: '2026-12-11T22:36:05Z'
labels:
  - roadmap
  - slice
  - web
milestone: m-1
dependencies:
  - TASK-97
references:
  - docs/design/product/SPEC.md
  - docs/decisions/task-96-product-ia.md
ordinal: 97000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The operator lands on one ranked list of what needs them, one item per decision. Each item shows its evidence with sources and ages, and its next action.

**Scope.** The inbox item record and its kinds as a registry that feature slices add to; the first kinds come from what is built (a pending plan, the backup flags); the three rank groups and the ranking rule of SPEC section 6.3; the evidence view (master-detail on wide screens, a pushed page on narrow); snooze and dismiss with a required reason, written as audited records and undoable; the Quiet panel and the sources-reporting list; the inbox count in the top bar; the inbox reads and record writes that the assistant later registers as capabilities (TASK-90).

**Proposal.** Scope comes from docs/design/product/SPEC.md (2026-12-11), written against docs/decisions/task-96-product-ia.md. Write the spec with Spec Kit when its turn comes. Dependencies are proposed, not operator decisions.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A pending plan and each built backup flag appear as inbox items under the rank group the spec gives them, one item per decision
- [x] #2 Selecting an item shows its evidence rows, each with a source and an age, and its next action
- [x] #3 Snooze and dismiss need a reason, are written to the audit log with the operator as actor, and can be undone
- [x] #4 With nothing selected the Quiet panel lists what was checked and found fine, each line opening its report, and names every source with its last report time
- [x] #5 A new item kind is added by registering it, with no change to the inbox page
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 034 (specs/034-inbox). Phases: 1 core, records, operations, API; 2 Check family and web; 3 e2e, screenshots, check. Planned dispatches: sonnet phase 1; sonnet phases 2-3.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Claimed 2026-12-11 by lane A. Q3 answered by the operator 2026-12-11 (decision card): no escalation, group fixed by kind. Q4 answered 2026-12-11: keep the built pills. Lane C (TASK-66) will register check.down and check.silent kinds via the core kind registry (spec D1) and reuse the Check family (D8).

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Phase 1 (T001-T008) by that dispatch; served= from the implementer's report. No Postgres migration (generic records table). Audit is written once per call at the surface (audited wrapper / invokeOperation), not in the service. Orchestrator call: inbox_snooze, inbox_dismiss and inbox_undo are NOT in the default agent tool set (agents stay read-only on the inbox until profiles, TASK-94, and confirmations, TASK-93, govern record writes); inbox_list and inbox_item are.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Phases 2-3 (T009-T014) plus two fix-ups (inbox wired into operation services after TASK-91; snooze/dismiss/undo out of the default agent tool set as OPERATOR_ONLY_OPERATIONS) by that dispatch; served= from the implementer's report. After merging main (TASK-99, TASK-92 show op): pnpm check 90/91, store-postgres no-Docker baseline. Known copy roughness: since-lines like '6h 0m failed verification'; two sources both named hypervisor (inventory and backups) in Sources reporting.

CI e2e fix (failed-verification locator, gallery 54 states). Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5

Merge of main (TASK-69 timeline). Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

CI e2e fix (timeline sign-in after main merge). Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5

Merge of main (TASK-93 record machinery): inbox writes now declare preview and inverse (snooze/dismiss -> inbox_undo) and stay operator-only. Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The Inbox is the landing page: one ranked list (Cannot wait, This week, When you can; group fixed by kind per Q3) built from a core inbox-kind registry with six kinds over pending plans and backup flags, one item per decision. The evidence view shows rows with source and age, the rank reason, the next action, links, Snooze, Dismiss and Ask about this. Snooze and dismiss need a reason, are inbox-disposition records audited once per call, lapse on expiry or when the facts change, and undo from the Show list. The Quiet panel lists quiet reports and sources reporting with the new Check family. Operations inbox_list/item (read) and snooze/dismiss/undo (record, operator-only for now); API under /api/inbox. Top bar shows Inbox N. Spec 034.
<!-- SECTION:FINAL_SUMMARY:END -->
