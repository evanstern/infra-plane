# Tasks: Unified change timeline (spec 043, TASK-69)

**Input**: `spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/timeline-api.md`,
`contracts/record-store-where-any.md`, `quickstart.md`

**Tests**: required. Write each test task first and run it red before the implementation task
that follows it.

**Organization**: phases follow plan.md. Each phase is one dispatch unit for one fresh
implementer; small adjacent phases may be grouped by the orchestrator (recorded on the card).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel with other [P] tasks in the same phase (different files).
- **[Story]**: US1 list, US2 filters, US3 Changes tab, US4 agents and assistant.

## Dispatch rules (every phase)

- Work only in `.worktrees/task-69`. Read `plan.md`, `research.md`, the contracts and
  `data-model.md` before editing. Do not change them.
- Record a deviation as a note in `specs/043-unified-timeline/deviations.md`, then continue.
- Run `pnpm check` before ending the phase. Tick each finished task in this file.
- Commit per task as `TASK-69 T0NN: …`. Never push, rebase, or run backlog commands.
- Implementers do not run e2e; CI does. Store-postgres tests need Docker and fail locally; say so.
- Placeholders only (`vm-example-01`, `example.internal`). Run `bash scripts/check-denylist.sh`.

---

## Phase 1: Contracts and store

- [x] T001 [P] Create `timelineKindSchema`, `entityKeySchema`, `timelineEventSchema`, `timelineQuerySchema` (wire: strings) and `timelinePageSchema` per data-model.md in packages/contracts/src/timeline.ts; export from packages/contracts/src/index.ts
- [x] T002 [P] Append `timeline.invalid_filter` and `timeline.invalid_cursor` (HTTP 400) to the error registry in packages/contracts/src/errors.ts, at the end of their group, with registry tests updated
- [x] T003 Add wire round-trip tests for the timeline schemas in packages/contracts/test/
- [x] T004 Add "any of" contract cases (contracts/record-store-where-any.md) to the record-store port contract suite, red
- [x] T005 Widen `QueryFilter.where` in packages/core/src/ports/record-store.ts and implement "any of" in packages/store-memory/src/index.ts and packages/store-postgres/src/index.ts (IN; empty array matches nothing)

## Phase 2: Core

- [x] T006 [P] Unit tests for packages/core/src/domain/timeline.ts: merge of several newest-first lists by `(at desc, id desc)`, `limit`, cursor encode/decode and rejection of a bad cursor, entity key parse
- [x] T007 Implement packages/core/src/domain/timeline.ts
- [x] T008 [P] Unit tests for the audit source (research R3): each mapped tool → kind, entity, link, summary; unmapped tools, refusals and reads never appear; `via` passes through when present; entity, actor, window, kinds and `before` filters; queries only mapped tools via "any of"
- [x] T009 Implement packages/core/src/app/timeline-audit.ts
- [x] T010 [P] Unit tests for `BackupService.runs()` and the backup source: cached backups to `backup.run` with outcome `ok`/`failed`/`running`, actor system, entity from subject key, link `/backups/<key>`; an unreachable backup source is reported, not thrown away silently
- [x] T011 Implement `runs()` in packages/core/src/app/backups.ts and packages/core/src/app/timeline-backups.ts
- [x] T012 Unit tests for `createTimelineService`: merges sources, skips a source whose kinds miss the filter, reports a throwing source in `unreachable` while returning the others, walks all pages with no repeat or gap, validates filters with typed errors that map to the two registry codes
- [x] T013 Implement packages/core/src/app/timeline.ts and export from packages/core/src/index.ts

## Phase 3: API and MCP

- [x] T014 [P] [US4] API tests for `GET /api/timeline`: 200 page shape, filters, repeated and comma-separated `kind`, 400 codes, 401 signed out, audited as `timeline.list`
- [x] T015 [US4] Implement apps/api/src/api/timeline.ts, mount in apps/api/src/app.ts, add the service to `ApiServices`, wire it in apps/server/src (sources: audit, backups)
- [x] T016 [P] [US4] MCP tests for `list_timeline`: same events as the service for the same filters, audited with surface `mcp`
- [x] T017 [US4] Implement apps/mcp/src/tools/timeline.ts and register it (or a registry entry if TASK-90 has merged)

## Phase 4: Web — `/timeline`

- [x] T018 [P] [US1] `TimelineRow` in packages/ui/src/components/ds/timeline-row.tsx per additions-proposal §4.7 (mono tabular time, ActorTag + muted "via assistant", kind icon, summary, mono entity, link; outcome state for failed/running), with a gallery entry on `/design` and a component test
- [x] T019 [US1] [US2] Component tests for the timeline list: rows, filters read from and written to the address, "Clear" when any filter is set, load older on reaching the end, unreachable-source notice, empty state with a wider-window action, error state naming the bad filter
- [x] T020 [US1] [US2] Implement `listTimeline()` in apps/web/app/lib/api.ts, apps/web/app/components/timeline-list.tsx, and apps/web/app/routes/timeline.tsx; add the route; add the Timeline top-bar link only if the shell lacks it (research R6). Screenshot `/timeline` at 1440 and 390 px in light and dark into the worktree's `screenshots/` (not committed)

## Phase 5: Web — Changes tab (after TASK-97 merges)

- [ ] T021 [US3] Tests: the VM and node entity pages offer a Changes tab in the address; it shows only that entity's events; the empty state
- [ ] T022 [US3] Implement the Changes tab in TASK-97's entity frame using `timeline-list` with a fixed entity

## Phase 6: E2E and docs

- [ ] T023 e2e/timeline.spec.ts: quickstart steps 2, 4, 6 and 8 on the demo stack
- [ ] T024 README feature list and `docs/` mention of the timeline; `pnpm exec biome format --write docs/`
