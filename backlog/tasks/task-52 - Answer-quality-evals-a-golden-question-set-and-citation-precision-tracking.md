---
id: TASK-52
title: 'Answer-quality evals: a golden question set and citation-precision tracking'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T03:34:21Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-2
dependencies: []
ordinal: 51000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Answer quality is measured, not assumed: a golden set runs on demand and in CI against fakes, and citation precision is tracked over time.

**Scope (from the design research feature map):**
- Answer-quality evals (A9).
- Tune the level-3 judge prompt: the 2026-12-10 real-gateway run left 5 of 55 citations not verified, all for reason parse (qa-debt sweep runbook, OC-1).

**Builds on:** the answer and citation records (ADR-0010) and the level-3 judge.

**Open questions for the spec:**
- Metric set (citation precision and recall, abstention rate).
- Where real-gateway eval runs live, given the no-site-data rule.

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A demo golden set runs in CI against fakes and fails below its thresholds, naming the case
- [x] #2 Citation precision and recall, abstention accuracy, judge-verified rate and latency are scored per case and per run
- [x] #3 The operator runs a site set from Settings and sees metrics and a trend across runs, with no site data in the repo
- [x] #4 Judge replies in common non-canonical shapes parse; parse is recorded only for unreadable replies
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/068-answer-evals. Phase 1 scoring, runner, judge parse, demo set and CI; phase 2 records, API, Settings page, e2e. Open questions (metric set; where real-gateway runs live) asked by decision card 2026-12-12; draft follows the recommended answers.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Assistant design: add a tool-choice set: per assist profile, the right tool is called for a golden question. (Proposed 2026-12-11, docs/design/assistant/capabilities.md.)

Product design (TASK-96): No operator screen beyond a results page under Settings; the tool-choice set runs per assist profile (docs/design/product/SPEC.md sections 11.6, 14.5). No design-system additions.

Operator answers 2026-12-12 (decision cards): full metric set; real-gateway runs inside the deployment.
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 1 (T001-T005) done: 155a0ce..6bfab24. Full check 167/168 (store-postgres). Demo set 10/10 cases, all rates 1.0, no parse reasons. Eval tag on ConversationRecord hides eval turns from history. Judge words SUPPORTED/PARTIAL/UNSUPPORTED, PARTIAL maps to unsupported (no wire or ADR-0010 change); tolerant parse with replay tests. pnpm eval:demo is a server CLI run in check.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 2 (T006-T010) done: 602ddd0..e76e277. Full check 167/168 (store-postgres). eval-run records, IP_EVAL_SETS (name=path pairs, validated at startup), demo set offered with IP_FAKE_SOURCE, /api/evals routes (operator-only), Settings > Answer quality with runs, sparkline trend and case table. Screens reviewed.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Answer-quality evals: golden sets (zod schema; demo set over fake sources in the repo, site sets via IP_EVAL_SETS outside it), a runner that asks through the real Qa service with eval turns hidden from history, and the full metric set (citation precision and recall, abstention accuracy, judge-verified rate with reasons, latency). pnpm eval:demo runs in check against thresholds. Settings > Answer quality starts runs, stores eval-run records and shows a trend. The judge prompt asks for one of three words and its parse tolerates common shapes; ADR-0010 unchanged.
<!-- SECTION:FINAL_SUMMARY:END -->
