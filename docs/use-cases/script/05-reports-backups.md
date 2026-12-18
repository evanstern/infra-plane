# Script: E. Reports, backups and drills

This file expects the demo seed, signed in as the Owner (`operator@example.internal`), with every VM
running (`demo-off` 9004 stopped) as area D leaves them. If D06 ran, VM 9001 has one more backup
than the seed. If area D10 ran, VM 9002 was patched. Counts in the report sentences are read from
the page; the tests say what to check, not a fixed number. Backups are read every 30 seconds in the
demo, so wait up to a minute for a change to show. The archive reader skips files changed in the
last 60 seconds.

Conventions:

- Control ports are on `127.0.0.1`: hypervisor 9500, storage 9504, logs 9506, expiry 9507.
- Reports live under `/estate/reports/<name>`; `?tab=all` opens "All", no parameter opens "Needs you"
  (or "All" when nothing needs you).
- The demo backup subjects: VMs 9001 to 9004, the orphaned VM 9999, services `db`, `wiki`, `queue`
  and the undeclared folder `orphan-share`.

---

## UC-E01 Read any report

### E01-S1 Shape

| Use case  | Actor | Help note | e2e today                       | Automate |
| --------- | ----- | --------- | ------------------------------- | -------- |
| UC-E01 S1 | Owner | estate    | health.spec.ts, backups.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/reports/health`
**Setup:** none

| #   | Do                           | Expect                                                                                |
| --- | ---------------------------- | ------------------------------------------------------------------------------------- |
| 1   | Read the title               | "Health"                                                                              |
| 2   | Read the first line under it | One sentence like "a of b checks are up. c need you."                                 |
| 3   | Read the next line           | "Read 2m ago from n sources" (folded, a small triangle)                               |
| 4   | Look at the tabs             | "Needs you" with a number, selected; "All" with a number                              |
| 5   | Read the first row           | The kind of problem in words (for example "Down for ..."), the subject, no code words |

**Reset:** none
**Notes:** Repeat rows 1 to 5 on `/estate/reports/backups`, `/estate/reports/storage`, `/estate/reports/drift`, `/estate/reports/hygiene`, `/estate/reports/expiry`. `/estate/reports/logs` is not a list report (see E07).

### E01-S2 Sources line

| Use case  | Actor | Help note | e2e today                                            | Automate |
| --------- | ----- | --------- | ---------------------------------------------------- | -------- |
| UC-E01 S2 | Owner | estate    | backups.spec.ts ("state: flagged subjects first...") | yes      |

**Start:** demo seed · at `/estate/reports/backups`
**Setup:** none

| #   | Do                                        | Expect                                                                       |
| --- | ----------------------------------------- | ---------------------------------------------------------------------------- |
| 1   | Choose the line "Read ... from 2 sources" | It opens                                                                     |
| 2   | Read the list                             | One line per source: "hypervisor" and "archive", each with an "online" badge |
| 3   | Choose the line again                     | It folds                                                                     |

**Reset:** none
**Notes:** The use case says "when it answered": the line above ("Read 2m ago") gives the time for the whole read; the list gives no time per source (report-frame.tsx:75). Note it if you want it per source.

### E01-S3 Source unreachable

| Use case  | Actor | Help note | e2e today                                                                            | Automate |
| --------- | ----- | --------- | ------------------------------------------------------------------------------------ | -------- |
| UC-E01 S3 | Owner | estate    | backup-proof-label / backups.spec.ts ("an unreachable source is named and recovers") | yes      |

**Start:** demo seed · at `/estate/reports/backups?tab=all`
**Setup:** none

| #   | Do                                                                      | Expect                                                                                                        |
| --- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 1   | In a terminal: `curl -X POST http://localhost:9500/backups/unreachable` | HTTP 204                                                                                                      |
| 2   | Wait up to a minute on the open page                                    | A red alert above the sentence: "Source hypervisor is unreachable. Its subjects show data last read ... ago." |
| 3   | Look at the rows                                                        | The rest still show; the hypervisor subjects are greyed and carry a stale marker                              |
| 4   | Open the "Read ..." line                                                | The "hypervisor" source has an "offline" badge                                                                |
| 5   | `curl -X DELETE http://localhost:9500/backups/unreachable`              | HTTP 204                                                                                                      |
| 6   | Wait up to a minute                                                     | The alert goes away                                                                                           |

**Reset:** step 5
**Notes:**

### E01-S4 Nothing needs you

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-E01 S4 | Owner | estate    | none      | no       |

**Start:** demo seed · signed in as Owner
**Setup:** GAP-L3-17: every seeded report has something on "Needs you", so none opens on "All" by itself. Choose a report in a state you have fixed, or use the Backups report with the assistant filter "flagged: false" (the page then shows "Showing n of m: flagged false" and "Clear filter"), which leaves nothing in "Needs you".

| #   | Do                 | Expect                         |
| --- | ------------------ | ------------------------------ |
| 1   | Open the report    | It opens on "All"              |
| 2   | Choose "Needs you" | The text "Nothing needs you."  |
| 3   | Read the sentence  | Ends with "Nothing needs you." |

