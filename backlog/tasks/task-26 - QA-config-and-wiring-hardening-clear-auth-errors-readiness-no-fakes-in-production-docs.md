---
id: TASK-26
title: >-
  Q&A config and wiring hardening: clear auth errors, readiness, no fakes in
  production, docs
status: In Progress
assignee: []
created_date: '2026-12-10T03:29:00Z'
updated_date: '2026-12-10T05:21:00Z'
labels:
  - debt
  - cited-qa
dependencies:
  - TASK-16
  - TASK-19
  - TASK-20
priority: medium
ordinal: 25000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Findings F17, F22a, F22b, F26e and F27. A 401 or 403 becomes Unreachable (packages/llm-openai/src/adapter.ts:88), and there is no readiness probe. IP_LLM_URL is not checked for the API base (apps/server/src/config.ts:236; docs/deploy.md:51); OC-2 hit this. Missing factories fall back to fakes (apps/server/src/qa-wiring.ts:70). Demo fakes are not refused in production (precedent apps/server/src/config.ts:208). qa.ask is audited as succeeded on accept (apps/server/src/api/qa.ts:66). IP_TEST_* gates are documented only in specs/007-cited-qa/research.md:231.

Source: refactor triage of TASK-13 (range 84af032..b26bd55). Report: docs/reviews/team-review-gifted-chatelet-d35479-2026-12-10-03-06-34.md. Triage record: docs/reviews/refactor-triage-gifted-chatelet-d35479-2026-12-10-03-06-34.md.

Spec: specs/022-qa-config-hardening
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Gateway and Akashic auth failures surface as a distinct misconfiguration error
- [ ] #2 A readiness check reports gateway and Akashic reachability
- [ ] #3 Docs state that IP_LLM_URL is the API base and the adapter appends /chat/completions
- [ ] #4 Q&A factories are required; IP_LLM_KIND=fake and IP_FAKE_SOURCE are refused when NODE_ENV=production
- [ ] #5 docs/deploy.md documents that qa.ask records acceptance, and lists the IP_TEST_* gates
- [ ] #6 Spec phase: Auth errors and probes in the adapters (US1)
- [ ] #7 Spec phase: Server — config, wiring, readiness (US2, US3)
- [ ] #8 Spec phase: Docs and gates (US4)
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Claimed 2026-12-10 by the Q&A debt sweep (docs/design/qa-debt-sweep-2026-12-10-runbook.md), Lane 4. Worktree nested under the session worktree.

OC-4 decided 2026-12-10 by the operator (asked in the sweep session): a separate /readyz probes the gateway (GET /models) and Akashic (list_repos) with a short deadline, cached 30 s; the container health check keeps the cheap /healthz. Spec number 022: renumbered after TASK-28 took 020.

Advisor: phase=unscheduled-spec-021-022-review served=claude-fable-5-2 outcome=adopted
Spec 022 amended before dispatch: a refused Akashic degrades the turn like any source failure (runQuery catches every source error) and shows as unauthorized only in /readyz; /readyz probes are single-flight; it is session-free, following the /healthz precedent; the Akashic auth test uses an HTTP stub (the MCP replay cannot return a status); probe is optional on factory return types; IP_FAKE_SOURCE refused when enabled; deploy/compose.yaml gains IP_QA_JUDGE_MAX_TOKENS (the deploy/ example recheck carried from Lanes 1-2); orchestrator task T014 runs /readyz against the real services. Merge order: after TASK-24.
<!-- SECTION:NOTES:END -->
