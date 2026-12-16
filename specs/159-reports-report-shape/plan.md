# Plan 159

- One words module per report in `apps/web/app/lib/` (`health-words.ts`, `storage-words.ts`, `drift-words.ts`,
  `hygiene-words.ts`, `expiry-words.ts`), each unit tested, reusing `report-shape.ts`.
- Rewrite `estate.reports.{health,storage,drift,hygiene,expiry}.tsx` on `ReportFrame`; extend the frame only
  where a report needs it (e.g. a second list under All for SSH keys), keeping the Backups report working.
- Tests and e2e walks per report; `docs/help` notes; SPEC.md reports section.
