# Tasks: Citation judge, sentences with several citations

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-113, spec 090.
Commit each task as `TASK-113 T0xx: <summary>`. Tests first.

- [x] T001 Tests: shared-claim prompt selection and parse; the six-VM live case; two halves; no-part unsupported; empty-reply retry; unparsed hook and log; deadline during retry
- [x] T002 Build: prompts, judge, qa option, server wiring, llm-fake if needed
- [x] T003 Docs: `docs/deploy.md` paragraph; biome format
- [ ] T004 `pnpm check` and record totals here
