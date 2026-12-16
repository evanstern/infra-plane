# Spec 156: Entity tabs: the most used tabs, a More menu, and a dot where something needs attention

Card: TASK-186. Decision: `docs/decisions/task-158-declutter-estate-pages.md` (Q2, and round 2 for the
stack). Mock-up: `docs/design/declutter/phase-4/round-1/index.html` (VM tabs, `NEW_TABS` in
`src/option.mjs`) and `phase-4/round-2/index.html` (stack tabs). Rules: `docs/design/declutter/PHASES.md`.

## What is built

1. **A primary list per kind.** `apps/web/app/lib/entity-tabs.ts` gains the five most used tab ids per
   kind, in display order. Every other tab the entity shows goes under **More**, in `ENTITY_TABS` order.
   - vm: Overview, Backups, Snapshots, Changes, Health. More: Resources, Logs, Docs.
   - stack: Overview, Changes, Health, Logs. More: Dependencies, Secrets.
   - service: Overview, Backups, Health, Changes, Logs. More: Dependencies, Secrets, Routes,
     DNS records, Docs.
   - node, share, engine, device: every tab is primary (five or fewer); no More menu.
   A pure helper `splitTabs(kind, shown)` returns `{ primary, more }`, both filtered by `shown` exactly as
   `visibleTabs` is today: a tab with nothing behind it stays hidden, and a hidden primary tab is not
   replaced from More. When `more` is empty, no More control is drawn.
2. **The More menu** (wide layout) is a button at the end of the tab row that opens a menu of links. When
   the current tab is under More, the button reads `More: <tab label>`, carries the active underline and
   `aria-current="page"`. Roving focus (arrows, Home, End) covers the tab links and the More button.
3. **The attention dot.** A tab shows a small dot, not a pill, only when its flag needs attention: the
   flag's state resolves (via the existing state table used by `lib/tree.ts`, `findState`) to the
   `danger` or `action` hue. Any other flag shows nothing. The dot has `title` and screen-reader text
   "needs attention". A More item with a dot also puts a dot on the More button.
4. **Narrow layout** (under 700 px) keeps the one "Section: <tab>" menu, listing primary tabs, a
   separator, then the More tabs; dots show there too.
5. **Routes do not change.** Every tab keeps its path, so deep links and Back work, including a tab under
   More (`/estate/vms/<id>/logs` opens Logs with the More button marked current).
6. Keep the change inside the tab row: put the tab bar in its own component
   (`apps/web/app/components/shell/entity-tab-bar.tsx`) rendered by `entity-frame.tsx`. TASK-185 (another
   lane) is rewriting the frame's head at the same time; do not touch the head.

## Acceptance

- SC1. A VM shows five tabs and a More menu holding Resources, Logs and Docs (AC1).
- SC2. A tab shows a dot only for an attention flag; no pills on tabs (AC2).
- SC3. Each existing tab route still opens its tab, including one under More (AC3). e2e walks that click
  a tab now under More open the More menu first; no test is skipped.
- SC4. `docs/design/product/SPEC.md` section 7.2 amended for the five tabs, More and the dot; help notes
  under `docs/help` updated where they describe the tab row.
- SC5. `pnpm check` green.
