# Plan 153

- `apps/web/app/components/runbooks/runbook-step-row.tsx`: in-step plan (preview, facts, buttons, band, fine
  print, running and output states). Split out `runbook-step-plan.tsx` if it grows.
- `apps/web/app/components/runbooks/runbook-page.tsx`: auto-fetch the waiting write step's preview after reads
  stop (and on load of an open run); the propose → match → approve → apply sequence; refresh the run after.
- `apps/web/app/lib/runbooks.ts`: the match check (pure function, unit tested) and helpers.
- Reuse `PlanActions` / the approved band from `packages/ui/src/components/ds/plan-actions.tsx` (TASK-162).
- Server: none expected. If the plan detail lacks the fields the match needs (resolved text, host, account),
  read them from the plan's params as the plan page does; do not change the gate.
- Docs: ADR-0132 (written by the orchestrator), `docs/adr/README.md`, `docs/runbooks.md`, `docs/help/*`.
- Tests: `apps/web/test/runbooks.test.tsx`, a server/core test for SC2 if none covers it, `e2e/runbooks.spec.ts`.