**Reset:** choose "Clear filter" if you used the filter
**Notes:**

### E01-S5 Row opens the subject

| Use case  | Actor | Help note | e2e today                                       | Automate |
| --------- | ----- | --------- | ----------------------------------------------- | -------- |
| UC-E01 S5 | Owner | estate    | health.spec.ts, backups.spec.ts, expiry.spec.ts | yes      |

**Start:** demo seed · at `/estate/reports/backups?tab=all`
**Setup:** none

| #   | Do                                                                                | Expect                                                                        |
| --- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| 1   | Choose the row `demo-web` (VM 9001)                                               | `/estate/vms/9001/backups`, the Backups tab                                   |
| 2   | Go back, choose the row `db` (a service)                                          | `/estate/reports/backups/service%3Adb` (the demo catalog has no `db` service) |
| 3   | Open `/estate/reports/health`, choose a row about VM 9001 ("Disk pressure")       | `/estate/vms/9001/health`                                                     |
| 4   | Open `/estate/reports/expiry?tab=all`, choose the row `wiki.example.internal:443` | `/estate/vms/9001/health`                                                     |
| 5   | Open `/estate/reports/drift`, choose the row for `shop`                           | `/estate/stacks/docker-example-01%2Fshop/changes`                             |

**Reset:** none
**Notes:**

---

## UC-E02 Check backups

### E02-S1 Backups report

| Use case  | Actor | Help note      | e2e today       | Automate |
| --------- | ----- | -------------- | --------------- | -------- |
| UC-E02 S1 | Owner | backups-report | backups.spec.ts | yes      |

**Start:** demo seed · at `/estate/reports/backups`
**Setup:** none

| #   | Do                           | Expect                                                                                           |
| --- | ---------------------------- | ------------------------------------------------------------------------------------------------ |
| 1   | Read the sentence            | "x of y subjects are backed up with a restore proved. z need you."                               |
| 2   | Choose the tab "All"         | The address gets `?tab=all`; every subject is a row                                              |
| 3   | Read one VM row (`demo-web`) | A small "VM" icon, the name, "Backed up 6h ago · 4.0 GiB" (the size), and "Restore never proved" |
| 4   | Read a service row (`wiki`)  | A "Service" icon, the name, its last backup and size                                             |

**Reset:** none
**Notes:**

### E02-S2 Needs you reasons

| Use case  | Actor | Help note      | e2e today                                         | Automate |
| --------- | ----- | -------------- | ------------------------------------------------- | -------- |
| UC-E02 S2 | Owner | backups-report | backups.spec.ts ("state: flagged subjects first") | yes      |

**Start:** demo seed · at `/estate/reports/backups`
**Setup:** wait a minute after the demo starts so the archive is read

| #   | Do                               | Expect                                                                                                                                                                                                                                                       |
| --- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Read the first two rows          | `queue` ("No backup yet") and `demo-off` (9004, "Not on a schedule"), in either order                                                                                                                                                                        |
| 2   | Find the row `demo-db` (9002)    | Contains "The store's check failed". The use case says "verification failed": that is the flag's name, the page uses these words                                                                                                                             |
| 3   | Find the row `demo-ci` (9003)    | GAP-L3-18: the use case says "last backup failed". The report has no such reason; 9003's newest backup failed but an older one was ok, so the row shows only "Never restored". The words "The last backup failed 3h ago." appear on its Backups tab (E02-S3) |
| 4   | Find a row with "Never restored" | A subject with no restore proof, for example `demo-web`                                                                                                                                                                                                      |
| 5   | Find the row `wiki`              | "The store's check failed" (wrong sidecar)                                                                                                                                                                                                                   |
| 6   | Find the row `db`                | Not marked "The store's check failed" (correct sidecar)                                                                                                                                                                                                      |

**Reset:** none
**Notes:**

### E02-S3 One subject

| Use case  | Actor | Help note               | e2e today                  | Automate |
| --------- | ----- | ----------------------- | -------------------------- | -------- |
| UC-E02 S3 | Owner | vm-page, backups-report | backup-proof-label.spec.ts | yes      |

**Start:** demo seed · at `/estate/vms/9001/backups`
**Setup:** none

| #   | Do                                                     | Expect                                                                                                         |
| --- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| 1   | Read the first paragraph                               | "Backed up on a schedule: 02:00." "The last backup is from 6h ago, 4.0 GiB." "No restore has been proved yet." |
| 2   | Look beside it                                         | Buttons "Run a restore drill" and "Back up now"                                                                |
| 3   | Read the heading above the list                        | "Backups newest first"                                                                                         |
| 4   | Read the list "Backups, newest first"                  | Two entries: "6h ago" and "1d ago", each with a size                                                           |
| 5   | Choose the second entry                                | It opens: "Stored in", "File name", "The store's check" with a badge, and "No restore proved from this backup" |
| 6   | Look for "Show older backups"                          | GAP-L3-19: not shown. It appears only past 10 backups; the demo has 2 or 3                                     |
| 7   | Read the three closed lines at the bottom              | "What a drill checks", "The schedule", "Record a restore you did by hand"                                      |
| 8   | Open `/estate/vms/9003/backups` and read the paragraph | Contains "The last backup failed 3h ago."                                                                      |

