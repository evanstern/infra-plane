# Implementation Plan: Shared UI and configuration packages

**Branch**: `claude/project-thread-o9bi5v` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/026-ui-config-packages/spec.md`

## Summary

Phase 1 creates `packages/ui` and moves the primitives, the design-system components, their
helpers, their tests and the token styles into it with `git mv`, then repoints the web app.
Phase 2 creates `packages/config` and moves the shared TypeScript, Vitest and Biome settings
into it. Nothing visible changes.

## Technical Context

**Language/Version**: TypeScript 7, React 19, Tailwind CSS 4, Vite 8, React Router 8

**Primary Dependencies**: none new. Dependencies that only the moved files use move from
`apps/web/package.json` to `packages/ui/package.json` at the same versions.

**Testing**: Vitest with happy-dom in the UI package (same settings the web app uses);
Playwright e2e in CI

**Constraints**: no visual or behavioural change; file and export names kept

**Scale/Scope**: about 17 component files, 3 helper modules, 2 style files, about 9 test files
moved; about 30 import sites repointed; about 45 configuration files repointed in Phase 2

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- **I. No site-specific or personal data**: PASS. Moves only.
- **II. Ports and adapters**: PASS. The UI package may import the contract package only
  (FR-003); the boundary check is extended to say so.
- **III, IV**: N/A.
- **V. Vertical slices, done in full**: PASS. One PR.
- **ADRs**: implements the package layout of ADR-0020 and the home ADR-0019 names.

Post-design re-check: PASS.

## Design

### Before anything moves

Build the web app on the untouched branch and keep a copy of the client CSS
(`apps/web/build/client/assets/*.css`) outside the repository. Record per-package test counts
and the Biome file count. These are the baselines for SC-002, SC-003 and SC-005.

### `packages/ui`

```
packages/ui/
  package.json       @infra-plane/ui, private, type module
  components.json    shadcn configuration for this package
  tsconfig.json      noEmit, jsx react-jsx, bundler resolution (modelled on apps/web/tsconfig.json)
  vitest.config.ts   happy-dom, setup file, .test.tsx included
  src/
    components/ui/*.tsx      moved from apps/web/app/components/ui
    components/ds/*.tsx      moved from apps/web/app/components/ds
    lib/utils.ts             moved
    lib/states.ts            moved
    lib/format.ts            moved; gains formatTime and planPath from apps/web/app/lib/api.ts
    styles/tokens.css        moved
    styles/theme.css         the `@custom-variant dark` rule and the `@theme inline` block cut
                             from apps/web/app/app.css, plus any other rule there that styles
                             moved components
    styles/contrast-pairs.json   moved
  test/                      the moved component tests and their setup file
```

- **Exports.** Source only, no build output:

  ```jsonc
  "exports": {
    "./components/*": "./src/components/*.tsx",
    "./lib/*": "./src/lib/*.ts",
    "./styles/*": "./src/styles/*"
  }
  ```

- **Scripts.** `build` is a no-op that prints one line (the package has no output; the script
  exists so the graph is uniform). `typecheck` is `tsc --noEmit`. `test` is `vitest run`. `lint`
  is `biome check .`.
- **Imports inside the package** are relative. The `~/` alias is not used in `packages/ui`.
- **Helpers.** `formatTime` and `planPath` move into `packages/ui/src/lib/format.ts`;
  `apps/web/app/lib/api.ts` re-exports them so app call sites need no change beyond the ones this
  task already touches. Types the components took from `api.ts` (`PlanDetail`, `AuditEntry`,
  `VerifyResult`) are imported from `@infra-plane/contracts`. `useTimeFormat` moves with
  `format.ts`; if it depends on app-only state, keep the hook's provider in the app and move
  only the context and hook, and say so.
- **`lib/theme.ts`** and the theme toggle stay in the web app unless a moved component imports
  them.
- **Fonts.** `apps/web/app/styles/fonts.css` stays in the web app.
- **`apps/web/app/app.css`** becomes: `@import "tailwindcss"`, the fonts import, imports of
  `@infra-plane/ui/styles/tokens.css` and `@infra-plane/ui/styles/theme.css`, a Tailwind
  `@source` line pointing at `packages/ui/src`, and whatever app-only rules remain. Keep the
  resulting cascade order identical to today's.
- **Web bundling.** A linked workspace package is bundled by Vite by default. Confirm that the
  server build contains the UI code (search `apps/web/build/server` for a design-system
  component name) and that `ssr.test.ts` passes. If Vite externalizes it, add
  `ssr.noExternal: ["@infra-plane/ui"]` in `apps/web/vite.config.ts`.
- **shadcn.** `packages/ui/components.json` carries today's settings with aliases that resolve
  inside the package. `apps/web/components.json` stays and points its `ui` and `utils` aliases at
  `@infra-plane/ui`, following shadcn's monorepo layout. Do not run `shadcn add` in this task.
- **Tests.** Move each test whose subject is a moved component or helper. Tests of app routes,
  the Q&A conversation, sign-in, SSR and the theme toggle stay in `apps/web/test`.
- **Token check.** `scripts/check-tokens.mjs` reads `tokens.css`, `contrast-pairs.json` and
  `states.ts` from `packages/ui/src`, and scans both `packages/ui/src` and `apps/web/app`.
  Update the `//#tokens` inputs in `turbo.json`.
- **Boundary check.** `scripts/check-boundaries.mjs` gains a block: `packages/ui` may import
  `@infra-plane/contracts` and no other workspace package. Update `//#boundaries` inputs.
- **Docs.** Update paths in `docs/design/design-system/*.md` that name moved files, by search.
  Do not regenerate round-1 material.

### `packages/config`

```
packages/config/
  package.json           @infra-plane/config, private; exports the files below
  tsconfig/base.json     moved from tsconfig.base.json
  tsconfig/test.json     moved from tsconfig.test.base.json
  vitest/shared.ts       moved from vitest.shared.ts
  biome/base.json        the rules of the root biome.json
```

- Every package adds `@infra-plane/config` as a `workspace:*` devDependency and extends
  `@infra-plane/config/tsconfig/base.json` and `…/tsconfig/test.json`; each `vitest.config.ts`
  imports `@infra-plane/config/vitest/shared`.
- The root `tsconfig.json` (project references) stays at the root.
- Root `biome.json` and `biome.root.json` stay and extend `packages/config/biome/base.json`.
  Keep `files.includes` where Biome requires it to be (root). The file counts must not change.
- Tailwind 4 is configured in CSS, so the shared Tailwind configuration is
  `packages/ui/src/styles/theme.css`; `packages/config` holds no Tailwind file. Say so in the
  package's README line.
- `turbo.json`: replace the `$TURBO_ROOT$/tsconfig.base.json`, `tsconfig.test.base.json`,
  `vitest.shared.ts` and `biome.json` inputs with the new paths. The config package's no-op
  `build` task lists its files as inputs, so `dependsOn: ["^build"]` carries a change to every
  dependent. Prove it: touch `packages/config/tsconfig/base.json`, run `pnpm check --continue`,
  confirm every package's `build` and `typecheck` re-run, and revert.
- `tsc -b` project references and `tsconfig.tsbuildinfo` behaviour must be unchanged; verify as
  spec 024 did (delete `dist`, restore from cache, `tsc -b` does no work).
- The `Dockerfile` copies `packages/*/package.json` by glob; check that the runtime image does
  not need the UI or config package at run time, and that `pnpm install --prod` still succeeds
  with them present. CI's e2e job proves the image.

## Out of scope

- AI Elements patterns, `useChat` (TASK-36). Splitting the server (TASK-34).
- Any restyle, rename of a component, or change to a token value.
