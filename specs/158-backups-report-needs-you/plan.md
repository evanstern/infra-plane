# Plan 158

- `apps/web/app/lib/report-shape.ts` (new, shared with TASK-191): the report sentence helper, the
  Needs you / All tab state from `?tab=`, and a `ReportRow`-agnostic "what is wrong" joiner.
- `apps/web/app/lib/backup-flags-words.ts` (new): flags -> words, most urgent first; unit tested.
- `apps/web/app/components/reports/report-frame.tsx` (new, reused by TASK-191): sentence, folded sources
  line with down-source alert, Needs you / All tabs, empty Needs you text.
- `apps/web/app/routes/estate.reports.backups.tsx`: rows built on the frame.
- Tests: unit (words, sentence, tab default); component test; e2e walk of the report.
- Docs: `docs/help` report note; SPEC.md reports section.
