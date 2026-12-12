---
id: TASK-51
title: 'Provenance-typed claims: documented, observed or inferred'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T04:04:52Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-2
dependencies:
  - TASK-52
ordinal: 50000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Each answer sentence says whether a document says it, live state says it, or the model inferred it. Disagreements between sources are shown, not blended.

**Scope (from the design research feature map):**
- Provenance-typed claims (A2).

**Builds on:** the citation model (ADR-0010) and live-state-wins (ADR-0007).

**Open questions for the spec:**
- Whether this extends ADR-0010 or supersedes part of it.

**Readiness:** buildable on APIs that exist today.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Each claim sentence in Ask and the assistant panel shows documented, observed or inferred, settled after level 3
- [x] #2 A disagreement between a document and live state shows both sources side by side, live first and labelled followed
- [x] #3 An uncited sentence without [inferred] is still flagged uncited
- [x] #4 ADR-0050 Accepted; Provenance family passes the token check; eval runs report provenance accuracy
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/069-sentence-provenance. Phase 1 (T001-T005) model, parser, derivation, prompt, ADR-0050; phase 2 (T006-T010) marks, web, evals, e2e, screens. Built on recommended answers to two decision cards (extend ADR-0010; model marks inferences).
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives on each answer sentence in Ask and the assistant panel as a provenance mark: documented, observed or inferred (docs/design/product/SPEC.md section 14.5). Needs a state family or mark this design does not define; propose it in this card's spec (docs/design/design-system/additions-proposal.md section 5).

Dispatch: tier=sonnet pinned=sonnet served=claude-sonnet-5-5

Operator answers 2026-12-12 (decision cards): new ADR-0050 extends ADR-0010; model marks inferences. Phase 1 (T001-T005) done, check 167/168 (store-postgres baseline).

Dispatch: tier=sonnet pinned=sonnet served=claude-sonnet-5-5

Phase 2 (T006-T010) done. sources-disagree uses action solid (warn is reserved for destructive), noted in ADR-0050. Local check 175/176 (store-postgres baseline); eval:demo 14/14, provenance accuracy 100%. e2e/provenance.spec.ts runs in CI.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Sentence provenance (spec 069, ADR-0050 extends ADR-0010). Each claim sentence carries documented, observed or inferred, derived from handle kinds and level-3 verdicts and settled when level 3 ends. The model marks inferences with [inferred] and disagreements with [Sa differs Sb]; a bare uncited claim stays flagged. Ask and the assistant panel show a Provenance mark and a side-by-side disagreement view, live first and labelled followed. Golden cases take expectProvenance and runs report provenance accuracy; the demo set gained four cases.
<!-- SECTION:FINAL_SUMMARY:END -->
