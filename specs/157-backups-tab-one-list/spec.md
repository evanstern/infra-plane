# Spec 157: Backups tab: one sentence, one list of backups with their restore proofs

Card: TASK-188. Decision: `docs/decisions/task-158-declutter-estate-pages.md` (Q3, Q4). Mock-up:
`docs/design/declutter/phase-4/round-1/index.html`, "VM backups tab" as proposed and as it is today
(`src/option.mjs`, the Backups tab drawing). Rules: `docs/design/declutter/PHASES.md`.

## What is true today

`apps/web/app/components/backup-subject.tsx` (`BackupSubjectView`) draws a Schedule card, a Recent
backups table, a Restore proofs table and a Record restore proof form; the VM and service Backups tabs
(`estate.vms.$vmid.backups.tsx`, `estate.services.$service.backups.tsx`) add `DrillsSection`
(`components/backups/drills-section.tsx`) under it. The standalone page
`estate.reports.backups.$key.tsx` uses the same view, not embedded.

## What is built

1. **One sentence on top**, built from the loaded data: whether the subject is backed up and how often
   (from the schedule), when the last backup was and its size, and when a restore was last proved
   (newest proof, from restore proofs or the latest drill's proof). Missing parts are said plainly, e.g.
   "Not backed up on a schedule." / "No restore has been proved yet." The flags that make it need
   attention (stale, failed check) are said in the sentence, in words.
2. **Two buttons beside it.** "Run a restore drill" is the main button when drills are configured for the
   subject (it is the existing drill plan action, `useDrillPlan`: it opens a plan at the gate as today).
   "Back up now" is the secondary button (the existing back-up action). When drills are not configured,
   "Back up now" is the only button and is the main one.
3. **One list of backups**, newest first. A row is one line: the backup's time (relative, absolute in
   `title`) and its size, with a "restore proved" mark when a proof matches it (`newestProofFor`). A row
   opens in place (`<details>`) to: where it is stored, its file name, the store's check, and its restore
   proof with its checks (`ProofChecks`), or "No restore proved from this backup". Show the newest 10;
   "Show older backups" reveals the rest. This is the only kind of row on the tab that opens in place.
4. **The Restore proofs table is removed**; every proof shows inside the backup it proved. A proof that
   matches no listed backup still shows, as a line under the list ("A restore was proved from a backup
   that is no longer listed: ...").
5. **Closed by default, one click away**, in a short footer: "What a drill checks" (the drill's checks
   and last drill result from `DrillsSection`'s data), "The schedule" (the Schedule card's content),
   "Record a restore you did by hand" (the existing form, unchanged in behaviour). The `#restore-proof`
   and `#drills` anchors still work: when the hash names one, that item opens and scrolls into view.
6. The `Drills` section as a separate block goes; drills not configured shows as one muted line in the
   footer. The standalone report page `estate.reports.backups.$key.tsx` shows the same new view.
7. Any JSON shown is formatted with two-space indents.

## Acceptance

- SC1. The tab opens with the sentence and the two buttons (AC1).
- SC2. One list shows each backup with its restore proof inside; the proofs table is gone (AC2).
- SC3. The record-by-hand form, the drill's checks and the schedule details are closed by default and
  one click away; `#restore-proof` opens the form (AC3).
- SC4. Web unit tests and e2e walks updated for the new shape; no test skipped. `docs/help` notes on the
  Backups tab updated. SPEC.md section describing the subject backups page amended.
- SC5. `pnpm check` green.
