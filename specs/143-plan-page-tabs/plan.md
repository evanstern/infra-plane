# Plan 143

- `packages/ui/src/components/ds/plan-card.tsx`: brief head, facts, buttons slot, tabs; destructive layout.
- `packages/ui/src/lib/format-json.ts` (new) + `JsonBlock` component; replace JSON renders.
- `apps/web/app/routes/plans.$id.tsx`: hash-selected tab, wiring.
- Step labels: a map from step kind to plain words (reuse any existing label map).
- `docs/design/product/SPEC.md` §8.1 amendment; `docs/help` plan page note.
- Tests in packages/ui and apps/web; e2e specs that read plan page sections.
- Screenshots to /mnt/project-files/declutter-build/task-160/.
- Tabs: a shared `SectionTabs` in `packages/ui/src/components/ds/section-tabs.tsx` (ARIA tablist,
  arrow keys, optional count per tab, optional URL hash sync). Lane B builds the same component for
  TASK-181 and TASK-163; keep this name and API so the second to merge reconciles cleanly.
