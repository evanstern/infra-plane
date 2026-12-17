# Plan 144

- apps/web/app/routes/plans.tsx (+ its loader/API query if counts need a status-count endpoint: prefer one list call with counts from GET /api/plans if available, else count client-side over the loaded page and say so).
- SectionTabs (shared) as described in the spec.
- Tests: apps/web plans list tests; e2e specs reading /plans.
- Screenshots: /mnt/project-files/declutter-build/task-179/.
