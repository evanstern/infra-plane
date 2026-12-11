---
id: TASK-100
title: 'Command bar: go to, run, and hand a question to the assistant'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T19:44:32Z'
updated_date: '2026-12-11T22:48:04Z'
labels:
  - roadmap
  - web
milestone: m-1
dependencies:
  - TASK-97
references:
  - docs/design/product/SPEC.md
ordinal: 99000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** From any page the operator reaches any entity, report or action by typing. A question typed in the bar goes to the assistant; the bar itself shows no answers.

**Scope.** The field in the header and Ctrl or Cmd+K; three result groups: go to (entities, pages, reports), run (actions, each of which opens a plan or a form and never runs a write itself), and ask (hands the text to the assistant panel, or to the Ask screen until the panel exists); a scope chip naming the current entity when the bar is opened on an entity page; keyboard use throughout. The six reports are listed under Reports so that no report is reachable by one path only.

**Proposal.** Scope comes from docs/design/product/SPEC.md (2026-12-11), written against docs/decisions/task-96-product-ia.md. Write the spec with Spec Kit when its turn comes. Dependencies are proposed, not operator decisions.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Ctrl or Cmd+K opens the bar from any page, and Escape closes it and returns focus to where it was
- [x] #2 Typing a name lists matching entities, pages and reports, and Enter opens the first
- [x] #3 An action chosen in the bar opens its plan or form; nothing is written from the bar
- [x] #4 Text that matches nothing, or ends in a question mark, is handed to the assistant with the current view as context
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/035-command-bar (D1-D7). Phase 1 T001-T002 (lib/commands.ts, lib/command-search.ts + tests), phase 2 T003-T005 (command bar component, header placement, Ctrl/Cmd+K, scope chip, ask hand-off), phase 3 T006-T007 (VM Overview ?run= prompt, e2e/SSR tests). Dispatched to sonnet-implementer.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
T001-T007 done (commits 2fabc28..55332ff). pnpm check 90/91 (store-postgres baseline), web 369 tests. Judgment calls: Radix Dialog added in packages/ui; snapshot Run goes to the Snapshots tab with ?run=snapshot; Run rows shown disabled with the reason when the hypervisor is unreachable or the VM is locked. e2e written, proven in CI.

CI fix: command-bar test pressed Ctrl+K before the VM route's loader mounted the bar; the test now waits for the trigger. Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Command bar (spec 035): header field and Ctrl/Cmd+K dialog (combobox) with Go to (entities, pages, reports, entity tabs), Run (VM actions; navigates to the entity page with ?run=<action>, shows a one-line prompt and focuses the built button, never writes) and Ask (hands the text to the assistant panel via askText, or to the Ask screen). Scope chip on entity pages; word-prefix matching, 8 per group; Escape returns focus. New: lib/commands.ts, lib/command-search.ts, lib/command-sources.ts, components/command-bar/*, packages/ui Dialog. pnpm check 90/91 (store-postgres no-Docker baseline); web tests pass; e2e/command-bar.spec.ts proven in CI.
<!-- SECTION:FINAL_SUMMARY:END -->
