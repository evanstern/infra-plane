# Tasks: App docs wiki and read tools

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-123, spec 096 (revision 2).
Commit each task as `TASK-123 T0xx: <summary>`. Tests first.

Revision 1 (passive source, done and superseded): T001 ADR, T002 flat guides, T003 source package,
T004 wiring, T005 eval, T006 check.

- [x] T007 Rewrite ADR-0081 to the wiki + tools decision (Accepted) and its README row
- [x] T008 Restructure `docs/help/` as a wiki (INDEX, overview, page / task / concept notes)
- [x] T009 Tests, then build: rename to `packages/wiki-folder`, WikiPort in core, adapter, validate,
      wiki check over `docs/help`
- [x] T010 Tests, then build: docs_index / docs_search / docs_read operations, document-kind evidence
      chunks, base tool set, rule 12; remove the passive source
- [x] T011 Server wiring, demo LLM tool path, eval case, deploy and retrieval docs
- [x] T012 `pnpm check` and record totals here

  Totals (2026-12-13): `pnpm check --continue` green, 348/348 tasks. wiki-folder 25, llm-fake 47,
  core 2987 (7 skipped), server 1080, web 1226 tests passed. `pnpm eval:demo`: 18/18 cases passed,
  every metric 100% (how-to-create-schedule goes through docs_search then docs_read; no-source-trivia
  abstains).