**Reset:** none
**Notes:**

### E02-S4 Record a manual restore

| Use case  | Actor | Help note      | e2e today                                   | Automate |
| --------- | ----- | -------------- | ------------------------------------------- | -------- |
| UC-E02 S4 | Owner | backups-report | backup-proof-label.spec.ts, backups.spec.ts | yes      |

**Start:** demo seed · at `/estate/vms/9001/backups`
**Setup:** none

| #   | Do                                                             | Expect                                                                                                                                 |
| --- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "Record a restore you did by hand"                      | A form "Record restore proof" with "Backup restored", "When the restore ran", "Restored to", "What you checked", "Outcome", "Evidence" |
| 2   | Fill "Restored to" with `scratch-host`                         | Accepted                                                                                                                               |
| 3   | Fill "What you checked" with `Restored the disk and booted it` | Accepted                                                                                                                               |
| 4   | Choose "Passed" under "Outcome"                                | Selected                                                                                                                               |
| 5   | Choose the button "Record restore proof"                       | "Restore proof recorded."                                                                                                              |
| 6   | Read the list of backups                                       | The newest entry shows "restore proved"; the second does not                                                                           |
| 7   | Open the newest entry                                          | A badge "Restore passed", the time, "restored to scratch-host", "by <your name>"                                                       |
| 8   | Open `/estate/reports/backups?tab=all`                         | The row `demo-web` shows "passed 0d ago"                                                                                               |
| 9   | Open `/audit`                                                  | A row with the tool `backups.record_proof`                                                                                             |

**Reset:** none (a proof cannot be removed; it stays in the demo)
**Notes:**

### E02-S5 Archive and declared subjects

| Use case  | Actor | Help note      | e2e today       | Automate |
| --------- | ----- | -------------- | --------------- | -------- |
| UC-E02 S5 | Owner | backups-report | backups.spec.ts | yes      |

**Start:** demo seed · at `/estate/reports/backups?tab=all` · a minute after start
**Setup:** none

| #   | Do                                  | Expect                                                                           |
| --- | ----------------------------------- | -------------------------------------------------------------------------------- |
| 1   | Find the row `orphan-share`         | "(not declared)" after the name; no "No backup" text                             |
| 2   | Find the row for VM 9999            | "(not in inventory)" after the name; no "No backup" text                         |
| 3   | Find the rows `db`, `wiki`, `queue` | Declared services beside the VMs; `queue` has no backup and says "No backup yet" |

**Reset:** none
**Notes:**

---

## UC-E03 Prove a restore with a drill

### E03-S1 VM drill

| Use case  | Actor | Help note           | e2e today      | Automate |
| --------- | ----- | ------------------- | -------------- | -------- |
| UC-E03 S1 | Owner | run-a-restore-drill | drills.spec.ts | yes      |

**Start:** demo seed · at `/estate/vms/9001/backups`
**Setup:** none

| #   | Do                                                      | Expect                                                                                                                                                        |
| --- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "What a drill checks"                            | A list "Declared checks": postgres `shop` select count, GET `http://localhost:8080/health` expect 200, `systemctl is-active backup-agent` marked "(advisory)" |
| 2   | Choose "Run a restore drill"                            | A plan page, "Plan status: pending"                                                                                                                           |
| 3   | Choose the tab "Checks"                                 | A list "Drill checks" with "as local user postgres" and "advisory"                                                                                            |
| 4   | Choose "Approve and run", wait                          | "Plan status: applied", "outcome: succeeded"                                                                                                                  |
| 5   | Open `/estate/vms/9001/backups`, open the newest backup | "restore proved", a link "by drill", a badge "Restore passed"                                                                                                 |
| 6   | Read "Proof checks"                                     | "database postgres: passed", "http http://localhost:8080/health: passed", "command systemctl: failed (advisory)"                                              |
| 7   | Open "What a drill checks"                              | A badge "Drill passed", "ran ... ago", a link "Open the drill plan", and "Latest drill checks"; the failed advisory check does not fail the drill             |
| 8   | Choose "by drill"                                       | The plan page of step 2                                                                                                                                       |

**Reset:** none (the proof stays; later tests see "restore proved" on 9001)
**Notes:** The use case says the throwaway VM is torn down; the page shows no tear-down line unless it fails (E03-S3).

### E03-S2 Service drill

| Use case  | Actor | Help note           | e2e today                    | Automate |
| --------- | ----- | ------------------- | ---------------------------- | -------- |
| UC-E03 S2 | Owner | run-a-restore-drill | drills.spec.ts (second test) | yes      |

**Start:** demo seed · at `/estate/reports/backups/service%3Adb`
**Setup:** none

