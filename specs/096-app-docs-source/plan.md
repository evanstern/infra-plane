# Plan: App docs source

**Task:** TASK-123 · **Spec:** [spec.md](spec.md)

## Files

- `docs/adr/0081-bundled-app-docs-source.md` (Proposed) + README index row.
- `docs/help/*.md`: the operator guides (read apps/web routes and components for real labels).
- `packages/source-app-docs/` (new package, same layout and scripts as another source package such as
  `packages/source-akashic`; add to the workspace, turbo picks it up; respect dependency boundaries
  checked by `pnpm check`): adapter + tests over a fixture folder.
- `apps/server`: config `IP_APP_DOCS` (on|off, default on, zod-checked), app version for the source
  version, wiring into the Qa sources (and the eval demo runner if it builds its own sources).
- `Dockerfile`: copy `docs/help`.
- `packages/core/src/app/qa-prompts.ts`: the D4 rule (next free number), added when an app-docs
  chunk is supplied.
- `apps/web`: source label "App docs" if labels are mapped by source name.
- `evals/golden/demo.json`, `docs/deploy.md`, `docs/qa-retrieval.md` (one paragraph).

## Tests (first)

- adapter: front matter, section split, ids, search ranking, fetch with Page line, version.
- server: config default on, off removes the source; startup error names the doc page on a bad value.
- core: the D4 rule appears only with an app-docs chunk.
- eval: the new case passes in `pnpm eval:demo`.
- Lockfile: a new workspace package adds only workspace links to pnpm-lock.yaml (`env -u
  npm_config_manage_package_manager_versions -u CI pnpm install`, never CI=true); check the diff.
