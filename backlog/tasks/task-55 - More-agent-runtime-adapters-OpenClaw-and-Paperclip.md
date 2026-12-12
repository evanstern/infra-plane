---
id: TASK-55
title: 'More agent-runtime adapters: OpenClaw and Paperclip'
status: Done
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T13:12:15Z'
labels:
  - roadmap
  - slice
milestone: m-3
dependencies:
  - TASK-54
ordinal: 54000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The same agent tasks run on other runtimes with no core change. Spec 079, ADR-0072: a Paperclip adapter (REST, polled: a run is an issue) and an OpenClaw adapter (gateway WebSocket, buffered stream), each with a fixture server and the shared contract suite; IP_AGENT_RUNTIME selects one; Settings shows capabilities and a Check; the run page shows the runtime and the Paperclip issue URL. Wire names are assumptions until a live run (fields.ts headers, docs/agent-runtimes.md).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 FR-1 Both adapters pass the shared agent-runtime contract suite against their fixtures
- [x] #2 FR-2 No change to AgentRuntimePort or to core's agent-run service
- [x] #3 FR-3 Secrets are read from env vars only and never logged or shown
- [x] #4 FR-4 The e2e runs Check a VM on the Paperclip fixture end to end
- [x] #5 FR-5 docs/agent-runtimes.md documents both adapters and their assumptions
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
See specs/079-more-agent-runtimes/plan.md and tasks.md (T001-T010).
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): No new screen. Each runtime is a row in Settings under agent runtimes; runs look the same on any runtime (docs/design/product/SPEC.md sections 10, 14.4). No design-system additions.

Spec 079 (specs/079-more-agent-runtimes). Evan 2026-12-12 09:53Z: Paperclip first, then OpenClaw (both in this card per its scope). ADR-0072.

Evidence: contract and unit tests pass for both adapters; pnpm check green except store-postgres (needs Docker); full e2e on native demo stack 200 passed, 2 skipped (fake runtime); e2e/paperclip.spec.ts 2 passed on a Paperclip stack from a fresh db. Deviations: specs/079-more-agent-runtimes/deviations.md.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Paperclip and OpenClaw adapters behind the unchanged AgentRuntimePort, with fixtures, contract tests, IP_AGENT_RUNTIME wiring, Settings capabilities and Check, run page runtime and issue URL, Paperclip e2e, docs/agent-runtimes.md and ADR-0072. Live runs need the operator's go-ahead.
<!-- SECTION:FINAL_SUMMARY:END -->