| #   | Do                                                           | Expect                                                                                                             |
| --- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| 1   | Choose "What a drill checks"                                 | "Declared checks": "unpack ... the archive into the scratch folder", "File /data/db.sqlite", "command run ls data" |
| 2   | Choose "Run a restore drill"                                 | A plan page. The facts say no service is started; the text names `db-2026-12-01.tar.zst`                           |
| 3   | Choose the tab "Checks"                                      | The three checks listed                                                                                            |
| 4   | Choose "Approve and run", wait                               | "Plan status: applied", "outcome: succeeded"                                                                       |
| 5   | Open `/estate/reports/backups/service%3Adb`, open the backup | "by drill", "Restore passed"; proof checks "unpack: passed", "file /data/db.sqlite: passed", "command ls: passed"  |

**Reset:** none
**Notes:**

### E03-S3 Tear-down fails

| Use case  | Actor | Help note           | e2e today | Automate |
| --------- | ----- | ------------------- | --------- | -------- |
| UC-E03 S3 | Owner | run-a-restore-drill | none      | no       |

**Start:** demo seed · signed in as Owner
**Setup:** GAP-L3-20: the tear-down failure is only scripted for the fixtures `fake-drill-backup:teardown-fails` and `fake-archive-teardown-fails.tar.gz` (packages/drill-fake/src/fake.ts:30). The demo wiring maps VMs to the "passes" and "missingFile" scenarios only (apps/server/src/drill-wiring.ts:81) and has no control port.

| #   | Do                                          | Expect                                                          |
| --- | ------------------------------------------- | --------------------------------------------------------------- |
| 1   | Run a drill whose tear-down fails           | The plan outcome is not an error but the drill leaves something |
| 2   | Open the Backups tab, "What a drill checks" | "The tear-down did not finish."                                 |
| 3   | Open `/inbox`                               | An item that names what to remove                               |

**Reset:** none
**Notes:**

### E03-S4 Not configured

| Use case  | Actor | Help note           | e2e today | Automate |
| --------- | ----- | ------------------- | --------- | -------- |
| UC-E03 S4 | Owner | run-a-restore-drill | none      | no       |

**Start:** a stack without `IP_DRILL` · signed in as Owner
**Setup:** GAP-L3-21: the demo always sets `IP_DRILL: fake` (deploy/compose.demo.yaml:184). To see this, start a stack without that variable.

| #   | Do                              | Expect                                                                      |
| --- | ------------------------------- | --------------------------------------------------------------------------- |
| 1   | Open `/estate/vms/9001/backups` | No button "Run a restore drill". "Back up now" is still there               |
| 2   | Read the bottom of the tab      | One line: "Restore drills are not configured (see docs/restore-drills.md)." |

**Reset:** none
**Notes:**

### E03-S5 Proposed by a schedule

| Use case  | Actor            | Help note           | e2e today | Automate |
| --------- | ---------------- | ------------------- | --------- | -------- |
| UC-E03 S5 | Owner; Scheduler | run-a-restore-drill | none      | partly   |

**Start:** demo seed · at `/agents#schedules`
**Setup:** none

| #   | Do                                                                                                                  | Expect                                                                           |
| --- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| 1   | Choose "New schedule", Title `Walk drills`, Job "Propose restore drills", Every `1`, Unit "days", "Create schedule" | A row "Walk drills"                                                              |
| 2   | Choose "Run now" on it                                                                                              | A succeeded badge                                                                |
| 3   | Open `/inbox`                                                                                                       | An item for a pending drill plan (for `demo-web` or `db`, whichever is unproven) |
| 4   | Choose the item                                                                                                     | Its detail shows a plan block with "Approve and run"                             |
| 5   | Choose "Open the plan page"                                                                                         | A plan page "Plan status: pending"; nothing has run                              |

**Reset:** Reject the plan(s). On the schedule: "More actions", "Delete", "Delete schedule".
**Notes:** If every declared subject already has a proof (E03-S1 and S2 ran), the job proposes nothing; run this test first or note it.

---

## UC-E04 Check health

### E04-S1 Health report

| Use case  | Actor | Help note | e2e today                          | Automate |
| --------- | ----- | --------- | ---------------------------------- | -------- |
| UC-E04 S1 | Owner | estate    | health.spec.ts (quickstart 2 to 4) | yes      |

**Start:** demo seed · at `/estate/reports/health`
**Setup:** none

| #   | Do                           | Expect                                                                              |
| --- | ---------------------------- | ----------------------------------------------------------------------------------- |
| 1   | Read the sentence            | "a of b checks are up. c need you."                                                 |
| 2   | Read the first rows          | Down checks first ("Down for ..."), then the flapping one ("Going up and down ...") |
| 3   | Find the row for `scratch`   | "Never runs" (a silent check)                                                       |
| 4   | Find the row "Disk pressure" | "Disk on demo-web is 91% full" (a number near that)                                 |

**Reset:** none
**Notes:**

### E04-S2 All

| Use case  | Actor | Help note | e2e today      | Automate |
| --------- | ----- | --------- | -------------- | -------- |
| UC-E04 S2 | Owner | estate    | health.spec.ts | yes      |

**Start:** demo seed · at `/estate/reports/health`
**Setup:** none

| #   | Do                      | Expect                                      |
| --- | ----------------------- | ------------------------------------------- |
| 1   | Choose "All"            | Every check, including the ones that are up |
| 2   | Find the check `orphan` | Says "Cannot be placed" (no entity owns it) |
| 3   | Scroll to the end       | The hosts' CPU, memory and disk             |

