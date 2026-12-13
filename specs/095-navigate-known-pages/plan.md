# Plan: Navigate known pages

**Task:** TASK-119 · **Spec:** [spec.md](spec.md)

## Files

- `packages/contracts/src/app-pages.ts` (new, exported): `APP_PAGE_PATTERNS`, `matchAppPage`,
  `entityPagePath`; navigate input schema gains `entity` (where `uiIntentInputSchemas` lives).
- `packages/core/src/app/operations/ui.ts` and the tool-phase UI-intent branch in
  `packages/core/src/app/qa-tools.ts`: resolve entity, check the path, refuse with `page not found`.
- `apps/web/test/app-pages.test.ts` (new): routes.ts vs `APP_PAGE_PATTERNS`.
- `apps/web/app/components/command-bar/*`: verb and prefix stripping, VM id match.
- Server goldens pinning the navigate tool schema/description: regenerate, check the diff.

## Tests (first)

- contracts: `matchAppPage` (exact, params, tabs, query/hash, trailing slash, misses such as
  `/estate/vm/101`); `entityPagePath` per kind; schema refine (exactly one of to/entity).
- core: the live case — navigate `{to: "/estate/vm/101"}` is refused with `page not found` and no
  intent is emitted; `{entity: {kind: "vm", key: "101"}}` emits `/estate/vms/101`.
- web: routes sync test; command bar "Jump to vm-9001", "go to 9001", "VM 9001", "9001" list the VM
  under Go to; e2e (command bar spec) one case: typing "jump to vm-<demo id>" shows the VM under Go to.
