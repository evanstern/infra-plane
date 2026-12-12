# Tasks: Try a search (spec 083)

## Phase 1: Contracts and core

- [x] T001 Contracts: request, hit, item and result schemas; `lastAnsweredAt` on the detail
- [x] T002 Core: `trySearch` and `tryFetch` on the engine service; unit tests (one engine only,
      deadline, refused connection, fetch cut, null is gone)
- [x] T003 Core: operations `search_engine` and `fetch_engine_item`, tool sets, `estate.engine`
      profile tools and suggestion; tests; tool-set count

## Phase 2: API and screens

- [x] T004 API: `POST /api/engines/:engine/search` and `/fetch`, audited reads; server tests
      (404, validation, CSRF, audit entries, no answer or conversation written, no URL or token)
- [x] T005 Web: Try a search card first on the Overview; words in `lib/engines.ts`; tests

## Phase 3: Proof

- [x] T006 e2e walk in `e2e/engines.spec.ts` (search, fetch, 390 px stacked hits)
- [x] T007 Docs `docs/mcp-sources.md`; plan, tasks and deviations
- [x] T008 The check pipeline; board notes and acceptance criteria
