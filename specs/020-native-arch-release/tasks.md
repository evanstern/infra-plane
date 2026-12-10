# Tasks: Native per-architecture release builds

**Input**: `specs/020-native-arch-release/` (spec.md, plan.md).

**Tests**: YAML parse plus a workflow linter if one runs; `bash scripts/check-denylist.sh`. The
publish run is verified by the orchestrator after merge (plan.md, Verification).

## Phase 1: User Story 1 - A merge to main publishes both architectures quickly (Priority: P1)

- [x] T001 [US1] In `.github/workflows/release.yml`, replace the `image` job with the `build` matrix job of plan.md D1: native runners, no QEMU, metadata labels, push by digest, per-platform gha cache scope, digest artifact
- [x] T002 [US1] In `.github/workflows/release.yml`, add the `merge` job of plan.md D1: download digests, metadata-action with the five existing `tags` lines byte-identical, `imagetools create`, `imagetools inspect`
- [x] T003 [US1] Validate the workflow: YAML parse, plus `actionlint` or `@action-validator/cli` if either runs; confirm every action is SHA-pinned and the `concurrency` block is unchanged (`git diff` shows it untouched); record which checks ran in the commit message

## Phase 2: User Story 2 - Doc-only pushes do not rebuild (Priority: P1)

- [x] T004 [US2] In `.github/workflows/release.yml`, add `paths-ignore` (`backlog/**`, `docs/**`, `specs/**`, `**/*.md`) to the `push` trigger as plan.md D1 shows; keep `tags: ["v*"]` and `workflow_dispatch`; update the header comment

## Phase 3: Paperwork

- [x] T005 [P] Write `docs/adr/0017-native-builds-and-doc-only-skip.md` per plan.md D2 and add it to the `docs/adr/README.md` index (and the root `README.md` ADR list if present)
- [x] T006 [P] Update the "Image channels" section of `docs/deploy.md` per plan.md D3

## Phase 4: Polish & Cross-Cutting Concerns

- [x] T007 Run `bash scripts/check-denylist.sh` and fix any finding; read every changed file for site data and replace any with placeholders

## Dispatch grouping

- One dispatch: all phases (one workflow file plus two docs).
