# Feature Specification: Sentence provenance

**Feature branch:** `claude/project-thread-k8jklu` · **Card:** TASK-51 · **Spec:** 069
**Status:** Draft. Open questions asked by decision card (W3-OC-1): extend or supersede
ADR-0010 (recommended: extend, new ADR-0050); how an inferred sentence differs from an uncited
claim (recommended: the model marks inferences). Built on the recommended answers.

## Context

Answers cite sources by handle (ADR-0010). Each handle already records its kind, `document` or
`live` (`HandleEntry.kind`), and live tool results are cited like documents (spec 038). The
answering prompt tells the model to follow live state when it disagrees with a document
(ADR-0007), but the reader cannot see which sentences rest on documents, which on live state,
and which are the model's own reasoning; and a disagreement is written into prose, blended into
one sentence. The design calls for a provenance mark on each answer sentence in Ask and the
assistant panel (docs/design/product/SPEC.md §14.5), with a state family this card proposes
(docs/design/design-system/additions-proposal.md §5).

## Outcome

Each answer sentence says whether a document says it, live state says it, or the model
inferred it. Disagreements between sources are shown side by side, not blended.

## Design decisions for this spec

- **D1. ADR (operator's pick, recommended).** ADR-0050 "Sentence provenance and source
  disagreement" extends ADR-0010: it adds the provenance field, the inference marker and the
  disagreement marker. ADR-0010 stays Accepted and unchanged; ADR-0007's live-state-wins rule
  is what the disagreement view shows.
- **D2. Provenance values.** Each claim sentence gets one of `documented`, `observed`,
  `inferred`, or none. It is derived by the app from the sentence's citations and markers,
  never asked of the model as a label:
  - `observed`: the sentence cites at least one `live` handle that is not ruled unsupported.
  - `documented`: it cites only `document` handles, at least one not ruled unsupported.
  - `inferred`: the sentence carries the inference marker (D3). Its citations, if any, stay
    and read as "based on".
  - none: headings; uncited sentences without the inference marker (they keep the existing
    `uncited` flag); sentences whose every citation is ruled unsupported (the chips already
    say so).
  Provenance is computed when the sentence is released, from handle kinds (level 3 still
  checking), and settled when level 3 ends. Records written before this spec read as none.
- **D3. Inference marker (operator's pick, recommended).** The model writes `[inferred]` at
  the end of a sentence it reasons from cited facts rather than reads from a source, for
  example "So the backup job will next run on Sunday [S2] [inferred]." The parser recognises
  exactly `[inferred]`; every other bracket form stays plain text. A sentence with no
  citation and no marker stays flagged uncited.
- **D4. Disagreement marker.** When two supplied sources disagree on a fact, the model writes
  one sentence that states both sides and ends with `[S2 differs S5]`. Level 1 checks that both
  handles were supplied this turn; a failed check drops the marker (counted as a dropped
  marker). The app stores a disagreement entry on the sentence (both handles, which one is
  live). The sentence's provenance is `observed` when either side is live, else `documented`.
- **D5. Disagreement view.** A disagreement sentence shows a "Sources disagree" mark. Opening
  it shows both excerpts side by side, each with source, version and updated time; when one
  side is live it is labelled "Live state, followed" and listed first (ADR-0007). With two
  documents, the newer one is listed first and neither is labelled followed.
- **D6. Marks.** A new state family **Provenance** with three states (`documented`,
  `observed`, `inferred`) and a new Marker state `sources-disagree`, proposed against the
  additions-proposal rules and passing `scripts/check-tokens.mjs`. The mark sits after the
  sentence's citation chips in Ask and the assistant panel, with a text label for screen
  readers; the design-system page lists the family.
- **D7. Evals.** Golden cases (spec 068) gain an optional `expectProvenance` map from a
  phrase to a provenance value; a run reports provenance accuracy over cases that declare it.
  The demo set gains one observed, one documented, one inferred and one disagreement case on
  the fake sources.

## User stories

1. As the operator reading an answer, I see on each sentence whether a document says it, live
   state says it, or the model inferred it.
2. As the operator, when a runbook and the running system disagree, I see both, with the live
   side marked as the one followed, instead of one blended sentence.
3. As the operator, I can tell an owned inference from an unsupported, uncited claim.
4. As the operator tracking quality, eval runs tell me how often provenance is right.

## Functional requirements

- FR-001 The sentence record and view carry `provenance` (`documented`, `observed`,
  `inferred` or null) and, for a disagreement, `disagreement` (two handles, the live one if
  any). Old records parse with null and no disagreement.
- FR-002 Provenance follows D2, is set on release and recomputed when level 3 ends; the
  answer view and stream show the current value.
- FR-003 The parser recognises `[inferred]` and `[Sa differs Sb]` exactly; markers are
  stripped from displayed text like `[Sn]`.
- FR-004 The answering prompt states rules for both markers; the abstain rule is unchanged.
- FR-005 Level 1 validates both disagreement handles; level 3 judges each handle as today.
- FR-006 Ask and the assistant panel show the Provenance mark and the disagreement view (D5).
- FR-007 The Provenance family and `sources-disagree` pass the token check, with contrast
  pairs, light and dark.
- FR-008 Golden sets accept `expectProvenance`; runs report provenance accuracy; the demo
  set covers all four cases and `pnpm eval:demo` passes its thresholds.
- FR-009 ADR-0050 records D1-D5.

## Acceptance criteria

1. Each claim sentence in Ask and the assistant panel shows documented, observed or inferred
   per D2, settled after level 3.
2. A disagreement between a document and live state shows both sources side by side, live
   first and labelled followed.
3. An uncited sentence without `[inferred]` is still flagged uncited.
4. ADR-0050 is Accepted; the Provenance family is in the state table and passes the token
   check; eval runs report provenance accuracy.

## Out of scope

- Native vendor citations (still deferred by ADR-0010).
- Detecting disagreements the model did not mark (a later card could add a judge pass).
- Provenance in exported audit spans (TASK-86).
