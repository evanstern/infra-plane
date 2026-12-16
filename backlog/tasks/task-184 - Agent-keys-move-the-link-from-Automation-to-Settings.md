---
id: TASK-184
title: 'Agent keys: move the link from Automation to Settings'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-16T05:44:48Z'
updated_date: '2026-12-16T16:54:57Z'
labels:
  - declutter
dependencies: []
ordinal: 162000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Agent keys sit with the rest of access in Settings (Q4). The Settings pages are designed in phase 6 of the declutter pass; until that build lands, a link stays at the foot of the Automation page. Decision: docs/decisions/task-158-declutter-automation.md. Mock-up: docs/design/declutter/phase-3/round-1/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Agent keys are reached from Settings
- [ ] #2 The Automation page head no longer carries the link
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-16: the Settings decision (docs/decisions/task-158-declutter-settings.md) makes agent keys a section under the Access tab, built by TASK-192. Close this card with TASK-192 unless the link is wanted sooner.

Built by TASK-192 (spec 163, D7).
<!-- SECTION:NOTES:END -->
