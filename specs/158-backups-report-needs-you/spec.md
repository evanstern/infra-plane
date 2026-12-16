# Spec 158: Backups report: one sentence, Needs you and All, rows that say what is wrong

Card: TASK-190. Decision: `docs/decisions/task-158-declutter-reports.md` (Q1, Q2). Mock-up:
`docs/design/declutter/phase-5/round-1/index.html` (as proposed and as it is today; `src/option.mjs`).
Rules: `docs/design/declutter/PHASES.md`.

## What is true today

`apps/web/app/routes/estate.reports.backups.tsx`: a sources line with a pill per source, a heading
"N total, M flagged", and one table of every subject in eight columns (Subject, Kind, Last backup, Source
check, Size, Schedule, Flags, Restore proof).

## What is built

1. **One sentence on top**: "N of T subjects are backed up with a restore proved. M need you." (words
   adjust for zero and one, e.g. "Nothing needs you.").
2. **Two tabs, Needs you and All** (shadcn Tabs from `@infra-plane/ui`). The page opens on Needs you. When
   nothing needs the operator, the page opens on All, and the Needs you tab says "Nothing needs you."
   The tab is reflected in the URL search (`?tab=all`) so Back and links keep it; the default has no param.
3. **Needs you** holds the subjects with any backup flag (the existing Flags column's data). Its row says
   what is wrong in words, built from the flags by a pure function, e.g. "No backup in 3 days",
   "The store's check failed", "Never restored", "Not on a schedule". Several flags join into one
   sentence, most urgent first (the order of `BACKUP_FLAGS`).
4. **A row** (both tabs) is one line: the kind as an icon (with an accessible label), the subject name,
   its last backup (relative time) with its size, and its restore proof (mark plus when). On Needs you the
   words of what is wrong follow the subject. The whole row links to the subject's Backups tab
   (`/estate/vms/<id>/backups`, `/estate/services/<name>/backups`); a subject without an entity page
   links to `/estate/reports/backups/<key>` as today.
5. **Columns moved off the report**: Source check and Schedule are on the subject's Backups tab (TASK-188
   builds that tab; this card only removes them here). The Kind column becomes the icon.
6. **The sources line folds** to one line: "Read <relative time> from <n> sources", with the per-source
   detail one click away (a `<details>` or popover). A source that is down still shows as an alert
   (`role="alert"`) above the sentence, naming the source.
7. Formatted JSON rule applies if any JSON is shown.

## Acceptance

- SC1. The report opens on Needs you, with All one tab away; with nothing to act on it opens on All (AC1).
- SC2. A Needs you row says what is wrong in words (AC2).
- SC3. A row shows the subject, its last backup and its restore proof and opens the subject's Backups
  tab (AC3).
- SC4. Web tests and e2e walks updated; no test skipped. `docs/help` note for the Backups report and the
  SPEC.md reports section amended.
- SC5. `pnpm check` green.
