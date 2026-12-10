# Feature Specification: Turborepo over the pnpm workspace

**Feature Branch**: `claude/project-thread-o9bi5v` (runbook OC-1)

**Created**: 2026-12-10

**Status**: Draft

**Input**: Backlog TASK-31 and ADR-0020 item 1. The workspace has thirteen packages and no task
runner. The root `check` script runs lint, the boundary and token checks, `tsc -b`, the test
type-check, the web type-check, the web build and Vitest, in that order, every time, whatever
changed. Only `apps/web` declares scripts of its own. ADR-0020 puts Turborepo over the existing
pnpm workspace: every package declares its own scripts, `turbo.json` declares the task graph, and
the root scripts and CI call `turbo run`.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - `pnpm check` runs through Turborepo and checks everything it checks today (Priority: P1)

A contributor runs `pnpm check`. It runs the same gates as before, through `turbo run`, and fails
when any of them fails.

**Why this priority**: the migration is only safe if no gate is lost on the way.

**Independent Test**: on a clean tree `pnpm check` exits 0. A deliberate lint error, type error in
a test file, forbidden core import, off-token colour and failing test each make it exit nonzero.

**Acceptance Scenarios**:

1. **Given** a clean tree, **When** `pnpm check` runs, **Then** it passes and the test totals
   equal the baseline (see Success Criteria).
2. **Given** a type error in `packages/<any>/test/**`, `apps/server/test/**` or `apps/web/test/**`,
   **When** `pnpm check` runs, **Then** it fails.
3. **Given** a failing test in any package, **When** `pnpm check` runs, **Then** it fails.
4. **Given** a lint error in a package file or in a root-level file (`scripts/`, root configs,
   `docs/`), **When** `pnpm check` runs, **Then** it fails.
5. **Given** `packages/core` importing an adapter, **When** `pnpm check` runs, **Then** it fails.

---

### User Story 2 - Unchanged work is skipped (Priority: P1)

A contributor runs `pnpm check` twice without changing anything. The second run restores every
task from the cache. After a change to one adapter package, only that package's tasks and its
dependents' tasks run again.

**Independent Test**: run `pnpm check` twice; the second run reports every task as cached. Touch a
source file in `packages/source-fake`; the next run re-executes that package's tasks and
`apps/server`'s, and restores `packages/store-memory`'s from the cache.

---

### User Story 3 - CI and the image build use the same graph (Priority: P2)

CI runs `pnpm check` through Turborepo with the runner's cache. The container image still builds
and starts.

**Independent Test**: the PR's `check` and `e2e` jobs are green. The `e2e` job builds the image
from the `Dockerfile`, so a green run proves the build.

### Edge Cases

- `packages/hypervisor-proxmox`'s `test:live` script still runs the opt-in live suite, and the
  live suite stays skipped in an ordinary run.
- `packages/store-postgres` tests need a container runtime. Where none is available they fail
  exactly as they do today; this task does not change that.
- A package with no tests still passes (`passWithNoTests`).
- `pnpm e2e`, `pnpm dev` and the `demo:*` scripts keep working. Playwright is not a Turborepo task.
- Cache outputs (`.turbo/`) are never committed.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `turbo` MUST be a pinned root development dependency. pnpm stays the package manager.
- **FR-002**: Every package under `packages/*` and `apps/*` MUST declare `build`, `typecheck`,
  `test` and `lint` scripts. A package with nothing to build declares the script anyway, so the
  graph is uniform.
- **FR-003**: A root `turbo.json` MUST declare the task graph, with inputs and outputs for each
  task, so that a task is restored from the cache only when none of its inputs changed.
- **FR-004**: The root `check`, `lint`, `typecheck` and `test` scripts MUST call `turbo run`.
  `pnpm check` MUST run every gate it runs today: Biome over every file it covers today, the
  boundary check, the token check, the build type-check, the test-file type-check for every
  package and `apps/server`, the web type-check, the web build and every test.
- **FR-005**: Vitest configuration and the test type-check configuration MUST be per package.
  Settings common to all packages live in one shared file each; they are not copied.
- **FR-006**: The set of tests that run MUST be unchanged. No test is deleted, skipped or renamed.
- **FR-007**: CI MUST run `pnpm check` with Turborepo's local cache persisted through the
  runner's cache. No remote cache service is configured. A third-party action MUST be pinned by
  commit SHA with a version comment, as the existing workflow steps are.
- **FR-008**: The `Dockerfile` MUST still build the image, and the image MUST still start with
  `node apps/server/dist/index.js`.
- **FR-009**: `.turbo/` MUST be ignored by git and excluded from the Docker build context.
- **FR-010**: No product source file under any `src/` or `apps/web/app/` changes.

### Key Entities

None. Build configuration only.

## Success Criteria *(mandatory)*

- **SC-001**: `pnpm check` passes in CI on the PR.
- **SC-002**: Test totals are unchanged. Baseline on `main` at e9574d6 in an environment with no
  container runtime: 996 passed, 36 skipped, and the three `store-postgres` files fail to start.
  The branch shows the same figures in the same environment. In CI the passed and skipped totals
  of the PR run equal those of the last `main` run (the orchestrator compares the two logs).
- **SC-003**: Biome checks the same number of files as before (351 on the branch before this
  work, plus or minus the files this task adds or removes, listed in the final report).
- **SC-004**: A second `pnpm check` with no change restores every task from the cache.
- **SC-005**: Each of the five deliberate faults in User Story 1 makes `pnpm check` exit nonzero
  (recorded in the final report; the faults are not committed).

## Assumptions

- Workspace imports keep resolving to TypeScript source through the `@infra-plane/source` export
  condition in tests and type-checks, as today.
- ADR-0017 and the release workflow are unaffected.
- `turbo prune` in the `Dockerfile` is out of scope (ADR-0020, Consequences).
