---

number: 0050
title: Sentence provenance and source disagreement
date: 2026-12-12
status: Accepted
tags: [knowledge, llm, citations]
---

# ADR-0050: Sentence provenance and source disagreement

Extends ADR-0010. ADR-0010 stays Accepted and unchanged.

## Context

Answers cite sources by handle (ADR-0010), and each handle already records its kind, `document`
or `live`. The answering prompt tells the model to follow live state when it disagrees with a
document (ADR-0007). The reader still cannot see which sentences rest on documents, which on live
state and which are the model's own reasoning, and a disagreement between sources is written into
prose, blended into one sentence. The design calls for a provenance mark on each answer sentence
(spec 069, TASK-51).

## Decision

1. **D1. Extend ADR-0010, do not supersede it.** This ADR adds a provenance field, an inference
   marker and a disagreement marker to the sentence record. The three-level validation, the
   handle rules and the abstain rule of ADR-0010 are unchanged. ADR-0007's live-state-wins rule
   is what the disagreement view shows.
2. **D2. Provenance is derived, never a label the model writes.** Each claim sentence gets
   `documented`, `observed`, `inferred` or none, computed by the app from its citations, the
   handle kinds and its markers:
   - `observed`: it cites at least one `live` handle that level 3 has not ruled unsupported.
   - `documented`: it cites only `document` handles, at least one not ruled unsupported. When a
     `live` handle was ruled unsupported and a document stands, the sentence reads `documented`.
   - `inferred`: it carries the inference marker (D3). Its citations stay and read as "based
     on". The marker outranks the citation rules.
   - none: headings; uncited sentences without the marker (they keep the `uncited` flag);
     sentences whose every citation is ruled unsupported.
     Provenance is set when the sentence is released, from handle kinds while level 3 is still
     checking, and recomputed when level 3 ends. Records written before this ADR read as none.
3. **D3. The model owns its inferences with `[inferred]`.** The model writes `[inferred]` at the
   end of a sentence it reasons from cited facts rather than reads from a source. The parser
   recognises exactly that text; every other bracket form stays plain text. The marker is
   stripped from the stored text, like the structured fields it feeds. A sentence with no
   citation and no marker stays flagged `uncited`; one with the marker and no citation is not.
4. **D4. Disagreements are marked, then validated.** When two supplied sources disagree on a
   fact, the model writes one sentence that states both sides and ends with `[S2 differs S5]`.
   Level 1 checks that both handles were supplied this turn and differ; a failed check drops the
   marker and counts it as a dropped marker. A valid marker is stripped from the text, both
   handles become citations of the sentence (level 3 judges each as before), and the sentence
   stores a disagreement entry: both handles and which one is live. Its provenance is `observed`
   when either side is live, else `documented`; a disagreement outranks the inference marker.
   The app does not detect disagreements the model did not mark.
5. **D5. The disagreement view lists both sides.** A disagreement sentence shows a "Sources
   disagree" mark that opens both excerpts side by side, each with source, version and updated
   time. When one side is live it is listed first and labelled "Live state, followed"
   (ADR-0007). With two documents the newer is listed first and neither is labelled followed.

The wire carries `provenance` (nullable) on every sentence view and an optional `disagreement`
(`a`, `b`, `live`). Golden cases (spec 068) gain an optional `expectProvenance` map from a phrase
to a provenance value.

## Marks

The Provenance family has three states: `documented` (`FileText`, info, pale), `observed`
(`Activity`, ok, mid) and `inferred` (`Lightbulb`, violet, pale, dashed). Both pale states differ
in hue and icon, and the dashed outline marks the inference as the model's own. The Marker state
`sources-disagree` (`GitCompareArrows`) uses the action hue on the solid rung, not the amber the
proposal first named: the token check reserves amber for destructive state and no amber mid fill
exists. The family and state pass `scripts/check-tokens.mjs`, light and dark.

## Consequences

- Old answer records parse unchanged: provenance defaults to none and no disagreement.
- The answering prompt grows two rules. Rule 3 now asks for the disagreement marker in place of
  prose; the abstain rule is unchanged.
- A model that never writes either marker still gets `documented` and `observed` from its
  citations; only `inferred` and the disagreement view depend on the model's marking.
- A disagreement sentence is judged against each side's excerpt separately, so a sentence that
  states both sides can be ruled unsupported against one of them; the chips say so.
- Native vendor citations stay deferred (ADR-0010). Provenance in exported audit spans is not
  part of this decision.

## References

- ADR-0010 (citation strategy), ADR-0007 (live state wins)
- specs/069-sentence-provenance
