# Declutter, phase 5, design round 1: a report page, drawn on the Backups report

Task: TASK-158. Phases 1 to 4 are decided (`docs/decisions/task-158-declutter-*.md`).

## What is true today

The Estate's reports (Backups, Health, Storage, Drift, Hygiene, Logs, Expiry) are each one page
with one or two tables of every subject. None was walked in the live test.

- **Backups** (`apps/web/app/routes/estate.reports.backups.tsx`): a sources line with a pill for
  each source, then one table of every subject in eight columns: Subject, Kind, Last backup,
  Source check, Size, Schedule, Flags, Restore proof. The heading counts "9 total, 3 flagged"; the
  three are found by reading down the Flags column.
- **Hygiene**: a hosts table of eight columns and a table of SSH keys across hosts.
- **Drift**, **Storage**, **Expiry**: one table each of five or so columns.
- **The coverage matrix** on the Estate page: every service against every kind of cover. It is the
  one place built to show everything at once.

## What this round draws

One design, by the rules already settled, on the densest report. The Backups report is drawn
twice, whole and with the estate tree: **as proposed** and **as it is today**.

- **One sentence on top** with the count that matters: how many are backed up with a restore
  proved, how many need the operator.
- **Two tabs: Needs you, and All.** The page opens on Needs you. Each row there says what is wrong
  in words, built from the subject's flags.
- **A row is three things**: the subject, its last backup with its size, its restore proof. The
  kind is the row's icon. The store's check and the schedule are on the subject's own Backups tab
  (phase 4), which a row opens.
- **The sources line folds** to "Read 2 min ago from 2 sources". A source that is down still shows
  as an alert.

## Questions for the operator

- **Q1.** Does a report open on "Needs you", with every subject one tab away? (Recommended: yes.
  With nothing to act on, the tab says so and the page opens on All.)
- **Q2.** Is a row the subject, its last backup and its restore proof, with the store's check and
  the schedule on the subject's own page? (Recommended: yes.)
- **Q3.** Do the Health, Storage, Drift, Hygiene and Expiry reports take the same shape without a
  round each, and does the coverage matrix stay as built? (Recommended: yes. The same shape is a
  sentence, Needs you and All, and rows that say what is wrong in words. The other way is a round
  that draws each report.)
