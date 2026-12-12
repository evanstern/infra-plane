---
id: TASK-61
title: 'Image update inbox: update findings to changelog summary to bump PR'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T07:21:04Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-4
dependencies:
  - TASK-53
  - TASK-98
ordinal: 60000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Image update inbox with changelog summary and bump PR (spec specs/075-image-updates). New read port image-updates with adapters renovate-pr (reads an update bot's open PRs through the forge history port, so a realm with a bot gets no duplicate PRs), registry (OCI tags list against declared units) and fake. One image.update Inbox item per image and candidate (absorbed by a deploy plan's item, SPEC 3.2), model-written changelog summaries linked to their notes, an Updates page, and an operator-only draft bump PR through ForgeChangePort after a confirm card with the diff. Config IP_IMAGE_UPDATES_FILE / IP_IMAGE_UPDATES=fake. Source question put on the W3-OC-1/OC-2 card 2026-12-12; built on the recommended answer (Renovate PRs + registry check).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Phase 1: contracts, port and contract suite, tag comparison
- [ ] #2 Phase 2: fake, renovate-pr and registry adapters
- [ ] #3 Phase 3: service, records, summaries, Inbox kind, job, operations (read and bump), redaction
- [ ] #4 Phase 4: config IP_IMAGE_UPDATES_FILE/IP_IMAGE_UPDATES, wiring, routes, demo
- [ ] #5 Phase 5: Updates page, evidence body, stack section, Open bump PR confirm card
- [ ] #6 Phase 6: e2e and docs per adapter; CI check, e2e, gitleaks and deny-list green
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 075 phases 1-6, dispatched to sonnet implementers.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives in the Updates report and the Inbox. One item per decision: an update with a deploy plan is evidence of the plan's item; an update with no plan is its own item under When you can. There is one inbox, not a separate update inbox (docs/design/product/SPEC.md sections 6.2, 7.3). Carries the Update family; the state is 'held', not 'pinned' (docs/design/design-system/additions-proposal.md section 1.2). Dependency added: TASK-98, because update findings arrive as an item kind of the Inbox.
<!-- SECTION:NOTES:END -->
