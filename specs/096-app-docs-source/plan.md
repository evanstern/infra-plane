# Plan: App docs wiki and read tools (revision 2)

**Task:** TASK-123 · **Spec:** [spec.md](spec.md)

## Files

- `docs/adr/0081-bundled-app-docs-source.md`: rewrite to the wiki + tools decision, Accepted
  (title "Bundled app docs as a wiki the assistant reads through tools"); README row updated.
- `docs/help/`: INDEX.md, overview, page / task / concept notes (D2). Real UI labels from apps/web.
- `packages/core/src/ports/wiki.ts` (+ export), `OperationEvidence.document`, tool-loop chunk kind
  in `packages/core/src/app/qa-tools.ts`, `packages/core/src/app/operations/docs.ts` (three
  operations, registered), assist base set in `assist/profiles.ts`, `OperationServices.wikis`
  (a name → WikiPort map), rule 12 in `qa-prompts.ts` (keyed on the docs tools being offered).
- Remove the passive source: `APP_DOCS_SOURCE_NAME` wiring from the Qa source set.
- `packages/wiki-folder/` (git mv from `packages/source-app-docs`, rename package
  `@infra-plane/wiki-folder`; `scripts/check-boundaries.mjs` updated; lockfile only renames the
  workspace link: `env -u npm_config_manage_package_manager_versions -u CI pnpm install`, check diff).
- `apps/server`: wire the wiki into services; startup logs `validate()` problems; config unchanged
  except meaning; Dockerfile / .dockerignore keep copying `docs/help`.
- Cedar authz (`IP_AUTHZ=cedar`): map the new operations if read operations need entries.
- `packages/llm-fake/src/demo.ts`: how-to tool steps (D6); remove the passive how-to branch.
- `evals/golden/demo.json`, `docs/deploy.md`, `docs/qa-retrieval.md`.

## Tests (first)

- wiki-folder: front matter parse, link parse (`[[a]]`, `[[a#S]]`, `[[a|alias]]`), index, search
  ranking and stop words, read with section and outgoing links, not-found, validate() each rule over
  bad fixtures; the real `docs/help` validates with zero problems.
- core: the three operations (inputs, not-found refusal, wiki default); a `docs_read` result becomes a
  `document` chunk with version and item id; index/search produce no citable chunk; rule 12 only when
  the tools are offered; base set includes them only when a wiki is configured.
- server: IP_APP_DOCS off removes the tools; the passive source is gone.
- eval: `how-to-create-schedule` passes through the tool path; `pnpm eval:demo` within thresholds.
