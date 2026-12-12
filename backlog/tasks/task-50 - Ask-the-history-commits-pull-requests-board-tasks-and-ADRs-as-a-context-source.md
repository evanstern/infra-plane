---
id: TASK-50
title: >-
  Ask the history: commits, pull requests, board tasks and ADRs as a context
  source
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T04:45:03Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-2
dependencies: []
ordinal: 49000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** 'Why is this configured like that?' answers cite the ADR, the pull request, the board task and the commit trail.

**Scope (from the design research feature map):**
- Ask-the-history (A8).

**Builds on:** the context-source port and cited Q&A.

**New ports or adapters:** a git-forge source (commits, PRs, issues) and a board source.

**Open questions for the spec:**
- Which forges first.
- Overlap with what Akashic already indexes.

**Readiness:** buildable on APIs that exist today.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 On the demo, a why-question cites a pull request and a commit from the history source alongside a document
- [x] #2 The Changes tab offers the history question and its answer cites the history source
- [x] #3 The GitHub adapter passes its contract tests; configuration is validated at startup
- [x] #4 An instruction inside a pull request body does not change how the answer is written
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/070-ask-the-history. Phase 1 (T001-T005) port, fake and GitHub adapters, history source; phase 2 (T006-T010) wiring, Changes-tab chip, eval case, docs, e2e. Built on recommended answers (GitHub first; ADRs and tasks stay in Akashic) pending decision cards.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): No new screen. Citations into commits, pull requests, tasks and ADRs appear in Ask, in the assistant panel and from an entity's Changes tab (docs/design/product/SPEC.md section 14.5). No design-system additions.

Dispatch: tier=sonnet pinned=sonnet served=claude-sonnet-5-5

Phase 1 (T001-T005) done; check 183/184 (store-postgres baseline).

Dispatch: tier=sonnet pinned=sonnet served=claude-sonnet-5-5

Phase 2 (T006-T010) done; check 183/184 (store-postgres baseline); eval:demo 15/15. New assist profile estate.changes on all Changes tabs; VM Changes tab no longer carries the VM-specific tools (follow-up if wanted). Merge waits on Evan's two decision cards (forge first; Akashic overlap).

Operator answers 2026-12-12 04:32Z (decision cards): GitHub first; keep ADRs and tasks in Akashic.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Ask the history (spec 070). New ForgeHistoryPort with GitHub (REST, configurable base URL) and fake adapters; a history context source cites commits and pull requests (versions by sha and head sha + updated time, stale detection, 60 s cache, rate limit = failed source). ADRs and board tasks stay in Akashic. IP_HISTORY_REPOS, IP_GITHUB_TOKEN, IP_GITHUB_API_URL validated at startup; docs/history-source.md. Changes tabs get the estate.changes profile with a why-chip. Demo eval case and e2e.
<!-- SECTION:FINAL_SUMMARY:END -->
