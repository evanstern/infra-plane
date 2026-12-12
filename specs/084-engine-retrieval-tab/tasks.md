# Tasks: Retrieval tab (spec 084)

- [x] T001 Plan: record what the answer record holds (D1) in plan.md
- [x] T002 Contract: `engineRetrievalSchema` and its parts (`packages/contracts/src/engines.ts`)
- [x] T003 Record: `freshness` on `AnswerRecord`; `storeFreshness` called by `Qa.freshness`
- [x] T004 Core: `buildRetrieval`, `ContextEngineService.retrieval`, `bindEvals`, `EvalService.goldenSets`
- [x] T005 Server and API: zone and eval wiring; `GET /api/engines/:engine/retrieval`
- [x] T006 Web: Retrieval tab, route, At a glance line, 390 px stacking
- [x] T007 Tests: core (fixed clock, seeded records, no-call port), contracts, API, web, e2e
- [x] T008 Docs: `docs/mcp-sources.md`; deviations