**Reset:** none
**Notes:**

### E04-S3 Entity Health tab

| Use case  | Actor | Help note | e2e today                     | Automate |
| --------- | ----- | --------- | ----------------------------- | -------- |
| UC-E04 S3 | Owner | vm-page   | health.spec.ts (quickstart 6) | yes      |

**Start:** demo seed · at `/estate/reports/health`
**Setup:** none

| #   | Do                                    | Expect                                                                                                                                                            |
| --- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Choose the row `scratch`              | The Health tab of the entity it belongs to (address ends in `/health`)                                                                                            |
| 2   | Open `/estate/vms/9001/health`        | A region "Checks" with the `ssh` check; a region "Host metrics" with a block `demo-web` showing "CPU", "Memory", "Disk"; a region "Findings" with "Disk pressure" |
| 3   | Look at the Health tab in the tab row | A small dot (needs attention)                                                                                                                                     |

**Reset:** none
**Notes:**

### E04-S4 A check goes down

| Use case  | Actor          | Help note | e2e today                                | Automate |
| --------- | -------------- | --------- | ---------------------------------------- | -------- |
| UC-E04 S4 | Owner; Monitor | estate    | health.spec.ts (quickstart 7, read only) | no       |

**Start:** demo seed · signed in as Owner
**Setup:** GAP-L3-22: the fake health source has no control port (e2e/health.spec.ts header says so), so a check cannot be made to fail on demand. The seeded down check `cache` stands in.

| #   | Do                               | Expect                                                                                                                   |
| --- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 1   | Open `/estate/reports/health`    | `cache` is a "Down for ..." row                                                                                          |
| 2   | Open the entity's page (VM 9001) | A dot or red mark on the Health tab                                                                                      |
| 3   | Open `/inbox`                    | An item for the down check under "Cannot wait"; its detail has a link "Open the Health tab" to `/estate/vms/9001/health` |
| 4   | Open the silent check's item     | Under "This week"                                                                                                        |

**Reset:** none
**Notes:**

---

## UC-E05 Watch storage fill

### E05-S1 Storage report

| Use case  | Actor | Help note | e2e today                      | Automate |
| --------- | ----- | --------- | ------------------------------ | -------- |
| UC-E05 S1 | Owner | estate    | storage.spec.ts (quickstart 6) | yes      |

**Start:** demo seed · at `/estate/reports/storage`
**Setup:** none

| #   | Do                            | Expect                                                            |
| --- | ----------------------------- | ----------------------------------------------------------------- |
| 1   | Read the sentence             | "a of b stores have room. c need you."                            |
| 2   | Read "Needs you"              | The share `nas-a/media` says "Fills around yyyy-mm-dd"            |
| 3   | Choose "All"                  | Five shares, two volumes and the VM disks, each by icon, with use |
| 4   | Choose the `nas-a/media` row  | `/estate/shares/nas-a/media`                                      |
| 5   | Go back, choose a VM disk row | `/estate/vms/<vmid>`                                              |

**Reset:** none
**Notes:**

### E05-S2 Storage instance unreachable

| Use case  | Actor      | Help note | e2e today                              | Automate |
| --------- | ---------- | --------- | -------------------------------------- | -------- |
| UC-E05 S2 | Owner; NAS | estate    | none (control port in storage.spec.ts) | yes      |

**Start:** demo seed · at `/estate/reports/storage?tab=all`
**Setup:** none

| #   | Do                                                               | Expect                                                                                                                   |
| --- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 1   | `curl -X POST http://localhost:9504/storage/nas-a/unreachable`   | HTTP 204                                                                                                                 |
| 2   | Reload the page (it may take a collection cycle)                 | Rows of `nas-a` shares are on "Needs you" and say "Its storage instance nas-a cannot be reached. Showing its last read." |
| 3   | `curl -X DELETE http://localhost:9504/storage/nas-a/unreachable` | HTTP 204                                                                                                                 |
| 4   | Reload                                                           | The words are gone                                                                                                       |

**Reset:** step 3
**Notes:**

---

## UC-E06 Find drift

### E06-S1 Drift report

| Use case  | Actor | Help note | e2e today                    | Automate |
| --------- | ----- | --------- | ---------------------------- | -------- |
| UC-E06 S1 | Owner | estate    | drift.spec.ts (quickstart 1) | yes      |

**Start:** demo seed · at `/estate/reports/drift`
**Setup:** none

| #   | Do                       | Expect                                                                                                                                                 |
| --- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Read the sentence        | "a of b stacks match what is declared. c need you."                                                                                                    |
| 2   | Read the row `proxy`     | Words that name the two images: caddy:2.7 declared, caddy:2 running                                                                                    |
| 3   | Read the row `shop`      | A difference about the cache the declaration leaves out                                                                                                |
| 4   | Open the "Read ..." line | A source `demo-repo`                                                                                                                                   |
| 5   | Choose the row `proxy`   | `/estate/stacks/docker-example-01%2Fproxy/changes`, region "Declared vs running" with a table "Units" and a list "Findings" containing "image-differs" |

