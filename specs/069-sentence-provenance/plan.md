# Implementation Plan: Sentence provenance

**Spec:** 069 · **Card:** TASK-51 · **ADR:** 0050 (extends ADR-0010)

## Where things change

| Layer | Files | Change |
| ----- | ----- | ------ |
| Contracts | `packages/contracts/src/qa.ts` | `PROVENANCE_VALUES`; `sentenceViewSchema` gains `provenance` (nullable) and optional `disagreement` `{ a, b, live: handle \| null }`; golden case gains optional `expectProvenance` (spec 068 schema) |
| Core domain | `packages/core/src/domain/answer.ts`, `sentences.ts` | `sentenceEntrySchema` gains `provenance` (default null) and `disagreement` (optional); parser recognises `[inferred]` and `[Sa differs Sb]` exactly and strips them from display text; a pure `deriveProvenance(sentence, handles)` per D2 |
| Core app | `qa-prompts.ts`, `qa.ts`, level-1 validation, level-3 completion | Prompt rules for both markers (rule 3 rewritten to use the disagreement marker); level 1 validates both disagreement handles (drop + count on failure); provenance set on release and recomputed when level 3 ends; view mapping |
| Fake LLM | fake provider scripts used by demo and tests | Scripted replies that emit `[inferred]` and a disagreement marker for the new demo cases |
| Evals | `packages/core/src/app/evals/*`, `evals/golden/demo.json`, thresholds | Provenance accuracy metric over cases that declare `expectProvenance`; four new demo cases; threshold for the new metric |
| UI | `packages/ui/src/lib/states.ts`, contrast pairs, icon set, `ds` components | Provenance family (documented `FileText` info pale; observed `Activity` ok mid; inferred `Lightbulb` violet pale dashed) and Marker `sources-disagree` (`GitCompareArrows`, action solid after the check rejected warn mid); a `SourcesDisagree` component showing both excerpts side by side |
| Web | `qa-conversation.tsx` (used by Ask and the assistant panel), `routes/design.tsx`, Settings > Answer quality | Mark after the chips with an sr-only label; disagreement opens the side-by-side view (live first, "Live state, followed"); design page lists the family; answer-quality table shows provenance accuracy |
| Docs | `docs/adr/0050-sentence-provenance.md`, `docs/adr/README.md` index | ADR-0050 Accepted, "Extends ADR-0010" |
| e2e | `e2e/provenance.spec.ts` | Demo question shows each mark and the disagreement view |

Icons are a proposal; if the token check rejects a hue or rung, pick the nearest passing
pair and note it in the ADR.

## Constraints

- Old answer records must parse unchanged (defaults).
- No site data in fixtures; demo sources only.
- `pnpm check` baseline: only `@infra-plane/store-postgres#test` fails locally (no Docker).
