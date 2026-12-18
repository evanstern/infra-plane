# E. Reports, backups and drills

Every report has the same shape: one sentence with the count that matters, a "Read ... from n
sources" line that opens to each source, an alert for an unreachable source, and two tabs, "Needs
you" (opened first) and "All". A row says what is wrong in words and opens the subject's page.
UC-E01 tests that shape once; the others test what is particular to each report.

## UC-E01 Read any report

Actors: Owner
Scenes:

- **S1 Shape (main).** The sentence, the read line, "Needs you" open with rows in words.
- **S2 Sources line.** Opening "Read 2m ago from n sources" lists each source and when it answered.
- **S3 Source unreachable.** One source fails; an alert above the sentence names it; the rest
  still show.
- **S4 Nothing needs you.** The report opens on "All"; "Needs you" says "Nothing needs you."
- **S5 Row opens the subject.** A row opens the subject's own page on the right tab.

Grounding: `docs/help/estate.md`; e2e `reports.spec.ts`.

## UC-E02 Check backups

Actors: Owner; Collectors
Goal: "Is everything backed up, and has a restore ever been proved?"
Scenes:

- **S1 Backups report (main).** `/estate/reports/backups`: "x of y subjects are backed up with a
  restore proved. z need you." Rows: kind icon, subject, last backup with size, restore proof.
- **S2 Needs you reasons.** 9002 "verification failed", 9003 "last backup failed", a subject
  "Never restored", each in words.
- **S3 One subject.** A row opens the VM's or service's Backups tab: sentence, "Run a restore
  drill", "Back up now", backups newest first, "Show older backups", and at the bottom "What a drill
  checks", "The schedule", "Record a restore you did by hand".
- **S4 Record a manual restore.** Owner records a restore done by hand; the proof shows inside that
  backup.
- **S5 Archive and declared subjects.** Backups found in the archive folder and declared service
  subjects appear beside VMs.

Grounding: `docs/help/backups-report.md`, `docs/backups.md`; e2e `backups.spec.ts`,
`backup-proof-label.spec.ts`.

## UC-E03 Prove a restore with a drill

Actors: Owner; Drill target pool
Scenes:

- **S1 VM drill (main).** On 9001's Backups tab, "Run a restore drill": a plan; Approve and run; the
  backup restores to a throwaway VM, the declared checks run (database, http, an advisory one that
  fails), the throwaway is torn down. The backup is marked "restore proved".
- **S2 Service drill.** The `db` service unpacks its verified archive into scratch and checks it.
- **S3 Tear-down fails (failure).** "What a drill checks" says "The tear-down did not finish" and an
  Inbox item names what to remove.
- **S4 Not configured.** Where drills are not set up, the tab says so in one line; no button.
- **S5 Proposed by a schedule.** A drill schedule proposes the plan; it waits in the Inbox (UC-B04).

Grounding: `docs/help/run-a-restore-drill.md`, `docs/restore-drills.md`; e2e `drills.spec.ts`.

## UC-E04 Check health

Actors: Owner; Monitor; Collectors
Scenes:

- **S1 Health report (main).** "a of b checks are up. c need you." Needs you: down, flapping, silent
  checks, and findings about the checks (never runs, disk pressure, uncapped logs).
- **S2 All.** Every check, then the hosts' CPU, memory and disk.
- **S3 Entity Health tab.** A row opens the VM, node, stack or service Health tab with its checks.
- **S4 A check goes down.** A check fails at the monitor; the report and the entity's dot update;
  an Inbox item appears (UC-B07 S2).

Grounding: `docs/health-sources.md`; e2e `health.spec.ts`.

## UC-E05 Watch storage fill

Actors: Owner; NAS
Scenes:

- **S1 Storage report (main).** "a of b stores have room. c need you." Rows: share, volume, VM disk by
  icon, with use and "Fills around <date>".
- **S2 Storage instance unreachable.** Its stores say they were read from an instance that cannot be
  reached.

Grounding: `docs/storage.md`; e2e `storage.spec.ts`.

## UC-E06 Find drift

Actors: Owner; IaC runner; Scheduler
Scenes:

- **S1 Drift report (main).** "a of b stacks match what is declared." Rows say what differs in words
  ("web: declared image 1.4, running image 1.5") and open the stack's Changes tab.
- **S2 Infrastructure section.** "All" lists the IaC workspaces, the drifted one with its
  resources, and when the last check ran.
- **S3 Undeclared stack.** A running stack with no declaration is listed as such.

Grounding: `docs/desired-state.md`, `docs/iac-runners.md`; e2e `drift.spec.ts`, `drift-checks.spec.ts`.

## UC-E07 Read logs

Actors: Owner; Log store; Assistant
Scenes:

- **S1 Logs report (main).** `/estate/reports/logs`: pick an entity, terms, level, window; lines
  show newest first.
- **S2 Entity Logs tab.** The same, filtered to the VM or stack.
- **S3 Ask about logs.** Owner asks "any errors on demo-web today?"; the assistant drafts the query,
  shows it, and cites the lines.
- **S4 Store unreachable (failure).** The page says the store cannot be reached.

Grounding: `docs/logs.md`; e2e `logs.spec.ts`.

## UC-E08 Keep hosts tidy

Actors: Owner; Hosts (SSH, hygiene account)
Scenes:

- **S1 Hygiene report (main).** "a of b hosts are tidy." Needs you: security updates waiting, reboot
  needed, not collected (with why).
- **S2 SSH keys.** "All" lists every host, then the SSH keys and which hosts hold each.
- **S3 Accounts.** A host's Health shows which accounts can log in.

Grounding: `docs/host-hygiene.md`; e2e `hygiene.spec.ts`.

## UC-E09 See what expires

Actors: Owner; Expiry sources
Scenes:

- **S1 Expiry report (main).** Certificates, domains, VPN keys inside their notice window or expired,
  and tunnels down. Rows: "Expires in 5 days, on <date>" or "Expired 2 days ago".
- **S2 Time passes.** An item crosses into its notice window and appears in Needs you and the Inbox.
- **S3 Renew.** UC-D12.

Grounding: `docs/expiry.md`; e2e `expiry.spec.ts`.

## UC-E10 Review image updates

Actors: Owner; Registry or update bot; Forge; Assistant (summarises)
Scenes:

- **S1 Updates page (main).** `/updates` lists the major, minor and patch updates with a short
  changelog summary.
- **S2 Open bump PR.** "Open bump PR" opens a draft pull request that bumps the tag; infra-plane
  never applies the update.
- **S3 Already has a PR.** The minor update links its existing pull request instead.

Grounding: `docs/image-updates.md`; e2e `image-updates.spec.ts`.
