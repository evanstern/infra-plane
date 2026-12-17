---
id: TASK-202
title: 'Guard port: screen input, tool results, output and memory proposals'
status: To Do
assignee: []
created_date: '2026-12-16T23:29:34Z'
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
- [ ] #1 Tool results are screened after redaction and before the model reads them, in the core loop and the gateway
- [ ] #2 Flag and block raise turn taint, shown on the tool part and in the audit
- [ ] #3 A tainted turn's plan can't be approved without opening it
- [ ] #4 Injection-rate and false-flag rate are reported by the eval harness per adapter
<!-- AC:END -->
