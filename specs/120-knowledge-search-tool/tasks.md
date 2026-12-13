# Tasks: knowledge search tool

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-149, spec 120.
Commit each task as `TASK-149 T0xx: <summary>`. Tests first.

- [x] T001 Tests, then build: a retrieval function shared by the answer path and the tool; the
      knowledge service in OperationServices and its server wiring
- [x] T002 Tests, then build: knowledge_search and knowledge_fetch, with document evidence,
      untrusted envelope, audit and requires; tool sets and goldens
- [x] T003 Rule 13; the miss-then-find core test
- [x] T004 Demo LLM tool step, demo eval case, docs
- [x] T005 `pnpm check` and record totals here

## Totals (T005, `pnpm check --continue`, 352 of 352 tasks successful)

core 3090 passed (7 skipped), server 1132 passed, llm-fake 50, contracts 569, ui 422, store-postgres
38, web see the check log; `eval:demo` 19/19 cases (citation recall 100%, abstention 100%;
`no-source-trivia` abstains). Deviations: the assist base set drops `docs_index` (the Inbox profile
would reach 16 tools with the two knowledge tools, over the 15 budget); hit `updatedAt` is null
(a source hit carries no time; the fetch has it); the operation description names no configured
source (a registry description is static; each result lists `searched`).
