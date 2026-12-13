# Tasks: knowledge search tool

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-149, spec 120.
Commit each task as `TASK-149 T0xx: <summary>`. Tests first.

- [ ] T001 Tests, then build: a retrieval function shared by the answer path and the tool; the
      knowledge service in OperationServices and its server wiring
- [ ] T002 Tests, then build: knowledge_search and knowledge_fetch, with document evidence,
      untrusted envelope, audit and requires; tool sets and goldens
- [ ] T003 Rule 13; the miss-then-find core test
- [ ] T004 Demo LLM tool step, demo eval case, docs
- [ ] T005 `pnpm check` and record totals here