**Reset:** none
**Notes:** The use case example "web: declared image 1.4, running image 1.5" is a pattern; the demo's words name the full image references.

### E06-S2 Infrastructure section

| Use case  | Actor             | Help note | e2e today                           | Automate |
| --------- | ----------------- | --------- | ----------------------------------- | -------- |
| UC-E06 S2 | Owner; IaC runner | estate    | drift-checks.spec.ts (quickstart 1) | partly   |

**Start:** demo seed · at `/agents#schedules`
**Setup:** Add a drift check: "New schedule", Title `Walk drift check`, Job "Drift check", Every `1`, Unit "days", "Create schedule", then "Run now" and wait for the succeeded badge.

| #   | Do                                         | Expect                                                                                          |
| --- | ------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| 1   | Open `/estate/reports/drift`, choose "All" | A region "Infrastructure"                                                                       |
| 2   | Read the table "Workspaces"                | Row `compute` with "example_vm.web: update (memory, tags)"; row `network` with an in-sync badge |
| 3   | Read the line near the top of the report   | "Last checked ..." with a link "Open the run"                                                   |

**Reset:** Delete the schedule `Walk drift check` ("More actions", "Delete", "Delete schedule")
**Notes:**

### E06-S3 Undeclared stack

| Use case  | Actor | Help note | e2e today     | Automate |
| --------- | ----- | --------- | ------------- | -------- |
| UC-E06 S3 | Owner | estate    | drift.spec.ts | yes      |

**Start:** demo seed · at `/estate/reports/drift`
**Setup:** none

| #   | Do                                                | Expect                                                        |
| --- | ------------------------------------------------- | ------------------------------------------------------------- |
| 1   | Find the row `metrics` (host `docker-example-02`) | Says "declared nowhere" ("Running here and declared nowhere") |
| 2   | Choose the row                                    | The stack's Changes tab                                       |

**Reset:** none
**Notes:**

---

## UC-E07 Read logs

### E07-S1 Logs report

| Use case  | Actor | Help note | e2e today                   | Automate |
| --------- | ----- | --------- | --------------------------- | -------- |
| UC-E07 S1 | Owner | estate    | logs.spec.ts (quickstart 2) | yes      |

**Start:** demo seed · at `/estate/reports/logs`
**Setup:** none

| #   | Do                                                | Expect                                             |
| --- | ------------------------------------------------- | -------------------------------------------------- |
| 1   | Type `stack:docker-example-01/shop` in "Entities" | Accepted                                           |
| 2   | Type `error` in "Terms (all must match)"          | Accepted                                           |
| 3   | Choose "24h" in "Time window"                     | Selected                                           |
| 4   | Choose "Run"                                      | The address gets `term=error`                      |
| 5   | Read the "Log lines" log                          | Lines with "payment gateway timeout", newest first |
| 6   | Read the region "Lines over time"                 | A chart                                            |
| 7   | Read the field named "... query (read-only)"      | Holds the native query, read-only                  |

**Reset:** none
**Notes:** The page also has "Level" (default "Any level") and "Without". The tab "New since yesterday" is the other view.

### E07-S2 Entity Logs tab

| Use case  | Actor | Help note | e2e today                   | Automate |
| --------- | ----- | --------- | --------------------------- | -------- |
| UC-E07 S2 | Owner | vm-page   | logs.spec.ts (quickstart 5) | yes      |

**Start:** demo seed · at `/estate/vms/9001`
**Setup:** none

| #   | Do                                  | Expect                                                           |
| --- | ----------------------------------- | ---------------------------------------------------------------- |
| 1   | Open the "More" menu, choose "Logs" | `/estate/vms/9001/logs`; the button now reads "More: Logs"       |
| 2   | Read the log                        | A log named "Logs of vm:9001" with lines for this VM only        |
| 3   | Open the `shop` stack's Logs tab    | A log "Logs of stack:..." and a checkbox "Live from the runtime" |

**Reset:** none
**Notes:**

### E07-S3 Ask about logs

| Use case  | Actor            | Help note | e2e today                                   | Automate |
| --------- | ---------------- | --------- | ------------------------------------------- | -------- |
| UC-E07 S3 | Owner; Assistant | assistant | logs.spec.ts (quickstart 3, "Ask in words") | partly   |

**Start:** demo seed · at `/estate/reports/logs`
**Setup:** none

| #   | Do                                                                                   | Expect                                                                                                                                                                                                                                                      |
| --- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | In "Ask in words" type `errors from the shop stack in the last hour`, choose "Draft" | A line showing how the question was read; "Entities" holds `stack:docker-example-01/shop`, terms `error`, window `1h`. Nothing has run                                                                                                                      |
| 2   | Choose "Run"                                                                         | Lines with "error"                                                                                                                                                                                                                                          |
| 3   | Open the assistant panel and ask `any errors on demo-web today?`                     | GAP-L3-23: the use case says the assistant drafts the query, shows it and cites lines. The code path verified here is the page's own "Ask in words" and "Draft"; whether the panel does the same is not shown by any spec or component. Record what you see |

**Reset:** none
**Notes:**

