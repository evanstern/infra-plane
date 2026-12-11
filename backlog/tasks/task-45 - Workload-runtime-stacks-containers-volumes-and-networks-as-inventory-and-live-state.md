---
id: TASK-45
title: >-
  Workload runtime: stacks, containers, volumes and networks as inventory and
  live state
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T23:07:02Z'
labels:
  - roadmap
  - slice
  - foundation
milestone: m-1
dependencies: []
ordinal: 44000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Inventory reaches below the VM: each host's stacks, workloads, volumes and networks, with on-demand logs and gated restart and stop. The same adapter is a live-state source for Q&A.

**Scope (spec 044, specs/044-workload-runtime):** a runtime-neutral workload-runtime port (ADR-0026), a Docker adapter over the Engine API through a read-limited relay per host, a fake adapter; runtime inventory service; workload.restart and workload.stop as plan actions through the built gate (split into action families, VM behaviour unchanged); HTTP routes and log follow; MCP reads; live Q&A source; Stack page, estate tree stack level and Logs tab in TASK-97's frame; relay doc.

**Operator decisions (2026-12-11, OC-4):** option A, a read-limited socket-proxy relay per Docker host. Rule for the whole product: never assume Docker; Docker, Podman and bare metal (systemd) are separate adapters of one port. Running actions against a real host needs the operator's go-ahead.

**Settled:** not merged into backup proof (TASK-39 is done).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Phase 1: ADR-0026, wire schemas, plan actions, registry codes, port types, contract suite
- [x] #2 Phase 2: fake and Docker adapters pass the contract suite (Docker against a fixture server only)
- [x] #3 Phase 3: runtime inventory service, gate action families with VM tests unchanged, workload family, live Q&A source
- [x] #4 Phase 4: config and wiring, HTTP routes with log follow, MCP tools, relay doc
- [x] #5 Phase 5: estate tree stack level, Stack page with plan-making actions, Logs tab (after TASK-97)
- [x] #6 Phase 6: e2e, timeline words and entity keys, docs; CI check, e2e, gitleaks and deny-list green
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec set at specs/044-workload-runtime (orchestrator-authored per the runbook). One sonnet-implementer per phase. Built on a local branch while TASK-69's PR waits for TASK-97; restarted onto the lane push branch after TASK-69 merges. Phase 5 waits for TASK-97.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Assistant design: Container port reads register as capabilities with table and log displays. (Proposed 2026-12-11, docs/design/assistant/capabilities.md.)

Product design (TASK-96): Lives in the estate tree (stack level), on the Stack page with containers, volumes and networks as rows, and on the Logs tab; container actions are entity-header actions that make a plan (docs/design/product/SPEC.md sections 4, 5.5, 7.2, 14.3). Uses the entity frame from TASK-97. No new family required here.

Spec: specs/044-workload-runtime
OC-4 answered 2026-12-11 by the operator in the lane C thread: option A (relay), with the runtime-neutral rule.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(phases 1-2 grouped, orchestrator's call: the port contract with its adapters. served= from the implementer's report; the subagent transcript is not readable on this host. Deviations D1-D11. Orchestrator: dotted runtime.* codes accepted per contract; placement (vmid) comes from the hosts file in phase 4; the 'without' capability toggle stays test-only, not in the hosts file.)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(phase 3, T009-T013; served= from the implementer's report. Gate refactor T010 committed alone with all 528 existing core tests untouched and passing. Deviations D12-D20.)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(phase 4, T014-T017; served= from the implementer's report. Deviations D21-D27. Orchestrator: no runtime control port for pnpm dev; an unknown stack stays the generic not-found.)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(merge of origin/main after TASK-97, phase 5 T018-T020; served= from the implementer's report. Deviations D28-D34.)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(phase 6 T021, T023 plus orchestrator review fixes: fixed-width LogStream time, tree rows on one line, relay doc states ALLOW_RESTARTS also permits kill (verified against the upstream README) and sets EVENTS to 0; served= from the implementer's report. T022 waits for TASK-69 on main.)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(merge of origin/main after TASK-69/92/99, stack view handles and Changes tab, T022; served= from the implementer's report. Deviations D37-D39.)
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(D39 fix: workload plan audit entries carry the stack; served= from the implementer's report.)

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5
CI e2e fix D40 (699e3d9): single-workload stacks show actions in the header only.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Merged origin/main (TASK-98 Inbox, spec 040) in 74cb76a; made plan display, plan-pending inbox kind and plan block workload-aware.

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5
e2e audit assertion fix (8bc1e72): asserts the plan_change audit row of proxy-edge-1. Main merge with TASK-100 (0cf88b2) resolved by the orchestrator: conflict-marker resolution only (keep both).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Workload runtime (spec 044). Runtime-neutral workload-runtime port (ADR-0026: the operator's rule that nothing assumes Docker), a Docker adapter over the Engine API through a read-limited socket-proxy relay per host (OC-4, operator's pick), and a fake adapter, both passing one contract suite. Runtime inventory service; the gate split into action families (VM behaviour unchanged, every existing gate test untouched) with workload.restart and workload.stop plans (drift on id/image, stop destructive); live Q&A source; HTTP routes with log follow over SSE; registry read operations list_runtime_hosts, get_stack, get_workload_logs; plan_change takes workload actions. Web: stack level in the estate tree, Stack page with Overview, Changes and Logs tabs, Restart/Stop that make a plan. docs/runtime-relay.md (notes ALLOW_RESTARTS also permits kill). e2e/runtime.spec.ts. Deviations D1-D39 in specs/044-workload-runtime/deviations.md. No real host was contacted. CI: check, e2e, gitleaks and deny-list green before merge.
<!-- SECTION:FINAL_SUMMARY:END -->
