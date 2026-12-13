# Tasks: App docs wiki and read tools

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-123, spec 096 (revision 2).
Commit each task as `TASK-123 T0xx: <summary>`. Tests first.

Revision 1 (passive source, done and superseded): T001 ADR, T002 flat guides, T003 source package,
T004 wiring, T005 eval, T006 check.

- [ ] T007 Rewrite ADR-0081 to the wiki + tools decision (Accepted) and its README row
- [ ] T008 Restructure `docs/help/` as a wiki (INDEX, overview, page / task / concept notes)
- [ ] T009 Tests, then build: rename to `packages/wiki-folder`, WikiPort in core, adapter, validate,
      wiki check over `docs/help`
- [ ] T010 Tests, then build: docs_index / docs_search / docs_read operations, document-kind evidence
      chunks, base tool set, rule 12; remove the passive source
- [ ] T011 Server wiring, demo LLM tool path, eval case, deploy and retrieval docs
- [ ] T012 `pnpm check` and record totals here
