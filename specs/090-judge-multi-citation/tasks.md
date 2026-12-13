# Tasks: Citation judge, sentences with several citations

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-113, spec 090.
Commit each task as `TASK-113 T0xx: <summary>`. Tests first.

- [x] T001 Tests: shared-claim prompt selection and parse; the six-VM live case; two halves; no-part unsupported; empty-reply retry; unparsed hook and log; deadline during retry
- [x] T002 Build: prompts, judge, qa option, server wiring, llm-fake if needed
- [x] T003 Docs: `docs/deploy.md` paragraph; biome format
- [x] T004 `pnpm check` and record totals here

## Totals (T004)

`pnpm check --continue` exits 0 (lint, typecheck, build and test across all workspaces).
Sum of the per-package vitest "Tests N passed" lines: 7991 passed, 0 failed (skips are the
existing opt-in integration skips). The core package alone: 2776 passed | 5 skipped before the
final test-type fix, plus no change in count after it.