### E07-S4 Store unreachable

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-E07 S4 | Owner | estate    | none      | yes      |

**Start:** demo seed · at `/estate/reports/logs`
**Setup:** none

| #   | Do                                                                | Expect                                                              |
| --- | ----------------------------------------------------------------- | ------------------------------------------------------------------- |
| 1   | `curl -X POST http://localhost:9506/logs/demo-logs/unreachable`   | HTTP 204                                                            |
| 2   | Reload the page                                                   | A red alert says the store cannot be read (wording from the server) |
| 3   | Choose "Run" with any terms                                       | An alert (role alert) and "No lines."                               |
| 4   | `curl -X DELETE http://localhost:9506/logs/demo-logs/unreachable` | HTTP 204                                                            |
| 5   | Reload, choose "Run"                                              | Lines return                                                        |

**Reset:** step 4
**Notes:**

---

## UC-E08 Keep hosts tidy

### E08-S1 Hygiene report

| Use case  | Actor        | Help note | e2e today       | Automate |
| --------- | ------------ | --------- | --------------- | -------- |
| UC-E08 S1 | Owner; Hosts | estate    | hygiene.spec.ts | partly   |

**Start:** demo seed · at `/agents#schedules`
**Setup:** Add `Walk hygiene` ("New schedule", Job "Collect host hygiene", Every `6`, Unit "hours", "Create schedule"), "Run now", wait for succeeded. (Skip if D10 already collected and you did not delete it.)

| #   | Do                             | Expect                                               |
| --- | ------------------------------ | ---------------------------------------------------- |
| 1   | Open `/estate/reports/hygiene` | Title "Hygiene"; a sentence "a of b hosts are tidy." |
| 2   | Find the row `demo-web`        | Contains "security update"                           |
| 3   | Find the row `demo-db`         | A reboot needed (if D10 ran it still needs one)      |
| 4   | Find the row `demo-off`        | "Not collected" and the reason                       |

**Reset:** none
**Notes:** Plain updates are on a row under "All" and do not need you.

### E08-S2 SSH keys

| Use case  | Actor | Help note | e2e today       | Automate |
| --------- | ----- | --------- | --------------- | -------- |
| UC-E08 S2 | Owner | estate    | hygiene.spec.ts | yes      |

**Start:** the world after E08-S1 · at `/estate/reports/hygiene`
**Setup:** none

| #   | Do                     | Expect                                                       |
| --- | ---------------------- | ------------------------------------------------------------ |
| 1   | Choose "All"           | Every host, each with a pill (the unreachable one "unknown") |
| 2   | Scroll below the hosts | A table "SSH keys across hosts" with more than a header row  |
| 3   | Read one row           | A key and the hosts that hold it                             |

**Reset:** none
**Notes:**

### E08-S3 Accounts

| Use case  | Actor | Help note | e2e today       | Automate |
| --------- | ----- | --------- | --------------- | -------- |
| UC-E08 S3 | Owner | vm-page   | hygiene.spec.ts | yes      |

**Start:** the world after E08-S1 · at `/estate/vms/9001/health`
**Setup:** none

| #   | Do                             | Expect                                           |
| --- | ------------------------------ | ------------------------------------------------ |
| 1   | Find the region "Host hygiene" | A pill "security", and a line "security updates" |
| 2   | Read the table "Accounts"      | The accounts that can log in                     |
| 3   | Read the table "SSH keys"      | The keys on this host                            |

**Reset:** On `/agents#schedules` delete `Walk hygiene` ("More actions", "Delete", "Delete schedule")
**Notes:**

---

## UC-E09 See what expires

### E09-S1 Expiry report

| Use case  | Actor                 | Help note | e2e today      | Automate |
| --------- | --------------------- | --------- | -------------- | -------- |
| UC-E09 S1 | Owner; Expiry sources | estate    | expiry.spec.ts | yes      |

**Start:** demo seed · at `/estate/reports/expiry?tab=all`
**Setup:** On `/agents#schedules` choose "Run now" on "Collect expiry readings" and wait a few seconds.

| #   | Do                                      | Expect                                                                                                                                                                      |
| --- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Count the rows                          | Eight: five certificates, one domain, one VPN key, two tunnels in all                                                                                                       |
| 2   | Read the order                          | Items soonest first: `old.example.internal:443` (Expired), `wiki.example.internal:443` ("Expires in 5 days"), the VPN key, `git...`, `www...`, the domain; then the tunnels |
| 3   | Read the row `old.example.internal:443` | "Expired 2 days ago" and flagged                                                                                                                                            |
| 4   | Read the tunnel `laptop-example`        | "Down" and flagged; `docker-example-01` says "Up"                                                                                                                           |
| 5   | Choose "Needs you"                      | Only flagged rows (expired, in window, tunnel down)                                                                                                                         |

**Reset:** none
**Notes:**

### E09-S2 Time passes

| Use case  | Actor                 | Help note | e2e today                                               | Automate |
| --------- | --------------------- | --------- | ------------------------------------------------------- | -------- |
| UC-E09 S2 | Owner; Expiry sources | estate    | expiry.spec.ts ("the Inbox groups move as time passes") | yes      |

