---
id: TASK-111
title: 'Hermes adapter: match the real runs API before the first live run'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T02:54:00Z'
updated_date: '2026-12-12T02:54:00Z'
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
- [x] #1 A plan_change call made with a runtime's key puts that runtime's open run in input-required without any help from the event stream
- [x] #2 Resume sends session_id and not previous_response_id
- [x] #3 Events after a resume are kept when the earlier stream is gone
- [x] #4 Tool rows show the preview text Hermes sends
- [x] #5 docs/deploy.md names the two ways to run the main channel and that each merge reaches a pull-timer deployment
- [x] #6 Spec phase: Phase 1: Core
- [x] #7 Spec phase: Phase 2: Adapter
- [x] #8 Spec phase: Phase 3: Docs and gates
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Spec: specs/060-hermes-real-api

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Verified 2026-12-12: pnpm check 167 of 167 tasks pass; deny-list clean. The built adapter ran against a real Hermes v1.0.2 container with a stand-in model and MCP server: submit, events and resume worked, and the resumed run saw both user turns. The recordPlan path is covered by core tests only; the joint live session is its first run against a real agent.

Advisor: phase=unscheduled-approach served=claude-fable-5-2 outcome=adopted

Advisor: phase=unscheduled-completion served=claude-fable-5-2 outcome=adopted
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
All spec 060 tasks complete. The Hermes adapter matches the real runs API: plan proposals put a run on hold from the plan record, resume keeps the conversation, event cursors survive a resume, and tool rows use the preview text. The first run against a production agent is the joint live session.
<!-- SECTION:FINAL_SUMMARY:END -->
