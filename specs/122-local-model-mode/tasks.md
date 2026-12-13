# Tasks: local-model mode

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-76, spec 122, ADR-0110.
Commit each task as `TASK-76 T0xx: <summary>`. Tests first.

- [x] T001 ADR-0110 (Proposed) and README row
- [x] T002 Tests, then build: widened purpose, router, call sites pass their role, openai adapter
      per-request model and probe, fake follows
- [x] T003 Tests, then build: IP_LLM_FILE config (+ old variables as `default`), realm section,
      address classifier and local-only checks (start, save, call)
- [x] T004 Tests, then build: model records layered over the file, operations, API routes, Cedar
- [x] T005 Tests, then build: judge calibration cases and judge check, IP_JUDGE_MIN_AGREEMENT
- [ ] T006 Tests, then build: Settings > Models section, off-LAN report, judge check in Answer
      quality; demo providers; e2e walk
- [ ] T007 Docs: docs/models.md, deploy.md, adopting.md row, help notes
- [ ] T008 `pnpm check` and record totals here
