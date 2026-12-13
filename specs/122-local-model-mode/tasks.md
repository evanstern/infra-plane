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
- [x] T006 Tests, then build: Settings > Models section, off-LAN report, judge check in Answer
      quality; demo providers; e2e walk
- [x] T007 Docs: docs/models.md, deploy.md, adopting.md row, help notes
- [x] T008 `pnpm check` and record totals here

## T008 totals

`pnpm check --continue` exit 0 (352 tasks). core 3170 passed / 7 skipped, contracts 584, server 1188, web 1248, api 13, llm-openai 52 / 1 skipped, llm-fake 47. e2e (local, demo env, models/evals/image-updates/qa/logs/assistant/capture/incidents specs) passed. `pnpm eval:demo` passed.
