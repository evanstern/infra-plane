# Plan 156

- `apps/web/app/lib/entity-tabs.ts`: `PRIMARY_TABS` per kind, `splitTabs(kind, shown)`; keep `visibleTabs`.
- `apps/web/app/lib/tree.ts` (or where `findState` lives): an exported `needsAttention(flag)` if none exists.
- `apps/web/app/components/shell/entity-tab-bar.tsx` (new): wide tab row + More dropdown (shadcn
  `DropdownMenu` from `@infra-plane/ui`), dots, roving focus; the narrow Section menu.
- `apps/web/app/components/shell/entity-frame.tsx`: render `EntityTabBar` in place of the inline nav.
- Tests: unit tests for `splitTabs` and `needsAttention`; a component test for the bar (More label when
  current, dot only on attention); e2e for a VM deep link under More; fix e2e walks that click moved tabs.
- Docs: SPEC.md 7.2, `docs/help` notes naming entity tabs.
