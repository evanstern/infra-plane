# Tasks: Navigate known pages

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-119, spec 095.
Commit each task as `TASK-119 T0xx: <summary>`. Tests first.

- [x] T001 Tests: contracts page list and entity paths; core refusal and entity resolve; web routes sync; command bar
- [x] T002 Build: contracts, navigate operation and tool phase, command bar, goldens
- [x] T003 e2e case for the command bar; run it locally against the demo
- [x] T004 `pnpm check` and record totals here

## Totals (T004)

- `pnpm check --continue`: 331 of 332 turbo tasks green; about 8,017 unit tests passed across packages. The one red task, `drill-archive-ssh#test`, timed out (5 s) on a real-ssh2 test under load and passed on its own (31 of 31).
- New tests: contracts `app-pages.test.ts` (matcher, entity paths, navigate refine); core `qa-assist.test.ts` (live case refused with `page not found`, entity resolves to `/estate/vms/101`, bad tab refused, real path passes); web `app-pages.test.ts` (routes.ts vs `APP_PAGE_PATTERNS`), `command-search.test.ts` (VM by id, 7 query forms plus a miss), `command-bar.test.tsx` (Jump to vm-9001).
- e2e against the local demo: `command-bar.spec.ts` 10 of 10 passed (including the new jump case). Whole suite: 227 of 230 passed; 3 failures in `drills.spec.ts` (declared drill checks missing in the local demo environment; the specs touch no navigation or command bar code).
