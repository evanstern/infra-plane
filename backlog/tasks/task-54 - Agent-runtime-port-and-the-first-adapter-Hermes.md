---
id: TASK-54
title: Agent-runtime port and the first adapter (Hermes)
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T23:49:32Z'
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
- [ ] #1 A run started from a VM page is followed through its A2A states on the Agents and run pages
- [ ] #2 A plan_change by the agent pauses the run in input-required with an inbox item; approval resumes it
- [ ] #3 Runtimes are configured in Settings with a key issued once; none is assumed
- [ ] #4 The Hermes adapter maps statuses, events, idempotency and resume, proven on fixtures
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/052-agent-runtime (spec, plan, tasks). Phase 1 port, fake, run service, API; phase 2 Hermes adapter on fixtures; phase 3 web and UI. Open questions (first adapter, first agent task) asked by decision card 2026-12-11; draft follows the recommended answers (Hermes; Check this VM).
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Assistant design: start after TASK-90, so runtimes are provisioned with tool sets from the registry. (Proposed 2026-12-11, docs/design/assistant/capabilities.md.)

Product design (TASK-96): Lives on the Agents page (runs list) and the run page; a run waiting for input is an inbox item under This week; runtimes are listed in Settings (docs/design/product/SPEC.md sections 6.2, 10, 14.4). Carries the Run family (docs/design/design-system/additions-proposal.md section 1.2).
<!-- SECTION:NOTES:END -->
