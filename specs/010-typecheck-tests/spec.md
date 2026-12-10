# Feature Specification: `pnpm check` type-checks test files

**Feature Branch**: `task-18-typecheck-tests`

**Created**: 2026-12-10

**Status**: Draft

**Input**: Backlog TASK-18, finding F4 of the TASK-13 refactor triage
(`docs/reviews/refactor-triage-gifted-chatelet-d35479-2026-12-10-03-06-34.md`). Every package
`tsconfig.json` includes only `src`, and `pnpm check` never runs the web app's `typecheck`
script. Type errors in test files therefore pass CI. Two known errors hide today:
`apps/web/test/citation-freshness.test.tsx:59` (TS2493) and
`packages/source-akashic/test/akashic.test.ts:153` (TS2379). A measurement on 2026-12-10 with the
workspace built found 26 errors in 17 package and server test files, plus 1 in `apps/web/test`.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A type error in a test file fails the check (Priority: P1)

A contributor writes a test that calls a function with the wrong type. `pnpm check` fails locally
and in CI, and names the file and line.

**Why this priority**: tests that do not type-check can assert against shapes the code no longer
has, so they give false confidence.

**Independent Test**: add a deliberate type error to one test file in a package, one in
`apps/server/test` and one in `apps/web/test`. `pnpm check` exits nonzero for each, and exits 0
once the error is removed.

**Acceptance Scenarios**:

1. **Given** a type error in `packages/<any>/test/**`, **When** `pnpm check` runs, **Then** it
   fails at the type-check step.
2. **Given** a type error in `apps/server/test/**`, **When** `pnpm check` runs, **Then** it fails.
3. **Given** a type error in `apps/web/test/**` or `apps/web/app/**`, **When** `pnpm check` runs,
   **Then** it fails.
4. **Given** a clean tree, **When** `pnpm check` runs, **Then** it passes.

---

### User Story 2 - The existing test-file errors are fixed (Priority: P1)

Every type error the new check finds on `main` is fixed in the test (or, where the test exposes a
real defect, in the code), so the check starts green.

**Independent Test**: `pnpm check` passes on the branch.

### Edge Cases

- A test helper that is not itself a `*.test.ts` file (`harness.ts`, `stub.ts`, `server.ts`,
  `test/support/**`, `test/contract/**`) is type-checked too.
- Test fixtures that are data files (JSON, recorded replays) are not compiled.
- The production build output (`dist/`) is unchanged: the test type-check emits nothing.
- `packages/hypervisor-proxmox/test/live.test.ts` is type-checked even though it runs only on
  opt-in.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `pnpm check` MUST type-check every TypeScript file under `packages/*/test` and
  `apps/server/test`, with the same strictness as `src` (`tsconfig.base.json`).
- **FR-002**: `pnpm check` MUST run the web app's `typecheck` script, which covers `apps/web/app`
  and `apps/web/test`.
- **FR-003**: The test type-check MUST emit no files and MUST NOT change what `tsc -b` emits.
- **FR-004**: Every error the new checks report on `main` MUST be fixed. A fix MUST NOT use
  `any`, `@ts-ignore` or `@ts-expect-error` to silence an error, except a `@ts-expect-error` that
  a test deliberately relies on, with a comment saying why.
- **FR-005**: CI MUST fail on a type error in a test file. CI already runs `pnpm check`, so FR-001
  and FR-002 satisfy this without a workflow change.

### Key Entities

None. Build configuration only.

## Success Criteria *(mandatory)*

- **SC-001**: `pnpm check` passes on the branch.
- **SC-002**: A deliberate type error in each of a package test, a server test and a web test
  makes `pnpm check` exit nonzero (recorded on the card as evidence).
- **SC-003**: `tsc -b` output under `dist/` is unchanged by the new configuration.

## Assumptions

- Cross-package imports in tests resolve through the `@infra-plane/source` export condition, as
  vitest already does (`vitest.config.ts`).
- No product behaviour changes. A test-file error that reveals a real code defect is fixed in the
  code and noted on the card.
