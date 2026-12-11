# Implementation Plan: App shell and route map

**Branch**: `claude/project-thread-moenit` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)
**Task**: TASK-97 | **Runbook**: `docs/design/product-build-sweep-2026-12-11-runbook.md`, lane A

## Summary

Replace the flat seven-link header with the product shell: a section list with availability,
a user menu, header slots for later cards, an estate tree on Estate and entity pages, an entity
frame with tabs as nested routes, the route map of SPEC §5.7 with 301 redirects, and the
responsive rules of SPEC §5.6 (without the panel rules).

## Technical Context

React Router 8 (framework mode, SSR, `app/routes.ts` config), shadcn/ui on Radix (menus,
dropdown, sheet/dialog for drawers), Tailwind, `@infra-plane/ui` (Signal: `StatusBadge`,
`CountText` from TASK-101, `states.ts`), Vitest + Testing Library for web, Playwright e2e in CI.

## Design

### Modules (new, in `apps/web/app/`)

- `lib/sections.ts`: `SECTIONS` — ordered `{ id, label, to, available, count? }` for Inbox,
  Estate, Plans, Timeline, Agents. `available` is a plain boolean per entry (Inbox false, Estate
  true, Plans true, Timeline: true only if `routes.ts` already has `timeline` when this is built,
  else false, Agents false). `landingPath()` returns the first available entry's `to` (D2).
  `sectionFor(pathname)` maps a path to its section (estate for `/estate/**`).
- `lib/user-menu.ts`: the user-menu entries (Audit, Agent keys, Settings), same availability
  idea; Sign out is the form post as today.
- `lib/entity-tabs.ts`: `ENTITY_TABS: Record<"node" | "vm", { id, label, path }[]>` in SPEC §7.2
  order. VM: overview (index), backups, snapshots (SPEC §7.2 order). Node: overview. A tab's visibility is decided
  by the entity frame's loader data (`tabs: string[]` of ids that have content), not by the list.
  Document at the top of the file how a card adds a tab: add an entry here and a child route in
  `routes.ts`.
- `lib/tree.ts`: pure `buildEstateTree(inventory, backupStates) → TreeNode` and
  `topFlag(states[])` per D7, with unit tests.
- `components/shell/`: `header.tsx` (skip link, wordmark, `CommandBarSlot` and `AssistantSlot`
  as empty named slots, top bar, theme toggle, user menu), `top-bar.tsx` (links with
  `aria-current`, collapse into a menu button 1000–1279 px, hidden under 700 px),
  `bottom-tabs.tsx` (under 700 px), `user-menu.tsx` (Radix dropdown from the operator name),
  `estate-tree.tsx` (WAI-ARIA tree: roving focus, arrows expand/collapse, Enter navigates;
  compact `StatusBadge` for the flag), `tree-drawer.tsx` (Radix dialog/sheet, closes on choice
  and Escape), `entity-frame.tsx` (breadcrumb, Tree button under 1000 px, kind icon, mono name,
  pills, actions slot, tab list with roving focus / Home / End; under 700 px a "Section: <tab>"
  menu button of radio items).
- `shell.tsx` becomes the composition: header, optional tree column (only when
  `sectionFor(pathname) === "estate"`), `<main id="main">`. Keep the Ask fill layout as today.

### Routes (`app/routes.ts`)

```
index → routes/home.tsx            (loader: redirect(landingPath(), 302))
estate                              → routes/estate.tsx (today's Inventory view, titled Estate)
estate/nodes/:node                  → routes/estate.nodes.$node.tsx (layout: entity frame)
  index                             → routes/estate.nodes.$node._index.tsx
estate/vms/:vmid                    → routes/estate.vms.$vmid.tsx (layout: entity frame; loader finds the VM, decides tabs)
  index                             → routes/estate.vms.$vmid._index.tsx (Overview: state, actions)
  snapshots                         → routes/estate.vms.$vmid.snapshots.tsx
  backups                           → routes/estate.vms.$vmid.backups.tsx (the built subject page for vm:<id>)
estate/reports/backups              → routes/estate.reports.backups.tsx (today's Backups page)
estate/reports/backups/:key         → routes/estate.reports.backups.$key.tsx (built subject page; service keys)
settings                            → routes/settings.tsx
vms/:vmid, backups, backups/:key    → redirect modules (301, keep query string) per spec D3
plans, plans/:id, ask, ask/:id, conversations, audit, agent-keys, design → unchanged
```

Move the built page code; do not duplicate it. Shared view pieces of the old VM page and the
backup subject page become components the tab routes import. Every link inside the app that
points at an old address is updated to the new one (grep for `"/vms/`, `"/backups`, `to="/"`).

### Data

- Root loader adds the pending-plan count (existing plans list call, filtered to pending; on
  error, omit the count, D11).
- The tree needs inventory and backup states. Load them in the `estate` and entity layout
  loaders (not the root), from the existing API calls (`getInventory`, the backups list). Live
  inventory updates (`useLiveInventory`) keep working on the Estate page.

### Responsive

Tailwind breakpoints at 700, 1000 and 1280 px (add custom screens in the web app's Tailwind
config if the defaults differ). The tree column shows at `min-width: 1000px` on estate pages;
under it the Tree button and drawer. Top bar full from 1280; 1000–1279 Inbox link (when
available) plus a menu button labelled with the current section or "More"; under 700 the bottom
tab bar.

### Tests

- Unit (vitest, `apps/web/test/`): `sections` (order, availability, landing path, sectionFor),
  `entity-tabs` order, `tree` (build, top flag order), header (aria-current, count text, user
  menu contents, skip link), entity frame (tabs hidden when empty, roving focus keys), redirects
  (each old address → new, query kept).
- e2e (`e2e/`): update specs that use old addresses; add `e2e/shell.spec.ts`: walk of every
  address in spec US2; header overlap check at 1600/1440/1280/820/390 (no two visible header
  controls' bounding boxes intersect); tree drawer open/close with Escape under 1000 px; tab
  navigation and Back. Implementers do not run e2e; CI does.

## Constitution Check

- No new data source, no new endpoint, no write path changes. Pass.
- Placeholders only in fixtures. Pass.
- Signal: states only through `StatusBadge`/`states.ts`; no new colour; token check passes. Pass.
