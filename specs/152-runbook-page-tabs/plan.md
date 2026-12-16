# Plan 152

- `apps/web/app/components/runbooks/runbook-page.tsx`: brief, start block / bands, guard dialog,
  auto-run of reads, tabs, one-line step rows. Split into small components in
  `apps/web/app/components/runbooks/` if the file grows past ~400 lines (e.g. `runbook-brief.tsx`,
  `runbook-step-row.tsx`, `open-run-dialog.tsx`).
- `apps/web/app/routes/agents.runbooks.$id.tsx`: loader already gives runbook, runs and the selected run.
- `packages/ui/src/components/ds/section-tabs.tsx` if absent (shared API above).
- No server or contract change expected (`toNextWrite` exists). If one is needed, stop and report.
- Tests: `apps/web/test/*runbook*`, `e2e/runbooks.spec.ts`, any e2e that clicks "Run to next write" or
  "Run step".
- Help: `docs/help/*` notes naming the runbook buttons, `docs/runbooks.md`.
