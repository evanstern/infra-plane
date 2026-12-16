# Plan 157

- `apps/web/app/lib/backup-sentence.ts` (new): a pure function from the subject data (+ drills view) to
  the sentence parts; unit tested for backed up / not scheduled / never proved / stale / failed check.
- `apps/web/app/components/backup-subject.tsx`: brief (sentence + buttons), the list of `<details>`
  rows, the orphan-proof line, the footer; remove the Restore proofs and Schedule cards.
- `apps/web/app/components/backups/drills-section.tsx`: split into a data hook (`useDrills(subject)`) and
  small parts the view uses (the drill button, "What a drill checks"); delete the standalone section.
- `estate.vms.$vmid.backups.tsx`, `estate.services.$service.backups.tsx`, `estate.reports.backups.$key.tsx`:
  render the one view.
- Tests: unit for the sentence; component tests; e2e walks that read the proofs table or Drills heading.
- Docs: `docs/help` Backups notes; SPEC.md subject backups section.
