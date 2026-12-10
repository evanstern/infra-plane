---
id: TASK-30
title: Decide the chatbot UI stack and the monorepo layout
status: Done
assignee:
  - '@claude'
created_date: '2026-12-10T19:15:39Z'
updated_date: '2026-12-10T19:27:03Z'
labels:
  - architecture
  - web
  - decision
dependencies: []
priority: high
ordinal: 29000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Operator proposal, 2026-12-10: base the chatbot on AI SDK UI and shadcn AI Elements; React Router 8 in SSR mode; shadcn/ui and Tailwind; a Turborepo monorepo with separate apps (api, web, mcp) and shared packages (ui, config, contracts, logic); zod validation throughout; shared error codes. Evaluate the proposal against the code and ADR-0001..0017, record the operator's calls, and write the ADRs. Evaluation: docs/decisions/task-30-chat-stack-and-monorepo.md. No code is restructured in this task; the migration is carded from the accepted ADRs.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 docs/decisions/task-30-chat-stack-and-monorepo.md evaluates each proposed decision against the code and the accepted ADRs
- [x] #2 The operator's call on every open question is recorded in the decision record
- [x] #3 One ADR per accepted decision is in docs/adr, and the index and any superseded ADR's status line are updated
- [x] #4 The migration is carded as sweepable board tasks in dependency order
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-10: evaluation written by the planning session (analysis, no implementation). ADR authoring is dispatched after the operator answers Q1-Q4 in the decision record.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

2026-12-10: served model is the implementer's own report (commit 2e69eee); this cloud host keeps no subagent transcript on disk to read it from. Operator chose 'One process, one image' on the decision card. Reviewer reworded one clause in ADR-0020 (Q3 was a recommendation, not an explicit operator call). Migration carded as TASK-31 to TASK-36. Status stays In Progress until the PR is approved.

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5

2026-12-10: operator instructed 'Merge when green' in the project thread; ADR-0018 to 0021 flipped to Accepted (commit f7ac801). Served model again from the implementer's own report.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Evaluated the operator's chatbot and monorepo proposal against the code and ADR-0001..0017 (docs/decisions/task-30-chat-stack-and-monorepo.md). Operator chose one process, one image. ADR-0018 (AI SDK UI + UI message stream), ADR-0019 (AI Elements patterns), ADR-0020 (Turborepo, apps and packages), ADR-0021 (contracts, zod, error codes) accepted. Migration carded as TASK-31 to TASK-36. No code changed.
<!-- SECTION:FINAL_SUMMARY:END -->
