---
id: TASK-97
title: 'App shell and route map: header, top bar, user menu, estate tree'
status: To Do
assignee: []
created_date: '2026-12-11T19:44:29Z'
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
