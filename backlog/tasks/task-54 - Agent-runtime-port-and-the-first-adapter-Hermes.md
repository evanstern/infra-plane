---
id: TASK-54
title: Agent-runtime port and the first adapter (Hermes)
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T00:21:27Z'
labels:
  - placeholder
  - roadmap
  - slice
  - foundation
milestone: m-3
dependencies: []
ordinal: 53000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** infra-plane can hand a task to an agent runtime, follow its events, and pause it in input-required when it produces a plan. The task resumes after the operator approves.

**Scope (from the design research feature map):**
- The port operations submit, get, events, cancel, resume and capabilities, in A2A task states (ADR-0008).
- Per-runtime MCP key provisioned at adapter install; every tool call audited by key.
- Plan pauses the task; approval resumes it (ADR-0009).

**Builds on:** ADR-0008, ADR-0009, the MCP server and agent keys from slice 1.

**New ports or adapters:** the agent-runtime port, a Hermes adapter and a fake runtime.

**Open questions for the spec:**
- The first user-visible agent task this slice ships with, so it is a full slice (ADR-0004).

**Readiness:** buildable on APIs that exist today.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A run started from a VM page is followed through its A2A states on the Agents and run pages
- [x] #2 A plan_change by the agent pauses the run in input-required with an inbox item; approval resumes it
- [x] #3 Runtimes are configured in Settings with a key issued once; none is assumed
- [x] #4 The Hermes adapter maps statuses, events, idempotency and resume, proven on fixtures
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/052-agent-runtime (spec, plan, tasks). Phase 1 port, fake, run service, API; phase 2 Hermes adapter on fixtures; phase 3 web and UI. Open questions (first adapter, first agent task) asked by decision card 2026-12-11; draft follows the recommended answers (Hermes; Check this VM).
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Assistant design: start after TASK-90, so runtimes are provisioned with tool sets from the registry. (Proposed 2026-12-11, docs/design/assistant/capabilities.md.)

Product design (TASK-96): Lives on the Agents page (runs list) and the run page; a run waiting for input is an inbox item under This week; runtimes are listed in Settings (docs/design/product/SPEC.md sections 6.2, 10, 14.4). Carries the Run family (docs/design/design-system/additions-proposal.md section 1.2).

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 1 (T001-T006) done: 7de175c..43b9f7e. pnpm check green except store-postgres (Docker). Port, scripted fake runtime (packages/agent-runtime-fake), runtimes and run services, follower (plan decisions polled via gate.getPlan), inbox kind run.waiting, /api/agents/* routes, IP_AGENT_RUNTIME=fake in the demo stack. New error code agent.run_finished (409). Extra route POST /api/agents/runtimes/:id/revoke for US3.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 2 (T007) done: 6ff4359. packages/agent-runtime-hermes over fixtures (49 tests); stateless chain ref <id>~<id>; SSE read to end per poll with a 1.5 s window; assumed SSE field names in src/fields.ts; resume continues a completed Hermes run with previous_response_id. Review finding for phase 3: releaseHold drops the hold on a resume Conflict even when the runtime is still working, so an approval reached mid-turn would be lost; fix to keep the hold and retry.

Operator answers 2026-12-12 (decision cards): first adapter Hermes Agent; first agent task Check a VM.
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 3 (T008-T013) done: ed544dd..fbe9e2c, including the releaseHold Conflict fix. Full check 110/111 (store-postgres needs Docker). Screens in specs/052-agent-runtime/screens (24, reviewed). e2e/agents.spec.ts proven by CI.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Merge of main (TASK-66, TASK-46) resolved in fa72842; full check 134/135 (store-postgres needs Docker); gallery e2e now 63 states.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Agent-runtime port (ADR-0008) in A2A states with a scripted fake and a Hermes Agent adapter (fixture-tested, stateless chain ref, resume via previous_response_id). Core run service and follower: an agent's plan_change holds the run in input-required with a run.waiting inbox item until the operator decides the plan, then resumes it. Settings > Agent runtimes issues a per-runtime agent key once (key value by env-var name only). First agent task: Check this VM on the VM page, followed on the Agents and run pages. No live runtime run; MCP tools/list unchanged.
<!-- SECTION:FINAL_SUMMARY:END -->
