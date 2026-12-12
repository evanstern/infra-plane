# Tasks: Sentence provenance

## Phase 1: Model, parser, derivation, prompt

- [ ] T001 Contracts: provenance values, sentence view fields, `expectProvenance`; tests
- [ ] T002 Domain: sentence entry fields with defaults; parser for `[inferred]` and
      `[Sa differs Sb]`, stripped from display; tests including near-miss bracket forms
- [ ] T003 Domain: `deriveProvenance` per D2; table tests for every rule
- [ ] T004 App: prompt rules; level 1 for disagreement handles; set on release, recompute after
      level 3; view mapping; tests with the fake LLM
- [ ] T005 ADR-0050 and the ADR index

## Phase 2: Marks, web, evals

- [ ] T006 UI: Provenance family, `sources-disagree`, contrast pairs; token check passes
- [ ] T007 UI and web: mark in Ask and the assistant panel; side-by-side disagreement view;
      design page entry
- [ ] T008 Evals: provenance accuracy metric; four demo cases; thresholds; `pnpm eval:demo`
- [ ] T009 e2e: provenance marks and disagreement view on the demo
- [ ] T010 Screens 1440 and 390, light and dark; Biome, `pnpm check`, token check, deny-list
