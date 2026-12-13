# Feature Specification: Backup rows show their restore proof

**Feature branch:** `claude/project-thread-k8jklu` · **Card:** TASK-130 · **Spec:** 102
**Status:** Final (bug card; its acceptance criteria are the scope, W4-OC-1).

## Context

Live test 9 (2026-12-12), the first real restore drill: the drill passed and wrote a restore
proof, yet the same backup's row in Recent backups on the VM's Backups tab still showed the badge
"unverified" in the Verification column, directly above the proof that says passed. The column
shows the backup source's own integrity check (`Verification` in
`packages/core/src/domain/backups.ts`; the Proxmox adapter's `verificationOf` reports only `ok`
or `failed`, and nothing for a plain directory storage), so every backup there reads unverified
for ever. The operator reads that badge as the answer to "was this backup proven?".

## Design decisions

- **D1. Restore proof per backup row.** Recent backups (`apps/web/app/components/backup-subject.tsx`)
  gains a "Restore proof" column. A backup's proofs are the subject's proofs whose
  `backupSourceName` and `backupId` match the row. The cell shows the newest one's outcome as the
  existing proof pill (passed or failed) with its date, linking to that proof's row in the Restore
  proofs card (stable anchor `proof-<id>`); "No proof" in muted text when none exists. The match is
  done in the web from data the subject read already returns; if the read lacks a field it needs,
  add it to the contract.
- **D2. The source's check is named as such.** The column header "Verification" becomes "Source
  check", with a header tooltip and accessible description "The backup source's own integrity
  check. A restore proof is separate." Its values: `verified` reads "checked" (success),
  `failed` "check failed" (danger), `pending` "checking" (neutral), `unverified` "not checked"
  (neutral). A new `SourceCheckBadge` in `packages/ui/src/components/ds/backup-badges.tsx` renders
  these; `VerificationBadge` and the `Verification` status family used elsewhere (Settings host
  keys, backup skip list) stay as they are.
- **D3. No warning for a source that never checks.** "not checked" is a neutral, muted mark, never
  warning or danger styling, whatever the reason. The `verification-failed` flag and its rules
  are unchanged: only a source that reports `failed` raises it.
- **D4. Backup report page.** `apps/web/app/routes/estate.reports.backups.tsx` applies D2 and D3 to
  its "Verification" column (renamed "Source check"); its existing Restore proof column stays.
  The design page (`apps/web/app/routes/design.tsx`) shows `SourceCheckBadge` in each state.

## Acceptance criteria

1. A backup row shows that a restore proof exists for that backup, with its outcome.
2. The source's own verification state has a label that cannot be read as the restore result.
3. A source that never reports verification does not show a warning-style badge for that reason
   alone.

## Tests

- ui: `SourceCheckBadge` labels and tones per state; "not checked" is not warning-toned.
- web: a subject with a proof for one backup and none for another shows the pill on the first row
  and "No proof" on the second; the column header and its description.
- e2e: in the demo, record (or use the demo's) passed proof for a backup, open the VM's Backups
  tab, and see "passed" in that backup's Restore proof cell and "Source check" as the header;
  screens at 1440 and 390, light and dark.
