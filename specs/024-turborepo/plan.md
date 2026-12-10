# Implementation Plan: Turborepo over the pnpm workspace

**Branch**: `claude/project-thread-o9bi5v` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/024-turborepo/spec.md`

## Summary

Add `turbo` and a root `turbo.json`. Give every package `build`, `typecheck`, `test` and `lint`
scripts. Split the root Vitest projects and the root `tsconfig.test.json` into per-package files
that extend one shared file each. Point the root scripts and CI at `turbo run`. Change no product
source.

## Technical Context

**Language/Version**: TypeScript 7 (`typescript` 7.0.2), Node 26 (ADR-0012)

**Primary Dependencies**: `turbo` (new, root devDependency, exact version)

**Storage**: N/A

**Testing**: `pnpm check`; Vitest 5 per package

**Target Platform**: developer machines and CI

**Project Type**: pnpm monorepo

**Constraints**: no product source change; no test removed or skipped; no remote cache

**Scale/Scope**: 13 packages, about 30 small configuration files, one workflow file

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Checked against `.specify/memory/constitution.md`.

- **I. No site-specific or personal data**: PASS. Configuration only.
- **II. Ports and adapters**: PASS. The boundary check still runs in `pnpm check` (FR-004).
- **III. Gate every write at the tool**: N/A.
- **IV. Cite or abstain**: N/A.
- **V. Vertical slices, done in full**: PASS. One PR: tooling, CI and proof together.
- **ADRs**: implements ADR-0020 item 1. ADR-0012 item 5 (versions pinned) applies to `turbo`.

Post-design re-check: PASS.

## Design

### Dependency (FR-001)

Add `turbo` to the root `devDependencies` at an exact version: the newest 2.x release that the
workspace's pnpm release-age policy accepts. If `pnpm install` refuses the newest release for its
age, take the newest one it accepts. Do not add an exclusion to `pnpm-workspace.yaml`.

### Per-package scripts (FR-002)

| Script      | Library and server packages (`packages/*`, `apps/server`)   | `apps/web`                               |
| ----------- | ------------------------------------------------------------ | ---------------------------------------- |
| `build`     | `tsc -b`                                                     | `react-router build` (as today)          |
| `typecheck` | `tsc -p tsconfig.test.json`                                  | `react-router typegen && tsc --noEmit` (as today) |
| `test`      | `vitest run`                                                 | `vitest run`                             |
| `lint`      | `biome check .`                                              | `biome check .`                          |

`tsc -b` inside a package builds that package and its project references, as the root `tsc -b`
does today. Keep the root `tsconfig.json` with its references: `pnpm dev` uses it.

`packages/hypervisor-proxmox` keeps `test:live`, rewritten to run its own Vitest config (no
`cd ../..`). It must select the same live test file as today.

### Test type-check per package (FR-005)

- Add `tsconfig.test.base.json` at the root with the compiler options the root
  `tsconfig.test.json` has today and no `include`.
- Each library and server package gets `tsconfig.test.json`: it extends the shared file and
  includes `src/**/*.ts` and `test/**/*.ts`.
- Delete the root `tsconfig.test.json` once every package has its own.
- The per-package check resolves workspace imports to source through `customConditions`, so it
  does not need another package's `dist`. If a package's check turns out to need built output,
  declare that as a `dependsOn` in `turbo.json` and say so in the final report.

### Vitest per package (FR-005, FR-006)

- Add `vitest.shared.ts` at the root exporting the common settings: the `@infra-plane/source`
  resolve conditions (client and SSR) and `passWithNoTests`.
- Each package gets `vitest.config.ts` that merges the shared settings with what the root config
  gives that project today: `include` of `test/**/*.test.ts`, `environment: "node"`. `apps/web`
  keeps `test/**/*.test.{ts,tsx}`, `happy-dom`, `setupFiles` and `tsconfigPaths`.
- Delete the root `vitest.config.ts`, unless a root-level tool still needs it; say which.
- Record the passed and skipped totals before the first change and after the last (SC-002).

### Lint (FR-004, SC-003)

- Package `lint` is `biome check .`, using the root `biome.json`.
- A root script `lint:root` checks every file Biome covers today outside `apps/` and
  `packages/`. Register it in `turbo.json` as a root task.
- Before changing anything, record the file count `biome check .` reports at the root. Afterwards
  the per-package counts plus the root count must equal it, adjusted for files this task added
  or removed.

### Root tasks

`boundaries` and `tokens` stay root scripts and become root tasks in `turbo.json` (`//#boundaries`,
`//#tokens`), with inputs naming the script and the files it reads.

### `turbo.json` (FR-003)

| Task        | `dependsOn` | `inputs`                                              | `outputs`                 |
| ----------- | ----------- | ----------------------------------------------------- | ------------------------- |
| `build`     | `^build`    | sources, `tsconfig*.json`, package manifest, root `tsconfig.base.json` | `dist/**`, `dist-test/**`, `build/**`, `*.tsbuildinfo` where emitted |
| `typecheck` | see above   | sources, tests, `tsconfig*.json`, root shared configs | none                      |
| `test`      | none unless a test needs built output | sources, tests, `vitest.config.ts`, root `vitest.shared.ts` | none |
| `lint`      | none        | package files, root `biome.json`                      | none                      |

Check where `tsc -b` writes its build-info files and list them as outputs, or a cache restore
will leave `tsc -b` thinking the package is stale. Verify by: build, delete `dist`, restore from
cache, run `tsc -b` again, and confirm it does no work.

`apps/web`'s `typecheck` runs `react-router typegen`, which writes `.react-router/`. Declare it
as an output of that task.

### Root scripts (FR-004)

```jsonc
"lint": "turbo run lint lint:root",
"typecheck": "turbo run typecheck build",
"test": "turbo run test",
"check": "turbo run lint lint:root boundaries tokens build typecheck test"
```

The exact task list may differ; the gates in FR-004 may not. `dev`, `e2e`, `format` and the
`demo:*` scripts are unchanged. `dev` still runs `tsc -b` at the root.

### CI (FR-007)

In `.github/workflows/ci.yml`, job `check`: restore and save `.turbo` with `actions/cache`,
pinned by commit SHA with a version comment, keyed on the lockfile hash and the commit SHA with a
restore key on the lockfile hash. Resolve the SHA with
`git ls-remote https://github.com/actions/cache`. If the lookup is blocked, stop and report it;
do not guess a SHA and do not use a floating tag.

### Image (FR-008, FR-009)

The `Dockerfile` build stage runs `pnpm exec tsc -b && pnpm -r build`. With per-package `build`
scripts, `pnpm -r build` now also runs `tsc -b` in each package. Replace the line with one
`turbo run build` (or keep it if it still produces the same output; say which). Add `.turbo` to
`.gitignore` and `.dockerignore`. The implementer cannot build the image locally; CI's `e2e` job
proves it.

## Out of scope

- `turbo prune`, remote caching, any change to the release workflow.
- Moving or renaming any package (TASK-32 to TASK-34).
