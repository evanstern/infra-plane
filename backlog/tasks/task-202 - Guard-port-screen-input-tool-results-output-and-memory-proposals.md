---
id: TASK-202
title: 'Guard port: screen input, tool results, output and memory proposals'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T23:29:34Z'
updated_date: '2026-12-17T10:09:18Z'
labels:
  - agent-gateway
  - stage-2
  - guard
dependencies:
  - TASK-201
priority: high
ordinal: 180000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A guard port with check(stage, text, origin, tool) returning pass, flag or block with reasons and spans. Adapters: heuristic, local classifier, LLM judge, fake; chained, worst verdict wins; long text chunked; fail-open or fail-closed per stage. Flags and blocks raise turn taint, which never falls within a turn; tainted writes need full approval.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Tool results are screened after redaction and before the model reads them, in the core loop and the gateway
- [x] #2 Flag and block raise turn taint, shown on the tool part and in the audit
- [x] #3 A tainted turn's plan can't be approved without opening it
- [x] #4 Injection-rate and false-flag rate are reported by the eval harness per adapter
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 173 (specs/173-guard-port). Dispatch sonnet-implementer. Gate, PR, merge on green.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5
Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5
Merged main after TASK-197: guard eval now reuses the task-score wilsonInterval (null for n=0, guard report keeps 0..0).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Guard port (spec 173): GuardPort in core with fake, heuristic, http-classifier and llm-judge adapters, chained by IP_GUARD with worst-verdict, chunking, timeouts and fail modes. Screens chat input, tool results (core loop and gateway tools/call relay, guard.blocked), output and memory proposals. Flag/block raise turn taint, carried on audit rows, tool parts, plans and Cedar context.taint; a tainted plan needs full review before approval. eval:guard reports catch and false-flag rates with Wilson intervals per adapter; Settings shows a Guard row. Docs: guard help page, adapter pages, model-access layer.
<!-- SECTION:FINAL_SUMMARY:END -->
