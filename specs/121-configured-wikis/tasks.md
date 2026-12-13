# Tasks: configured wikis

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-152, spec 121.
Commit each task as `TASK-152 T0xx: <summary>`. Tests first.

- [x] T001 Tests, then build: config schema + IP_WIKIS_FILE, wiki records in both stores (migration),
      effective-set service with rebuild, folder adapter mtime version
- [x] T002 Tests, then build: wiki_list / wiki_set / wiki_remove, live wikis map for the docs tools,
      API routes and Cedar mapping
- [x] T003 Tests, then build: Settings "Wikis" section; demo fixture wiki and env; e2e walk
- [x] T004 Docs: docs/wikis.md, deploy.md row, help notes (add-a-wiki, settings link, INDEX)
- [x] T005 `pnpm check` (and the e2e walk locally if Docker allows) and record totals here

## Results (T005)

`pnpm check --continue` (lint, lint:root, boundaries, tokens, build, typecheck, test, eval:demo):
352 of 352 tasks green. Test totals: contracts 575, core 3111 (7 skipped), wiki-folder 28,
store-memory 18, store-postgres 39 (Docker), api 13, server 1148, web 1254, ui 432; the other
adapter packages are unchanged. `eval:demo` judge-verified 100%, provenance accuracy 100%.

E2E: `e2e/wikis.spec.ts` and `e2e/host-access.spec.ts` pass locally against the demo env run
natively (compose `db`, fake issuer, `apps/server/dist/index.js`, `--trace off`).

Deviations: see `deviations.md`.
