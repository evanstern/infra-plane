# Tasks: configured wikis

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-152, spec 121.
Commit each task as `TASK-152 T0xx: <summary>`. Tests first.

- [ ] T001 Tests, then build: config schema + IP_WIKIS_FILE, wiki records in both stores (migration),
      effective-set service with rebuild, folder adapter mtime version
- [ ] T002 Tests, then build: wiki_list / wiki_set / wiki_remove, live wikis map for the docs tools,
      API routes and Cedar mapping
- [ ] T003 Tests, then build: Settings "Wikis" section; demo fixture wiki and env; e2e walk
- [ ] T004 Docs: docs/wikis.md, deploy.md row, help notes (add-a-wiki, settings link, INDEX)
- [ ] T005 `pnpm check` (and the e2e walk locally if Docker allows) and record totals here
