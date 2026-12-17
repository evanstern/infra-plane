# Plan 160

- `apps/web/app/lib/vm-overview.ts` (new): pure helpers for the stack row words and the disk line; unit tested.
- `estate.vms.$vmid._index.tsx`: What runs here, the disk `<details>`, State card removed.
- `estate.vms.$vmid.tsx`: pass `flags` (health, backups) to `EntityFrame`; move any lost State fact into Details.
- Tests: unit, route/component tests, e2e VM walks; help note; SPEC.md.
