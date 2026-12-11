---
id: TASK-97
title: 'App shell and route map: header, top bar, user menu, estate tree'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T19:44:29Z'
updated_date: '2026-12-11T21:07:16Z'
labels:
  - roadmap
  - foundation
  - web
milestone: m-1
dependencies: []
references:
  - docs/design/product/SPEC.md
  - docs/decisions/task-96-product-ia.md
ordinal: 96000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Every page sits in one shell: the header with the top bar links Inbox, Estate, Plans, Timeline and Agents, the user menu, and the estate tree on the Estate pages. The operator lands on the Inbox and every existing address still works.

**Scope.** The header (wordmark, the slot for the command bar, top bar links with counts as text, the slot for the Assistant button, theme, user menu holding Audit, Policy, Secrets, Agent keys, Settings and Sign out); the route map of SPEC section 5.7 with redirects from today's addresses; the estate tree with its drawer and Tree button; the entity page frame (entity header, tabs, the narrow tab menu) around the built VM and backup pages; the bottom tab bar on narrow screens; the responsive rules of SPEC section 5.6. No new data source: the tree and the pages show what the built ports already return.

**Proposal.** Scope comes from docs/design/product/SPEC.md (2026-12-11), written against docs/decisions/task-96-product-ia.md. Write the spec with Spec Kit when its turn comes. Dependencies are proposed, not operator decisions.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The top bar shows Inbox, Estate, Plans, Timeline and Agents, and the user menu holds Audit, Policy, Secrets, Agent keys, Settings and Sign out
- [ ] #2 Every address that works today still resolves, directly or by redirect, and the e2e walk passes
- [ ] #3 The estate tree shows on the Estate and entity pages only, and opens as a drawer from a Tree button when it is hidden
- [ ] #4 At 1600, 1440, 1280, 820 and 390 px no header control overlaps another, and below about 1280 px the top bar links collapse into a menu
- [ ] #5 A count beside a link is plain text and its accessible name says what is counted
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 032 (specs/032-app-shell-route-map). Phases: 1 registries and routes, 2 shell components, 3 e2e, screenshots, check. Planned dispatches: sonnet phase 1; sonnet phases 2-3.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Claimed 2026-12-11 by lane A (product build sweep wave 1). Spec decisions D1-D11 in spec 032. D1: top-bar links appear as their pages land (SPEC 5.4's rule applied to the top bar), so AC #1 is met for the links whose pages exist; Inbox arrives with TASK-98, Timeline with TASK-69, Agents with TASK-54. Q7 settled in D3 (301 redirects, no aliases). D4: tabs register in apps/web/app/lib/entity-tabs.ts plus a nested route (told lane C for TASK-69's Changes tab).

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Phase 1 (T001-T006) by that dispatch; served= from the implementer's report. Tab order follows SPEC 7.2 (Overview, Backups, Snapshots); plan corrected. Backups tab hidden if the backups call fails.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Phases 2-3 (T007-T013) by that dispatch; served= from the implementer's report. After merging main (TASK-90): pnpm check 90/91, only store-postgres (no-Docker baseline). Deviations: tree and pending-plan count load client-side in the shell (no plans port in the server load context); Sign out lives only in the user menu (needs JS); tab list is a nav of links with roving focus, not role=tablist. Known rough edge: Estate's node tables overflow at 390 px (existing Inventory table).
<!-- SECTION:NOTES:END -->
