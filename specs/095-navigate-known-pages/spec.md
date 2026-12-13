# Feature spec: The assistant navigates only to pages that exist; jump to a VM by id

**Task:** TASK-119 · **Spec:** 095 · **Created:** 2026-12-12 · **Status:** ready to build

## Why

Live test 5: the operator typed "Jump to vm-<id>" in the command bar. No Go to result matched, so the
text went to the assistant. It called the navigate intent with a path it composed, `/estate/vm/<id>`,
where the app uses `/estate/vms/<id>`. The intent succeeded and the browser showed a 404. The navigate
operation (`packages/core/src/app/operations/ui.ts`) accepts any app path; nothing checks it against
the route table.

## What changes

### D1. One shared list of app page patterns

- `packages/contracts` exports `APP_PAGE_PATTERNS`: the page paths the web app serves, as patterns
  with `:param` segments (for example `/estate/vms/:vmid`, `/estate/vms/:vmid/:tab`, `/inbox`),
  and `matchAppPage(path)` -> the matched pattern or null (query string and hash ignored; trailing
  slash tolerated; params match one non-empty segment).
- A web test reads `apps/web/app/routes.ts` (the route config) and fails when a page route is missing
  from `APP_PAGE_PATTERNS` or a pattern has no route, so the list cannot drift. Non-page routes
  (resource routes, API, auth callback) are excluded by an explicit list in the test.
- Tab segments: where a tab param is constrained by a registry (`lib/entity-tabs.ts`), `matchAppPage`
  only needs to accept the segment shape; the tab registry is not duplicated.

### D2. navigate refuses an address no page serves

- `ui.navigate` (and any other intent that takes a path) checks `to` with `matchAppPage`. No match:
  the step is refused (state `refused`, summary `page not found`), nothing is sent to the browser,
  and the tool result tells the model: "no page serves <path>; use the entity form, or one of:
  <top-level sections>". The answer then says the page was not found (one sentence; tested on what
  reaches the model).

### D3. Navigate by entity key

- The navigate intent input gains an alternative to `to`: `entity: { kind, key, tab? }`, with kinds
  the entity tabs registry and tree know (vm, node, stack, service, plan, ... whatever has a page;
  list them from the existing route patterns). Exactly one of `to` and `entity` is given (zod
  refine). Core resolves the entity to its path through one map in contracts beside
  `APP_PAGE_PATTERNS` (`entityPagePath(kind, key, tab?)`), then checks it like D2.
- The tool description tells the model to prefer `entity` for entity pages and use `to` for
  sections only. The browser receives a resolved path, so the web side does not change for this.
- Optional existence check: when a service can confirm the entity (for a VM, the inventory), an
  unknown key is refused as `not found: vm <key>`. If no read is available in that code path, skip
  it; the page itself handles an unknown id.

### D4. Command bar: jump to a VM by id

- A command bar query that names a VM by id, with or without a leading verb (`jump to`, `go to`,
  `open`, `show`) and with or without a `vm-` / `vm ` prefix (case-insensitive), lists that VM under
  Go to, matched by numeric id as well as by name. Queries that match no VM behave as today.

## Acceptance (from the card)

1. A navigate intent whose address no page serves is refused, and the answer says the page was not
   found.
2. The assistant reaches an entity page by entity key, not by a path it composes.
3. A command bar query that names a VM by id, with or without a verb such as "jump to", lists that
   VM under Go to.
4. A test reproduces the live case: a navigate intent with a misspelled entity path.
