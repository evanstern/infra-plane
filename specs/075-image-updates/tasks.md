# Tasks: Image update inbox (spec 075, TASK-61)

**Input**: spec set in this directory. **Tests**: required, written first and run red.

## Dispatch rules (every phase)

- Work only in the named worktree. Read the spec set first; do not change it; record deviations in
  `deviations.md` (D1 onward).
- Commit per task as `TASK-61 T0NN: …`, a blank line, then the trailers you are given. Never push,
  rebase, stash, reset, or run backlog commands.
- Never contact a real registry, forge, model or repository; tests use fake HTTP servers, fixtures
  and the fake forge and LLM. Placeholders only; no `vm-1NN` strings; build password-like test
  values at run time (gitleaks). Full check (`--continue`, only store-postgres may fail) after the
  last edit, with biome on apps/packages/e2e and on docs (root config); revert the token-check
  report.

## Phase 1: Contracts, port, comparison

- [x] T001 contracts image-updates.ts (finding, views, API, config); error codes `image.*`; tests
- [ ] T002 Port `image-updates` with contract suite; ADR-0063
- [ ] T003 Tag parsing and comparison (R3) in core; table tests incl. the edge cases

## Phase 2: Adapters

- [ ] T004 [P] packages/image-updates-fake (demo seeds per SC-001)
- [ ] T005 packages/image-updates-renovate: search + get PR, body parser (R1, renovate and dependabot), path → stack mapping; fixture tests
- [ ] T006 packages/image-updates-registry: OCI tags list with token challenge (R2), budget, cache, release-note URL templates; tests on a fake registry server

## Phase 3: Core

- [ ] T007 Image-updates service: merge across sources, records `image-update-check` and `image-update`, stale handling, deploy-plan absorption (R4)
- [ ] T008 Summaries (R5) with untrusted wrapping; tests with the fake LLM
- [ ] T009 Inbox kind `image.update`; job kind `image-updates.read`; operations `list_image_updates` and `image_open_bump_pr` (R6, confirm card, operator-only); golden tool lists; Timeline event; tests
- [ ] T010 Redaction test (FR-010)

## Phase 4: Server and API

- [ ] T011 Config `IP_IMAGE_UPDATES_FILE`, `IP_IMAGE_UPDATES=fake`; wiring; routes; demo compose; tests

## Phase 5: Web

- [ ] T012 `/updates` page, evidence body, stack page section, Open bump PR confirm card; tests

## Phase 6: E2E and docs

- [ ] T013 e2e/image-updates.spec.ts (quickstart 1 to 3)
- [ ] T014 docs/image-updates.md (keys, example, verify per adapter); README; deploy.md
