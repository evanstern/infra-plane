# Plan 145

- Find where Timeline entries are built (packages/core timeline service, apps/api route) and group plan events by plan id there; add a grouped entry kind to the contract (packages/contracts) with the events list.
- apps/web/app/routes/timeline.tsx: the plan row and its in-place events.
- Tests: core grouping, API, web; e2e timeline specs.
- Screenshots: /mnt/project-files/declutter-build/task-180/.
