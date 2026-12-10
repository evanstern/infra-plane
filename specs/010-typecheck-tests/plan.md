# Implementation Plan: `pnpm check` type-checks test files

**Branch**: `task-18-typecheck-tests` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/010-typecheck-tests/spec.md`

## Summary

Add one root `tsconfig.test.json` that type-checks `src` and `test` of every package and
`apps/server` without emitting, resolving workspace imports to source. Extend the root
`typecheck` script to run it and the web app's `typecheck` script. Fix every error both report.

## Technical Context

**Language/Version**: TypeScript 7 (`typescript` 7.0.2), Node 26 (ADR-0012)

**Primary Dependencies**: none new

**Storage**: N/A

**Testing**: `pnpm check`; vitest unchanged

**Target Platform**: developer machines and CI (`.github/workflows`, which runs `pnpm check`)

**Project Type**: pnpm monorepo

**Constraints**: no emitted-file change; no `any` or suppression comments to silence errors

**Scale/Scope**: about 27 errors in about 18 test files, two config files, one script line

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Checked against `.specify/memory/constitution.md` v1.0.0.

- **I. No site-specific or personal data**: PASS. Config and test types only.
- **II. Ports and adapters**: PASS. No port changes; tests that implement ports become checked
  against them, which strengthens the principle.
- **III. Gate every write at the tool**: N/A.
- **IV. Cite or abstain**: N/A.
- **V. Vertical slices, done in full**: PASS. One PR, tooling plus fixes.
- **ADRs**: none affected.

Post-design re-check: PASS.

## Design

### Root `tsconfig.test.json` (FR-001, FR-003)

```jsonc
{
  "extends": "./tsconfig.base.json",
  "compilerOptions": {
    "composite": false,
    "declaration": false,
    "declarationMap": false,
    "sourceMap": false,
    "incremental": false,
    "noEmit": true,
    "customConditions": ["@infra-plane/source"]
  },
  "include": [
    "packages/*/src/**/*.ts",
    "packages/*/test/**/*.ts",
    "apps/server/src/**/*.ts",
    "apps/server/test/**/*.ts"
  ]
}
```

- `customConditions` makes `@infra-plane/core` and `@infra-plane/core/test/contract` resolve to
  their `.ts` sources, the same resolution vitest uses. Tests therefore type-check against current
  source, not a stale `dist`.
- `src` is included alongside `test` because tests import `../src/*.js`; it is checked twice
  (here and by `tsc -b`), which is cheap.
- If `customConditions` is rejected under `moduleResolution: nodenext` by this TypeScript
  version, the implementer records the error and uses `"paths"` mapping each
  `@infra-plane/<pkg>` (and `@infra-plane/core/test/contract`) to its source entry instead.
  Either way, imports must resolve to source.

### Scripts (FR-001, FR-002, FR-005)

Root `package.json`:

```json
"typecheck": "tsc -b && tsc -p tsconfig.test.json && pnpm --filter @infra-plane/web typecheck"
```

`pnpm check` already calls `pnpm typecheck`, and CI already runs `pnpm check`. No workflow edit.
The web `typecheck` script (`react-router typegen && tsc --noEmit`) already includes
`test/**/*` in `apps/web/tsconfig.json`.

### Error fixes (FR-004)

Fix each reported error at its cause, preferring, in order: correct the test's value or type;
add a narrowing assertion the test should have had (`expect(x).toBeDefined()` then a
non-null-safe access, or an explicit guard); type a helper's parameter correctly. Where a test
error reveals a real code defect, fix the code and note it on the card. No `any`, `as unknown as`,
`@ts-ignore`, or blanket `@ts-expect-error`.

## Project Structure

```text
tsconfig.test.json                 (new)
package.json                       (typecheck script)
packages/*/test/**/*.ts            (type fixes)
apps/server/test/**/*.ts           (type fixes)
apps/web/test/**/*                 (type fixes)
```

## Complexity Tracking

None.
