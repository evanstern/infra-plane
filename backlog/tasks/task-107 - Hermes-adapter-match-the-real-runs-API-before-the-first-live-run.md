---
id: TASK-107
title: 'Hermes adapter: match the real runs API before the first live run'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-12T02:34:00Z'
updated_date: '2026-12-12T02:35:00Z'
labels:
  - agents
dependencies: []
priority: high
ordinal: 105000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found 2026-12-12 by reading the Hermes Agent source (v0.23.4 installed, v1.0.2 stable) before the first live run. The adapter was built from documentation and guessed the payload fields. Four faults: plan proposals are never seen, a resumed run loses its history, events are lost when Hermes drops its stream after five minutes, and tool rows have no summary. Spec: specs/060-hermes-real-api
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A plan_change call made with a runtime's key puts that runtime's open run in input-required without any help from the event stream
- [ ] #2 Resume sends session_id and not previous_response_id
- [ ] #3 Events after a resume are kept when the earlier stream is gone
- [ ] #4 Tool rows show the preview text Hermes sends
- [ ] #5 docs/deploy.md names the two ways to run the main channel and that each merge reaches a pull-timer deployment
- [ ] #6 Spec phase: Phase 1: Core
- [ ] #7 Spec phase: Phase 2: Adapter
- [ ] #8 Spec phase: Phase 3: Docs and gates
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Spec: specs/060-hermes-real-api
<!-- SECTION:NOTES:END -->
