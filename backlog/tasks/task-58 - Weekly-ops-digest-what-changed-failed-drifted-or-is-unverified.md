---
id: TASK-58
title: 'Weekly ops digest: what changed, failed, drifted, or is unverified'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T01:58:31Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-3
dependencies:
  - TASK-38
  - TASK-54
  - TASK-69
ordinal: 57000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** A scheduled agent writes a weekly digest as an artifact, citing its sources.

**Scope (from the design research feature map):**
- Weekly ops digest (F4).
- Scheduled health, drift and backup-proof reviews (AG5).

**Builds on:** the scheduler (TASK-38), the agent-runtime port (TASK-54), the timeline (TASK-69), cited Q&A.

**Open questions for the spec:**
- Where the digest is delivered and stored (record type 'agent report', ADR-0011).

**Readiness:** buildable on APIs that exist today.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A scheduled digest.weekly job stores an agent-report digest shown under Agents > Reports and on the Timeline
- [x] #2 Every fact cites its source, and overview sentences without a citation are dropped
- [x] #3 Without an LLM provider the digest is written with facts only and says so
- [x] #4 Write now produces a digest for the last seven days
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/054-weekly-digest. Phase 1 core, job, API; phase 2 web, e2e, screens. Storage settled by ADR-0011 (agent-report record). Who writes it asked by decision card 2026-12-12; draft follows the recommended answer (infra-plane's own record-only scheduled job; Q1 stays open).
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives on the Agents page under Reports, with a Timeline row when a digest is written (docs/design/product/SPEC.md sections 10, 14.4). No design-system additions.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 1 (T001-T005) done: 63d8eaa..0a92ffb. Full check 134/135 (store-postgres needs Docker). agent-report record (written once with put), digest.weekly job (effect record) with late-bound report service, five sections through existing services, LLM overviews with citations checked per section, /api/agents/reports, timeline kind report.written. Coverage keeps no history, so Drifted lists gaps open now.

Operator answer 2026-12-12 (decision card): infra-plane's own scheduled job writes the digest.
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 2 (T006-T009) done: 5ec708f..f7dabf2. Full check 134/135 (store-postgres). Reports section, report page with citation chips, suggested weekly schedule, e2e/reports.spec.ts (CI proves).

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Merge of main (TASK-56, TASK-42) resolved in d476292; full check 142/143 (store-postgres); MCP goldens equal main.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
CI e2e fix (cf2f339): the timeline no-repeat check first ran once digest rows pushed the demo timeline past one page, and found two demo backup fixtures with the same CI-set mtime rendering identical rows. CI now backdates each fixture to its file-name date (scripts/backdate-demo-backups.sh); server tests prove no id repeats.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Correction: the backdating script broke e2e/backups.spec.ts (wiki's newest archive changed), so 7a518a6 reverts ci.yml to main's uniform touch, deletes the script, and keys the timeline Load-older no-repeat check on a new data-event-id row attribute instead of time and text.

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5
Merge of main (TASK-40) resolved; stray compiled .js files the merge commit picked up in drill packages removed by the orchestrator (git rm, no code change).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Weekly ops digest: a record-only digest.weekly scheduler job gathers the period's changed, failed, drifted, unverified and health facts through existing services, each citing its source; the LLM port writes per-section overviews whose uncited sentences are dropped, or none without a model. Stored as an agent-report record (ADR-0011), listed under Agents > Reports with a report page, a Timeline row, Write now and a suggested Monday 07:00 schedule. Q1 stays open: no scheduled agent run.
<!-- SECTION:FINAL_SUMMARY:END -->