**Start:** demo seed · at `/inbox`
**Setup:** none

| #   | Do                                                                         | Expect                                                                                                                        |
| --- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 1   | `curl -X POST http://localhost:9507/expiry/demo/advance -d '{"days":6}'`   | HTTP 204                                                                                                                      |
| 2   | On `/agents#schedules` choose "Run now" on "Collect expiry readings", wait | A fresh reading                                                                                                               |
| 3   | Open `/inbox`                                                              | Under "Cannot wait": "wiki.example.internal:443 expired", "old.example.internal:443 expired", "Tunnel laptop-example is down" |
| 4   | Read "This week"                                                           | "docker-example-01 expires in ..." (the VPN key)                                                                              |
| 5   | Read "When you can"                                                        | "git.example.internal:443 expires in ..."                                                                                     |
| 6   | Open `/estate/reports/expiry`                                              | The same items are on "Needs you"                                                                                             |

**Reset:** `curl -X POST http://localhost:9507/expiry/demo/advance -d '{"days":-6}'`, then "Run now" on "Collect expiry readings"
**Notes:**

### E09-S3 Renew

| Use case           | Actor | Help note | e2e today            | Automate |
| ------------------ | ----- | --------- | -------------------- | -------- |
| UC-E09 S3 (UC-D12) | Owner | estate    | cert-renewal.spec.ts | partly   |

**Start:** demo seed · signed in as Owner
**Setup:** none

| #   | Do         | Expect                             |
| --- | ---------- | ---------------------------------- |
| 1   | Run D12-S1 | The renewal works as written there |

**Reset:** as D12-S1
**Notes:** This scene is the same as D12-S1; no second test.

---

## UC-E10 Review image updates

### E10-S1 Updates page

| Use case  | Actor                         | Help note | e2e today                               | Automate |
| --------- | ----------------------------- | --------- | --------------------------------------- | -------- |
| UC-E10 S1 | Owner; Registry or update bot | estate    | image-updates.spec.ts (quickstart 1, 3) | partly   |

**Start:** demo seed · at `/agents#schedules`
**Setup:** "New schedule", Title `Walk image updates`, Job "Read available image updates", Every `1`, Unit "days", "Create schedule", then "Run now" and wait for the succeeded badge.

| #   | Do                                       | Expect                                                                                               |
| --- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 1   | Open `/updates`                          | Title "Updates"; a line "Last read ..."; a list "Sources" with `demo`                                |
| 2   | Read the region "docker-example-01/shop" | Two update cards: web 4.2.0 to 5.0.0 (major) and worker 4.2.0 to 4.2.1 (patch)                       |
| 3   | Read one card                            | The type, the versions and a short summary "Summary by the model (fake)" with a "Release notes" link |
| 4   | Choose "patch" in "Update type"          | One card remains; set it back to all                                                                 |
| 5   | Open `/inbox`                            | Three items: "4.2.0 → 5.0.0", "2.7 → 2.8", "4.2.0 → 4.2.1"                                           |

**Reset:** none (E10-S2 and S3 use the schedule; delete it after)
**Notes:**

### E10-S2 Open bump PR

| Use case  | Actor        | Help note | e2e today                            | Automate |
| --------- | ------------ | --------- | ------------------------------------ | -------- |
| UC-E10 S2 | Owner; Forge | estate    | image-updates.spec.ts (quickstart 2) | yes      |

**Start:** the world after E10-S1 · at `/updates`
**Setup:** none

| #   | Do                                                                                    | Expect                                                                                           |
| --- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 1   | On the card "registry.example.internal/shop/web 4.2.0 to 5.0.0" choose "Open bump PR" | A confirm card with the file diff: `shop/web:4.2.0` and `shop/web:5.0.0`. Nothing is written yet |
| 2   | Choose "Confirm"                                                                      | After a few seconds a link "Review pull request" appears; "Open bump PR" is gone                 |
| 3   | Read the link address                                                                 | `https://forge.example.internal/example/infra/pull/<n>`                                          |
| 4   | Open `/timeline`                                                                      | A row "Bump pull request #n opened for ... shop/web 5.0.0"                                       |
| 5   | Search the cards for a button that applies the update                                 | None: infra-plane never applies it                                                               |

**Reset:** none (the fake forge keeps the PR; restart the demo to clear it)
**Notes:**

### E10-S3 Already has a PR

| Use case  | Actor | Help note | e2e today                            | Automate |
| --------- | ----- | --------- | ------------------------------------ | -------- |
| UC-E10 S3 | Owner | estate    | image-updates.spec.ts (quickstart 3) | yes      |

**Start:** the world after E10-S1 · at `/updates`
**Setup:** none

| #   | Do                                        | Expect                                                                                                        |
| --- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 1   | Read the region "docker-example-01/proxy" | The minor update caddy 2.7 to 2.8                                                                             |
| 2   | Look at its card                          | A link "Review pull request" to `https://forge.example.internal/owner/repo/pull/12`; no "Open bump PR" button |

**Reset:** On `/agents#schedules` delete the schedule `Walk image updates`
**Notes:**
