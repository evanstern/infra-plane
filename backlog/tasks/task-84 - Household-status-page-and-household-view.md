---
id: TASK-84
title: Household status page and household view
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-13T18:01:47Z'
labels:
  - roadmap
  - slice
milestone: m-5
dependencies:
  - TASK-66
  - TASK-71
references:
  - specs/133-household-status-page
  - docs/adr/0126-household-status-page.md
  - docs/household-status.md
ordinal: 83000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** People who are not operators can see whether the services they use are up, and why something is slow, on a private page at /status in a minimal shell with no top bar.

**Scope.** Spec 133, ADR-0126 (operator cards W5-OC-1 open; built on the recommendations; the orchestrator records the answers).
- A household role beside owner, operator and viewer: it may read the status page and nothing else. Same OIDC sign-in; a binding admits the person. Agent keys never hold it. No household members under IP_AUTHZ=legacy.
- Four plain states (Working, Slow, Not working, Unknown) from the Check family's rollup; a reason only from an operator-written status note (280 characters, optional expiry) or the title of an open incident that names the service. Never hosts, addresses, VM ids, check names or error text.
- Services appear only when the catalog entry has household.show; friendly name and description come from the same block.
- Operators set and clear notes on the service page, with PUT and DELETE /api/services/:name/status-note, and with the set_status_note and clear_status_note operations; each is audited as a change.
- Docs: docs/household-status.md, docs/authorization.md. Nothing in this task binds a real person (W5-OC-2).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 ADR-0126 and spec 133 (spec, plan, tasks) exist; the ADR extends ADR-0100 with a household role and records the three decisions and what the page may reveal
- [x] #2 The household role reads the household status page and is refused the estate, Inbox, Timeline, plans, audit, catalog, chat and Settings; it cannot be bound to an agent key; a household-only binding admits at sign-in; under legacy there are no household members
- [x] #3 GET /api/household/status returns each household.show service as Working, Slow, Not working or Unknown from the Check rollup, with a reason only from an active status note or an open incident title, and no internal field (strict schema, leak test over host, address and error data)
- [x] #4 Operators set, replace and clear a status note (280 characters, optional expiry) on the service page, by PUT and DELETE /api/services/:name/status-note, and by set_status_note and clear_status_note; each is audited as a change; household people and agents are refused
- [x] #5 The catalog gains the optional household block {show, name, description}, carried by the file and Akashic adapters and edited in the service form
- [x] #6 /status renders in a minimal shell (app name, signed-in name, sign out) with large rows showing icon and word, the reason, since and updated time; a household-only person on any operator page is sent to /status; operators get a Household status link in the user menu
- [x] #7 docs/household-status.md and docs/authorization.md document the role, adding a member, marking a service, notes, the state mapping and what is never shown
- [x] #8 Unit, authz, API, web and e2e tests cover the above (e2e/household-status.spec.ts), and pnpm check is green
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. ADR-0126, spec 133. 2. Contracts: household-status.ts, household role, catalog household block, /status page, household.note_invalid. 3. Core: authz role (Cedar template role-household, canViewHousehold, householdOnly, mayList), status-note record and service, household status service, set_status_note and clear_status_note. 4. API: GET /api/household/status, status-note routes, authorization middleware. 5. Server: build both services in createApp, demo catalog, person, binding and note. 6. Web: /status, minimal shell, redirect, note control, form block, user menu. 7. Docs and tests.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives at its own address in a minimal shell with no top bar: the services a person uses, up or not, in plain words. It is not part of the operator's shell (docs/design/product/SPEC.md sections 2, 12; open question Q8). Uses the Check family.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5 (e2e fixes: server-side household redirect in root loader, exact Note label)
Local e2e: e2e/household-status.spec.ts 3/3 pass against the native demo stack; pnpm check 352/352.

CI e2e fix (inline, one line, by the orchestrator): e2e/shell.spec.ts user-menu list now includes 'Household status'. shell + household specs 47/47 locally.

2026-12-13 17:43Z Evan answered the three W5-OC-1 cards: Same sign-in, household role; Up, slow or down, plus your notes; Ones you mark for household. All match ADR-0126 and spec 133 as merged (PR 140). W5-OC-2 (real household members in prod) awaits his go-ahead.
<!-- SECTION:NOTES:END -->
