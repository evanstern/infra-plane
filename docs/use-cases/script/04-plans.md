# Script: D. Plans

This file expects the demo seed with nothing changed by earlier areas, apart from what areas A to C
leave behind (nothing that matters here). You are signed in as the Owner
(`operator@example.internal`). It leaves some VMs stopped and some plans pending on purpose, so
read each **Reset** before moving on. The tests change the fake hypervisor, the fake runtime and
other fakes in memory. A few cannot be undone one by one: D08, D09 and D11 say so, and the file ends
with a "restart the demo" note.

Conventions used below:

- `pnpm demo:fake stop|start <name>` changes a VM out of band (control port 9500). VM names are
  `demo-web` (9001), `demo-db` (9002), `demo-ci` (9003), `demo-off` (9004).
- A rollback leaves a VM stopped when the snapshot holds no memory. Start the VM again in the Reset.
- All snapshot work in this file uses VM 9002 (`demo-db`). Safety snapshots (`ip-safety-xxxxxxxx`)
  pile up on purpose: D05-S5 needs more than three.
- "Plan page" means `/plans/<id>`. The id is whatever the address shows.

---

## UC-D01 Read and approve a plan

### D01-S1 Approve and run

| Use case  | Actor | Help note                 | e2e today                                                            | Automate |
| --------- | ----- | ------------------------- | -------------------------------------------------------------------- | -------- |
| UC-D01 S1 | Owner | plan-page, approve-a-plan | quickstart.spec.ts ("reboot: plan, approve, apply from the browser") | partly   |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9001`
**Setup:** none

| #   | Do                                                   | Expect                                                                                                                                                                  |
| --- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Open the "Actions" menu in the head, choose "Reboot" | The plan page opens. The title is "Restart demo-web". The status badge reads "Plan status: pending"                                                                     |
| 2   | Read the head of the page                            | "Requested by" with your name, the time, "expires" with a countdown, one sentence "Asks the guest of demo-web to restart." and facts "VM", "Now", "Waits", "Afterwards" |
| 3   | Look at the tab row                                  | Tabs "Steps", "Checks", "Exactly what will run", "What it touches". No "History" tab yet (nothing has happened)                                                         |
| 4   | Choose the tab "Exactly what will run"               | The heading "The raw change" and the line "Raw action: vm.reboot". The raw parameters are pretty JSON, 2-space indents (R7)                                             |
| 5   | Choose the tab "What it touches"                     | A "Target" line and "Expected result: The VM restarts and is running again."                                                                                            |
| 6   | Choose "Approve and run"                             | The plan runs. GAP-L3-1: you should see "Step n of m", the step in words and elapsed time, but each fake step ends in about 50 ms and no percentage is ever reported    |
| 7   | Wait for the status                                  | "Plan status: applied" and "outcome: succeeded"                                                                                                                         |
| 8   | Look below the card                                  | A "Task log" with the lines of the task, and a card "Outcome" with "succeeded"                                                                                          |
| 9   | Choose the tab "History"                             | A line "Approved by" with your name and "plan version 1". A table "Audit trail" with columns Time, Actor, Surface, Tool, Target, Outcome, Plan, Hash                    |

**Reset:** none (the VM is running again)
**Notes:**

### D01-S2 Approve only, run later

| Use case  | Actor | Help note      | e2e today                                                  | Automate |
| --------- | ----- | -------------- | ---------------------------------------------------------- | -------- |
| UC-D01 S2 | Owner | approve-a-plan | snapshots.spec.ts (helpers `approve` and `applyInBrowser`) | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9001`
**Setup:** none

| #   | Do                           | Expect                                                                                                        |
| --- | ---------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 1   | "Actions" menu, "Reboot"     | A new plan page, "Plan status: pending"                                                                       |
| 2   | Choose "Approve only"        | "Plan status: approved"                                                                                       |
| 3   | Read the band under the head | "Approved. Nothing has run yet." and "The plan runs when you press Run now." and "Lapses at hh:mm, in n min." |
| 4   | Check the buttons            | One button "Run now". No "Approve and run", no "Approve only", no "Reject"                                    |
| 5   | Choose "Run now"             | The plan runs                                                                                                 |
| 6   | Wait for the status          | "Plan status: applied" and "outcome: succeeded"; the band is gone                                             |

**Reset:** none
**Notes:**

### D01-S3 Reject

| Use case  | Actor | Help note      | e2e today                                    | Automate |
| --------- | ----- | -------------- | -------------------------------------------- | -------- |
| UC-D01 S3 | Owner | approve-a-plan | drift-checks.spec.ts (rejects pending plans) | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9001`
**Setup:** none

| #   | Do                                                       | Expect                                                                                                                            |
| --- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 1   | "Actions" menu, "Reboot"                                 | A new plan page, "Plan status: pending"                                                                                           |
| 2   | Choose "Reject"                                          | "Plan status: rejected". The approve buttons are gone                                                                             |
| 3   | Look below the card                                      | A line "Turns this rejected plan into a draft task case, so a run fails if the assistant proposes it again." with a button for it |
| 4   | Choose "Plans" in the breadcrumb, then the tab "Not run" | The rejected plan is listed there, state "rejected", title "Restart demo-web"                                                     |

**Reset:** none (leave the plan; D03 reads it)
**Notes:**

### D01-S4 Target changed since planning

| Use case  | Actor | Help note      | e2e today                                                                  | Automate |
| --------- | ----- | -------------- | -------------------------------------------------------------------------- | -------- |
| UC-D01 S4 | Owner | approve-a-plan | quickstart.spec.ts ("drift: a change after planning invalidates the plan") | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9003`
**Setup:** none

| #   | Do                                                     | Expect                                                                                                      |
| --- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| 1   | "Actions" menu, "Shut down"                            | A plan page, title "Shut down demo-ci", "Plan status: pending"                                              |
| 2   | Choose "Approve only"                                  | "Plan status: approved" and the band "Approved. Nothing has run yet."                                       |
| 3   | In a terminal: `pnpm demo:fake stop demo-ci`           | Prints "demo-ci: stopped"                                                                                   |
| 4   | Back in the browser choose "Run now"                   | A notice: "The VM changed after this plan was made, so the plan is invalidated. Plan the change again."     |
| 5   | Look at the status badge                               | GAP-L3-2: "Plan status: invalid". The use case says the approval stands; the page shows the plan as invalid |
| 6   | Open "demo-ci" in the Estate tree, then "Actions" menu | "Start" is offered, "Shut down" is not (the VM is stopped)                                                  |

**Reset:** `pnpm demo:fake start demo-ci`
**Notes:** Doing step 2 with "Approve and run" instead of "Approve only" shows the refusal in the band as "It was not run: <reason>" (plans.$id.tsx, `runRefusal`). Try both once.

### D01-S5 Plan changed since viewed

| Use case  | Actor | Help note      | e2e today | Automate |
| --------- | ----- | -------------- | --------- | -------- |
| UC-D01 S5 | Owner | approve-a-plan | none      | partly   |

**Start:** demo seed · signed in as Owner · two browser tabs, A and B
**Setup:** In tab A open `/estate/vms/9001`, "Actions" menu, "Reboot". Copy the plan address and open it in tab B. Both tabs show "Plan status: pending".

| #   | Do                                                     | Expect                                                                                       |
| --- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| 1   | In tab A choose "Approve only"                         | Tab A shows "Plan status: approved"                                                          |
| 2   | In tab B (still showing pending) choose "Approve only" | A notice: "This plan changed while you were reviewing it. Review it again before deciding."  |
| 3   | Look at tab B                                          | The page reloaded itself: "Plan status: approved", the band "Approved. Nothing has run yet." |

**Reset:** In tab B choose "Run now" (the reboot is harmless), or choose nothing and let it lapse
**Notes:** The use case says "the stored plan changed". The only way to change it from the UI is a decision in another tab, which moves the plan out of pending. The server answers `stale-version` or a conflict; the page treats both the same way (plans.$id.tsx:160).

### D01-S6 Plan expired

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-D01 S6 | Owner | plans     | none      | no       |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9001`
**Setup:** The plan lifetime is 15 minutes (`IP_PLAN_TTL_MINUTES`, default 15, apps/server/src/config.ts:1069). The demo does not set it. Either:
(a) create a "Reboot" plan for 9001 now, leave it pending, and run the rest of this test 16 minutes later (do other tests meanwhile; this is the plan D03 uses too); or
(b) set a one-minute lifetime and restart the app (this resets every fake world):
`printf 'services:\n  app:\n    environment:\n      IP_PLAN_TTL_MINUTES: "1"\n' | docker compose -f deploy/compose.demo.yaml -f - up -d app`

| #   | Do                                                                       | Expect                                                                                                |
| --- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| 1   | With the plan still pending, keep its page open until the countdown ends | The countdown beside "expires" reads "expired"                                                        |
| 2   | Choose "Approve only"                                                    | The page does not approve. An alert shows the server's reason (the server text is "plan has expired") |
| 3   | Reload the page                                                          | "Plan status: expired". No approve buttons                                                            |
| 4   | Open `/plans`, choose the tab "Not run"                                  | The plan is listed with state "expired"                                                               |
| 5   | Choose the tab "Needs you"                                               | The plan is not listed                                                                                |

**Reset:** for setup (b): `docker compose -f deploy/compose.demo.yaml up -d app` (back to the normal lifetime; also resets the fakes)
**Notes:**

### D01-S7 Step output

| Use case  | Actor | Help note | e2e today                              | Automate |
| --------- | ----- | --------- | -------------------------------------- | -------- |
| UC-D01 S7 | Owner | plan-page | runbooks.spec.ts (host command output) | partly   |

**Start:** demo seed · signed in as Owner · at the finished reboot plan from D01-S1 (find it under `/plans?status=finished`)
**Setup:** Rows 6 to 9 need a finished host-command plan. Run the demo runbook once from the Docs tab of VM 9004 (area G walks it: "Runbook: snapshot a VM", approve step 3 with "Approve only", then "Run now"). If you have not done area G, do rows 1 to 5 now and rows 6 to 9 after it.

| #   | Do                                                                                       | Expect                                                                                             |
| --- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 1   | On the plan page stay on the tab "Steps"                                                 | A list "Steps": each step on one line with its number, words, a status badge and a time            |
| 2   | Choose the first step                                                                    | It opens in place: its kind (for example `vm.reboot`), its parameters, and an "Output" block       |
| 3   | Read the "Output" block                                                                  | The lines of the task log, for the fake hypervisor: "starting...", "working...", "TASK OK"         |
| 4   | Look for "Show all"                                                                      | GAP-L3-3: no "Show all N lines" button. Fake tasks write 3 lines and the button needs more than 10 |
| 5   | Open the raw JSON of the step                                                            | A block "Step 1 as sent", pretty JSON                                                              |
| 6   | Open the host-command plan from the runbook run (its step "Run the command on the host") | The step opens to an "Output" heading with "exit code 0"                                           |
| 7   | Read the first stream                                                                    | A heading "Standard output (stdout)" with text containing "load average"                           |
| 8   | Read the second stream                                                                   | A heading "Standard error (stderr)" with "Nothing was written."                                    |
| 9   | Search the page for any secret value                                                     | None shown (the output is scrubbed)                                                                |

**Reset:** none for rows 1 to 5. For rows 6 to 9 follow area G's reset for the runbook (delete its snapshot).
**Notes:**

### D01-S8 Deep link to a tab

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-D01 S8 | Owner | plan-page | none      | yes      |

**Start:** demo seed · signed in as Owner · any plan page open; its id in the address
**Setup:** none

| #   | Do                                                               | Expect                                                      |
| --- | ---------------------------------------------------------------- | ----------------------------------------------------------- |
| 1   | Change the address to end in `#checks` and press Enter           | The tab "Checks" is selected                                |
| 2   | Change it to `#touches`                                          | The tab "What it touches" is selected                       |
| 3   | Change it to `#raw`                                              | The tab "Exactly what will run" is selected                 |
| 4   | Change it to `#history`                                          | The tab "History" is selected (when the plan has a history) |
| 5   | Choose the tab "Steps"                                           | The address ends in `#steps`                                |
| 6   | Open a new browser tab with the plan address ending in `#checks` | The new tab opens on "Checks"                               |

**Reset:** none
**Notes:** The tab ids are `steps`, `checks`, `raw`, `touches`, `history` (packages/ui/src/components/ds/plan-card.tsx:1081).

---

## UC-D02 Approve a destructive plan

Setup used by D02-S1 to D02-S3: take a snapshot `walk-a` on VM 9002 first.

### D02-S1 Acknowledge, approve, run

| Use case  | Actor | Help note                  | e2e today                                                                     | Automate |
| --------- | ----- | -------------------------- | ----------------------------------------------------------------------------- | -------- |
| UC-D02 S1 | Owner | approve-a-destructive-plan | snapshots.spec.ts, quickstart.spec.ts ("snapshot, then destructive rollback") | partly   |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9002/snapshots`
**Setup:** In "New snapshot" type Name `walk-a`, choose "Take snapshot", then "Approve and run" and wait for "outcome: succeeded". Return to `/estate/vms/9002/snapshots`. The table in the card "Snapshots" lists `walk-a`.

| #   | Do                                                                                           | Expect                                                                                                                                                                   |
| --- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | In the row `walk-a` choose "Roll back"                                                       | A plan page opens. An amber band with the heading "Destructive action" and a countdown "left"                                                                            |
| 2   | Read the band and the card                                                                   | A box "What will be lost" with two lines (the VM's current state is replaced by snapshot `walk-a`; everything since is lost)                                             |
| 3   | Look above the tabs                                                                          | "The raw change" with "Raw action: snapshot.rollback" and parameters. There is no tab "Exactly what will run"                                                            |
| 4   | Choose the tab "Steps"                                                                       | Step 1 "Take a snapshot" (the safety snapshot), step 2 "Roll the VM back to the snapshot"                                                                                |
| 5   | Look at the buttons                                                                          | Two numbered lines "1 Acknowledge the loss" and "2 Approve". A button "Approve rollback" that is disabled. No "Approve and run"                                          |
| 6   | Tick the checkbox "I understand demo-db (VMID 9002) loses all changes since snapshot walk-a" | The line 1 shows "done". "Approve rollback" is enabled. GAP-L3-4: the use case says the box is "Acknowledge the loss"; that is the step name, the box has a longer label |
| 7   | Choose "Approve rollback"                                                                    | "Plan status: approved". The band "Approved. Nothing has run yet." with "Run now"                                                                                        |
| 8   | Choose "Run now"                                                                             | "Plan status: applied", "outcome: succeeded"                                                                                                                             |
| 9   | Open `/estate/vms/9002/snapshots`                                                            | The card "Safety snapshots" lists one `ip-safety-xxxxxxxx` row. The VM shows "stopped"                                                                                   |

**Reset:** `pnpm demo:fake start demo-db`. Leave `walk-a` for D02-S2; D02-S3 and D05 use fresh ones.
**Notes:**

### D02-S2 Not acknowledged

| Use case  | Actor | Help note                  | e2e today                                         | Automate |
| --------- | ----- | -------------------------- | ------------------------------------------------- | -------- |
| UC-D02 S2 | Owner | approve-a-destructive-plan | quickstart.spec.ts (button disabled until ticked) | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9002/snapshots` · snapshot `walk-a` still listed
**Setup:** none

| #   | Do                                     | Expect                                                            |
| --- | -------------------------------------- | ----------------------------------------------------------------- |
| 1   | In the row `walk-a` choose "Roll back" | A destructive plan page                                           |
| 2   | Look at "Approve rollback"             | Disabled                                                          |
| 3   | Press Ctrl+Enter (or Cmd+Enter)        | Nothing is approved (no keyboard shortcut for a destructive plan) |
| 4   | Tick the box, then untick it           | "Approve rollback" is enabled, then disabled again                |
| 5   | Choose "Reject"                        | "Plan status: rejected"                                           |

**Reset:** In the snapshot list delete `walk-a`: row `walk-a`, "Delete", tick the box, "Approve delete", "Run now". (Same flow as D05-S4.) The VM stays running.
**Notes:**

### D02-S3 Only on the plan page

| Use case  | Actor | Help note                  | e2e today | Automate |
| --------- | ----- | -------------------------- | --------- | -------- |
| UC-D02 S3 | Owner | approve-a-destructive-plan | none      | partly   |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9002/snapshots`
**Setup:** Take a snapshot `walk-s3` (Name, "Take snapshot", "Approve and run"). Then in its row choose "Roll back" and leave the plan pending. Copy the plan address.

| #   | Do                                                                                                                   | Expect                                                                                                                     |
| --- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 1   | Open `/inbox`                                                                                                        | An item for the pending rollback plan (kind "plan.pending")                                                                |
| 2   | Choose the item                                                                                                      | Its detail shows a plan block                                                                                              |
| 3   | Read the block                                                                                                       | "Destructive. Review and approve on the plan page." and a link "Open the plan page". No approve or run button              |
| 4   | Open the assistant panel and type: `show me the plan <the plan address>` (or ask it to roll back demo-db to walk-s3) | The plan block in chat shows the amber band, the target and the first line of what is lost, and a link. No approve buttons |
| 5   | Choose the link "Open the plan page"                                                                                 | The plan page opens with the approve guard (D02-S1)                                                                        |

**Reset:** On the plan page choose "Reject". Delete `walk-s3` as in D02-S2.
**Notes:** The runbook step (the fourth place the use case names) shows "This plan deletes or replaces something. Approve it on its plan page." (runbook-step-plan.tsx:135). The demo runbook has no destructive step, so it cannot be walked.

### D02-S4 Second-person rule

| Use case              | Actor | Help note          | e2e today | Automate |
| --------------------- | ----- | ------------------ | --------- | -------- |
| UC-D02 S4 (UC-A03 S5) | Owner | plans-and-approval | none      | no       |

**Start:** demo seed · signed in as Owner
**Setup:** Take a snapshot `walk-s4` on VM 9002 as in D02-S3. Roll back to it to open a destructive plan.

| #   | Do                                                                                                                         | Expect                                                                                                              |
| --- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 1   | Read the top of the plan page                                                                                              | "You are the only approver for this plan; your approval is recorded as a self-approval."                            |
| 2   | Tick the box, choose "Approve rollback"                                                                                    | "Plan status: approved"                                                                                             |
| 3   | Read the page                                                                                                              | "Approved by the person who proposed it, as a self-approval: no other approver existed."                            |
| 4   | Choose the tab "History"                                                                                                   | "Approved by" with your name                                                                                        |
| 5   | Try to see the refusal: sign in as the scoped operator (`DEMO_USER=media@example.internal`) and propose a destructive plan | GAP-L3-5: cannot be done. The scoped operator's scope is the `shop` stack only and no destructive plan exists there |

**Reset:** On the approved plan choose "Run now", then `pnpm demo:fake start demo-db`; delete `walk-s4` and its safety snapshot is left in place (D05-S5 uses it)
**Notes:** The refusal itself (a proposer blocked while another eligible approver exists) needs two people whose scopes both cover a VM. The demo bindings give no such pair (deploy/demo/authz-bindings.json).

---

## UC-D03 Find a plan

### D03-S1 Needs you

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-D03 S1 | Owner | plans     | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9001`
**Setup:** Make one plan wait: "Actions" menu, "Reboot", and leave it pending. Make a second one, choose "Approve only", leave it approved. Then open `/plans`.

| #   | Do                       | Expect                                                                                                                                                           |
| --- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Look at the page         | Title "Plans". A "VM" field with the placeholder "VMID" and a button "Filter". A tab row "Plans by state"                                                        |
| 2   | Look at the selected tab | "Needs you" with a number (at least 2)                                                                                                                           |
| 3   | Look at the other tabs   | "Running", "Finished", "Not run", "All" carry no number                                                                                                          |
| 4   | Read one row             | A state badge ("pending" or "approved"), the title "Restart demo-web", the first fact (for example "VM: demo-web"), who proposed it, and a time such as "2m ago" |
| 5   | Hover the time           | A tooltip with the exact moment                                                                                                                                  |
| 6   | Choose the row           | The plan page opens                                                                                                                                              |

**Reset:** none (the two plans stay; D03-S2 reads them)
**Notes:**

### D03-S2 Other tabs

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-D03 S2 | Owner | plans     | none      | yes      |

**Start:** the world after D01 to D03-S1 · signed in as Owner · at `/plans`
**Setup:** none

| #   | Do                                                            | Expect                                                                 |
| --- | ------------------------------------------------------------- | ---------------------------------------------------------------------- |
| 1   | Choose the tab "Running"                                      | "No plans here." (nothing is applying)                                 |
| 2   | Choose the tab "Finished"                                     | The applied plans (the reboot from D01-S1 and others), state "applied" |
| 3   | Choose the tab "Not run"                                      | Rejected, expired and invalid plans (from D01-S3, D01-S4, D01-S6)      |
| 4   | Choose the tab "All"                                          | Every plan, newest first                                               |
| 5   | Reject or run every plan in "Needs you", then reload `/plans` | The page opens on "All", and "All" starts with "Nothing needs you."    |

**Reset:** none
**Notes:**

### D03-S3 Filter by VM

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-D03 S3 | Owner | plans     | none      | yes      |

**Start:** the world after D03-S2 · at `/plans?status=all`
**Setup:** none

| #   | Do                               | Expect                                                             |
| --- | -------------------------------- | ------------------------------------------------------------------ |
| 1   | Type `9003` in the "VM" field    | The field shows 9003                                               |
| 2   | Choose "Filter"                  | Only the plans of VM 9003 (the shutdown from D01-S4), in every tab |
| 3   | Type `9001`, choose "Filter"     | Only the plans of 9001                                             |
| 4   | Clear the field, choose "Filter" | Every plan again                                                   |

**Reset:** none
**Notes:**

### D03-S4 Link to a tab

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-D03 S4 | Owner | plans     | none      | yes      |

**Start:** the world after D03-S3 · signed in as Owner
**Setup:** none

| #   | Do                            | Expect                                                        |
| --- | ----------------------------- | ------------------------------------------------------------- |
| 1   | Open `/plans?status=finished` | The tab "Finished" is selected                                |
| 2   | Open `/plans?status=pending`  | The tab "Needs you" is selected (pending is held by that tab) |
| 3   | Open `/plans?status=rejected` | The tab "Not run" is selected                                 |
| 4   | Open `/plans?status=nonsense` | The page opens on its default tab                             |
| 5   | Choose "All", then press Back | The previous tab is selected again (the tab sets `?status=`)  |

**Reset:** none
**Notes:**

---

## UC-D04 Change a VM's power state

### D04-S1 Shut down a running VM

| Use case  | Actor | Help note                      | e2e today                                   | Automate |
| --------- | ----- | ------------------------------ | ------------------------------------------- | -------- |
| UC-D04 S1 | Owner | start-shut-down-or-reboot-a-vm | quickstart.spec.ts ("drift" uses Shut down) | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9001` · `demo-web` running
**Setup:** none

| #   | Do                                 | Expect                                                                                                                |
| --- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| 1   | "Actions" menu, choose "Shut down" | A plan page, title "Shut down demo-web", sentence "Asks the guest of demo-web to shut down and waits for it to stop." |
| 2   | Read the facts                     | "VM", "Now: demo-web is running", a wait fact, "If the guest ignores it: The task fails and demo-web keeps running"   |
| 3   | Choose "Approve and run"           | The plan runs                                                                                                         |
| 4   | Wait                               | "Plan status: applied", "outcome: succeeded"                                                                          |
| 5   | Open `/estate/vms/9001`            | The status badge in the head reads "stopped"                                                                          |

**Reset:** `pnpm demo:fake start demo-web`
**Notes:**

### D04-S2 Start a stopped VM

| Use case  | Actor | Help note                      | e2e today                                             | Automate |
| --------- | ----- | ------------------------------ | ----------------------------------------------------- | -------- |
| UC-D04 S2 | Owner | start-shut-down-or-reboot-a-vm | quickstart.spec.ts (inventory shows "Start demo-off") | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9004` · `demo-off` stopped
**Setup:** none

| #   | Do                             | Expect                                                              |
| --- | ------------------------------ | ------------------------------------------------------------------- |
| 1   | "Actions" menu, choose "Start" | A plan page, title "Start demo-off", sentence "Powers on demo-off." |
| 2   | Choose "Approve and run"       | The plan runs                                                       |
| 3   | Wait                           | "Plan status: applied", "outcome: succeeded"                        |
| 4   | Open `/estate/vms/9004`        | The status badge reads "running"                                    |

**Reset:** `pnpm demo:fake stop demo-off`
**Notes:**

### D04-S3 Reboot

| Use case  | Actor | Help note                      | e2e today                                                            | Automate |
| --------- | ----- | ------------------------------ | -------------------------------------------------------------------- | -------- |
| UC-D04 S3 | Owner | start-shut-down-or-reboot-a-vm | quickstart.spec.ts ("reboot: plan, approve, apply from the browser") | partly   |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9001`
**Setup:** none

| #   | Do                                               | Expect                                                                                                                                   |
| --- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "Details" in the head and note the uptime | An uptime value (for example "2h 10m")                                                                                                   |
| 2   | "Actions" menu, choose "Reboot"                  | A plan page "Restart demo-web"                                                                                                           |
| 3   | Choose "Approve and run", wait                   | "Plan status: applied", "outcome: succeeded"                                                                                             |
| 4   | Open `/estate/vms/9001` and open "Details"       | The uptime is smaller than before (reset). GAP-L3-6 if the fake keeps its fixed uptime: the fake hypervisor does not model uptime resets |
| 5   | Read the head                                    | The VM is "running"                                                                                                                      |

**Reset:** none
**Notes:** Check whether the fake changes `uptime` at all; if not, record it under GAP-L3-6.

### D04-S4 Only fitting actions

| Use case  | Actor | Help note                      | e2e today | Automate |
| --------- | ----- | ------------------------------ | --------- | -------- |
| UC-D04 S4 | Owner | start-shut-down-or-reboot-a-vm | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9001`
**Setup:** none

| #   | Do                                                                          | Expect                                                                                  |
| --- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 1   | Open the "Actions" menu of `demo-web` (running)                             | "Shut down", "Reboot", "Back up now", "Check this VM", "Explain this VM". No "Start"    |
| 2   | Close it, go to `/estate/vms/9004` and open "Actions" (`demo-off`, stopped) | "Start", "Back up now", "Check this VM", "Explain this VM". No "Shut down", no "Reboot" |
| 3   | `pnpm demo:fake stop demo-web`, reload `/estate/vms/9001`, open "Actions"   | "Start" is offered, "Shut down" and "Reboot" are not                                    |

**Reset:** `pnpm demo:fake start demo-web`
**Notes:**

### D04-S5 Outside change between plan and apply

| Use case  | Actor | Help note      | e2e today                                                                  | Automate |
| --------- | ----- | -------------- | -------------------------------------------------------------------------- | -------- |
| UC-D04 S5 | Owner | approve-a-plan | quickstart.spec.ts ("drift: a change after planning invalidates the plan") | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9003`
**Setup:** none

| #   | Do                                                     | Expect                                                                                                                           |
| --- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| 1   | "Actions" menu, "Shut down"                            | A plan page "Shut down demo-ci", pending                                                                                         |
| 2   | "Approve only"                                         | "Plan status: approved"                                                                                                          |
| 3   | `pnpm demo:fake stop demo-ci`                          | Prints "demo-ci: stopped"                                                                                                        |
| 4   | "Run now"                                              | "The VM changed after this plan was made, so the plan is invalidated. Plan the change again." (same as D01-S4; GAP-L3-2 applies) |
| 5   | Open `/estate/vms/9003` and choose "Actions" > "Start" | A new plan to start the VM (this is "plan again")                                                                                |

**Reset:** Reject the new start plan. `pnpm demo:fake start demo-ci`
**Notes:**

---

## UC-D05 Take, roll back and delete snapshots

### D05-S1 Take

| Use case  | Actor | Help note       | e2e today                             | Automate |
| --------- | ----- | --------------- | ------------------------------------- | -------- |
| UC-D05 S1 | Owner | take-a-snapshot | snapshots.spec.ts, quickstart.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9002/snapshots` · `demo-db` running
**Setup:** none

| #   | Do                                                 | Expect                                                                                                                                        |
| --- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Read the card "Snapshots"                          | "This VM has no snapshots." or only the rows left by D02                                                                                      |
| 2   | In the card "New snapshot" type `walk-b` in "Name" | The help line "Lowercase letters, digits, - and _. Starts with a letter. Rule: [a-z][a-z0-9_-]+, at most 40 characters." shows                |
| 3   | Type `taken by the walk` in "Description"          | Text is accepted (optional, at most 1000 characters)                                                                                          |
| 4   | Tick "Include memory", then untick it              | The box toggles (leave it off)                                                                                                                |
| 5   | Choose "Take snapshot"                             | A plan page "Take a snapshot of demo-db", sentence "Takes a snapshot of demo-db named walk-b.", facts "Snapshot: walk-b", "Holds: Disks only" |
| 6   | Choose "Approve and run"                           | "Plan status: applied", "outcome: succeeded"                                                                                                  |
| 7   | Open `/estate/vms/9002/snapshots`                  | The table in "Snapshots" lists `walk-b` with the description, a "Taken" time and Memory "no"                                                  |

**Reset:** none (D05-S2 to D05-S4 use `walk-b`)
**Notes:**

### D05-S2 Bad name

| Use case  | Actor | Help note       | e2e today | Automate |
| --------- | ----- | --------------- | --------- | -------- |
| UC-D05 S2 | Owner | take-a-snapshot | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9002/snapshots`
**Setup:** none

| #   | Do                                                | Expect                                                                                                                                         |
| --- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Type `Bad-Name` in "Name", choose "Take snapshot" | GAP-L3-7: the browser blocks the submit with its own "match the requested format" bubble. The app shows no message of its own. No plan is made |
| 2   | Type `1abc` in "Name", choose "Take snapshot"     | The same bubble; still on the Snapshots tab                                                                                                    |
| 3   | Type `a` (one letter), choose "Take snapshot"     | The bubble about the length (at least 2 characters)                                                                                            |
| 4   | Open `/plans`                                     | No new plan for these names                                                                                                                    |

**Reset:** clear the field
**Notes:** The rule is the field's `pattern` and `minLength` (vm-snapshots.tsx:194). Capitals are refused only by the pattern.

### D05-S3 Roll back

| Use case  | Actor | Help note                                   | e2e today                                                                  | Automate |
| --------- | ----- | ------------------------------------------- | -------------------------------------------------------------------------- | -------- |
| UC-D05 S3 | Owner | take-a-snapshot, approve-a-destructive-plan | snapshots.spec.ts ("a rollback plan shows the safety snapshot step first") | yes      |

**Start:** the world after D05-S1 · signed in as Owner · at `/estate/vms/9002/snapshots` · `walk-b` listed
**Setup:** none

| #   | Do                                                                              | Expect                                                                    |
| --- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| 1   | In the row `walk-b` choose "Roll back"                                          | A destructive plan, title "Roll demo-db back to walk-b"                   |
| 2   | Open the tab "Steps"                                                            | Step 1 "Take a snapshot", step 2 "Roll the VM back to the snapshot"       |
| 3   | Choose step 1                                                                   | Its parameters show a name like `ip-safety-xxxxxxxx`                      |
| 4   | Tick "I understand demo-db (VMID 9002) loses all changes since snapshot walk-b" | "Approve rollback" is enabled                                             |
| 5   | Choose "Approve rollback", then "Run now"                                       | "Plan status: applied", "outcome: succeeded"                              |
| 6   | Open `/estate/vms/9002`                                                         | The VM is "stopped" (no memory in the snapshot), at the state of `walk-b` |
| 7   | Open `/estate/vms/9002/snapshots`                                               | A new `ip-safety-xxxxxxxx` row in "Safety snapshots"                      |

**Reset:** `pnpm demo:fake start demo-db`
**Notes:**

### D05-S4 Delete

| Use case  | Actor | Help note                                   | e2e today                                                | Automate |
| --------- | ----- | ------------------------------------------- | -------------------------------------------------------- | -------- |
| UC-D05 S4 | Owner | take-a-snapshot, approve-a-destructive-plan | snapshots.spec.ts ("delete a snapshot through its plan") | yes      |

**Start:** the world after D05-S3 · signed in as Owner · at `/estate/vms/9002/snapshots`
**Setup:** none

| #   | Do                                                                    | Expect                                                                                                                             |
| --- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 1   | In the row `walk-b` choose "Delete"                                   | A destructive plan, title "Delete a snapshot of demo-db"; "What will be lost" says `walk-b` will be deleted and cannot be restored |
| 2   | Tick the box "I understand demo-db (VMID 9002) loses snapshot walk-b" | "Approve delete" is enabled                                                                                                        |
| 3   | Choose "Approve delete", then "Run now"                               | "Plan status: applied", "outcome: succeeded"                                                                                       |
| 4   | Open `/estate/vms/9002/snapshots`                                     | `walk-b` is no longer in the table                                                                                                 |

**Reset:** none
**Notes:**

### D05-S5 Safety snapshots

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-D05 S5 | Owner | vm-page   | none      | partly   |

**Start:** the world after D05-S4 · signed in as Owner · at `/estate/vms/9002/snapshots`
**Setup:** "Plan clean-up" shows only when a safety snapshot is past the keep rule (more than 3 per VM, or older than 30 days: `IP_SAFETY_SNAPSHOT_KEEP`, `IP_SAFETY_SNAPSHOT_MAX_AGE_DAYS`). Earlier tests left 2 safety snapshots on 9002. Take a snapshot `walk-c`, then roll it back twice (each: "Roll back", tick the box, "Approve rollback", "Run now", then `pnpm demo:fake start demo-db`). That gives 4.

| #   | Do                                        | Expect                                                                                       |
| --- | ----------------------------------------- | -------------------------------------------------------------------------------------------- |
| 1   | Read the card "Safety snapshots"          | A table with columns Name, Taken, Age, Memory. Each row `ip-safety-xxxxxxxx`                 |
| 2   | Read the oldest row                       | A link "Open the plan" (the plan that made it) and the small line "past the keep rule"       |
| 3   | Choose "Plan clean-up"                    | A destructive plan, title "Delete a snapshot of demo-db" (names the oldest safety snapshots) |
| 4   | Tick the box, "Approve delete", "Run now" | "Plan status: applied"                                                                       |
| 5   | Open `/estate/vms/9002/snapshots`         | The old safety snapshot is gone. "Plan clean-up" no longer shows                             |

**Reset:** Delete `walk-c` (row "Delete", box, "Approve delete", "Run now").
**Notes:** On a VM with no safety snapshots the card says "This VM has no safety snapshots. To clean them up on a schedule, add a schedule for Propose safety snapshot clean-up on Automation." (check on VM 9001).

---

## UC-D06 Back up a VM now

### D06-S1 Back up now

| Use case  | Actor | Help note               | e2e today                                             | Automate |
| --------- | ----- | ----------------------- | ----------------------------------------------------- | -------- |
| UC-D06 S1 | Owner | vm-page, backups-report | backups.spec.ts ("back up now: plan, approve, apply") | partly   |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9001` · VM `demo-web`
**Setup:** none

| #   | Do                                   | Expect                                                                                                                                                    |
| --- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | "Actions" menu, choose "Back up now" | A plan page, title "Back up demo-web", sentence "Backs up demo-web to backups while it keeps running."                                                    |
| 2   | Read the facts                       | "Saved to: backups", "Size", "Newest so far" (the 6 h old seeded backup), "Touches: Nothing on demo-web; it keeps running"                                |
| 3   | Choose the tab "What it touches"     | A heading "Disks" with a list "Included disks": `scsi0: included, ...`, and "Estimated size: ..."                                                         |
| 4   | Choose "Approve and run"             | The plan runs. GAP-L3-8: the use case says the running step shows a real percentage bar; the fake task log never has a percentage line, so no bar appears |
| 5   | Wait                                 | "Plan status: applied", "outcome: succeeded"                                                                                                              |
| 6   | Open `/estate/vms/9001/backups`      | The list "Backups, newest first" has a new first entry such as "just now" or "1m ago", above "6h ago" and "1d ago"                                        |

**Reset:** none (the fake keeps the new backup; later tests in E expect it, see E02-S3)
**Notes:** The same action is on the Backups tab as the button "Back up now" (backup-subject.tsx).

### D06-S2 Skipped disk

| Use case           | Actor | Help note                | e2e today | Automate |
| ------------------ | ----- | ------------------------ | --------- | -------- |
| UC-D06 S2 (UC-J06) | Owner | backups-report, settings | none      | no       |

**Start:** demo seed · signed in as Owner · at `/settings`
**Setup:** The demo sets no skip file (`IP_BACKUP_SKIP_FILE` is not in deploy/compose.demo.yaml) and the fake hypervisor has no control hook for a passed-through disk (`setBackupDisks` is called only by tests). GAP-L3-9: this scene cannot be shown on the demo as shipped.

| #   | Do                                                                                                                          | Expect                                                                                                                               |
| --- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Open "Skipped disks" in Settings                                                                                            | A list of skipped disks, or "No disk is on the skip list."                                                                           |
| 2   | Choose "Add skipped disk", fill "VMID" `9001`, "Disk (for example scsi1)" `scsi1`, "Reason" `passed through`, choose "Save" | A row "VM 9001 scsi1"                                                                                                                |
| 3   | Open `/estate/vms/9001`, "Actions" > "Back up now"                                                                          | The plan is refused until Proxmox marks the disk `backup=0` (the section says so), or on a host that has the disk, the plan lists it |
| 4   | Open the tab "What it touches" of a backup plan                                                                             | A list "Skipped disks": `scsi1: skipped, <reason>`                                                                                   |

**Reset:** In Settings > "Skipped disks" open the row, remove the entry.
**Notes:** Rows 3 and 4 need a hypervisor that reports the disk. Run on a real host or accept the gap.

---

## UC-D07 Restart or stop a container

### D07-S1 Restart

| Use case  | Actor | Help note  | e2e today       | Automate |
| --------- | ----- | ---------- | --------------- | -------- |
| UC-D07 S1 | Owner | stack-page | runtime.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/stacks/docker-example-01%2Fshop`
**Setup:** none

| #   | Do                                                    | Expect                                                                                                         |
| --- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 1   | In the list "Containers" choose the line `shop-web-1` | It opens in place: "Image", "Restarts" ("0 since it started"), "Storage", and the buttons "Restart" and "Stop" |
| 2   | Choose "Restart"                                      | A plan page, title "Restart shop-web-1"                                                                        |
| 3   | Choose "Approve and run", wait                        | "Plan status: applied", "outcome: succeeded"                                                                   |
| 4   | Go back to the stack and open `shop-web-1`            | "Restarts" reads "1 since it started"                                                                          |

**Reset:** none
**Notes:** The audit row for this plan has the tool `plan_change` and the target `shop-web-1` (runtime.spec.ts).

### D07-S2 Stop

| Use case  | Actor | Help note  | e2e today | Automate |
| --------- | ----- | ---------- | --------- | -------- |
| UC-D07 S2 | Owner | stack-page | none      | yes      |

**Start:** the world after D07-S1 · at `/estate/stacks/docker-example-01%2Fshop`
**Setup:** none

| #   | Do                                                  | Expect                                                                                                        |
| --- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 1   | Open `shop-web-1`, choose "Stop"                    | A plan page, title "Stop shop-web-1"                                                                          |
| 2   | Choose "Approve and run", wait                      | "Plan status: applied", "outcome: succeeded"                                                                  |
| 3   | Go back to the stack, read the line of `shop-web-1` | The state mark says stopped and the line reads "not running". "Stop" is no longer offered, "Restart" still is |

**Reset:** `curl -X POST http://localhost:9502/runtime/docker-example-01/workloads/demo-shop-web/start`
**Notes:**

### D07-S3 Host unreachable

| Use case  | Actor | Help note                     | e2e today | Automate |
| --------- | ----- | ----------------------------- | --------- | -------- |
| UC-D07 S3 | Owner | stack-page, runtime-relay doc | none      | partly   |

**Start:** the world after D07-S2 (reset) · at `/estate/stacks/docker-example-01%2Fshop`
**Setup:** none

| #   | Do                                                                                        | Expect                                                                                                                                                                        |
| --- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Open `shop-web-1`, choose "Restart", then "Approve only"                                  | "Plan status: approved"                                                                                                                                                       |
| 2   | In a terminal: `curl -X POST http://localhost:9502/runtime/docker-example-01/unreachable` | HTTP 204                                                                                                                                                                      |
| 3   | Choose "Run now"                                                                          | The plan does not succeed. The page names the reason (outcome "failed" with a message, or the invalidated notice). GAP-L3-10: check which of the two; the code has both paths |
| 4   | Open the stack page                                                                       | An alert: "Host docker-example-01 is unreachable. Showing the last read ... Changes are disabled until it responds."                                                          |
| 5   | Look at the container lines                                                               | No "Restart" or "Stop" buttons (changes are disabled)                                                                                                                         |
| 6   | Open `/estate/vms/9001` Overview, "What runs here"                                        | The stack lines still list `shop` and `proxy`                                                                                                                                 |

**Reset:** `curl -X DELETE http://localhost:9502/runtime/docker-example-01/unreachable`
**Notes:** The exact failure text depends on the plan's state when the host drops; record it here.

### D07-S4 One-container stack

| Use case  | Actor | Help note  | e2e today                        | Automate |
| --------- | ----- | ---------- | -------------------------------- | -------- |
| UC-D07 S4 | Owner | stack-page | runtime.spec.ts ("quickstart 5") | yes      |

**Start:** demo seed · at `/estate/stacks/docker-example-01%2Fproxy`
**Setup:** none

| #   | Do                                                              | Expect                                                                     |
| --- | --------------------------------------------------------------- | -------------------------------------------------------------------------- |
| 1   | Open the "Actions" menu in the head (named "Actions for proxy") | Items "Restart proxy-edge-1", "Stop proxy-edge-1" and "Explain this stack" |
| 2   | Choose "Restart proxy-edge-1"                                   | A plan page, title "Restart proxy-edge-1"                                  |
| 3   | Choose "Approve and run", wait                                  | "Plan status: applied", "outcome: succeeded"                               |
| 4   | Open the stack page of `shop` and its "Actions" menu            | Only "Explain this stack" (the stack has three containers)                 |

**Reset:** none
**Notes:**

---

## UC-D08 Deploy a stack

Order matters here: S1 changes the `shop`; S3 reads the result; S2 changes the `proxy`. Run S1, S2, S3 in this order, once per fresh demo.

### D08-S1 Deploy

| Use case  | Actor | Help note  | e2e today                           | Automate |
| --------- | ----- | ---------- | ----------------------------------- | -------- |
| UC-D08 S1 | Owner | stack-page | deploy.spec.ts (quickstart 1, 2, 3) | yes      |

**Start:** demo seed (fresh) · signed in as Owner · at `/estate/stacks/docker-example-01%2Fshop`
**Setup:** none

| #   | Do                                  | Expect                                                                                                                                                                                       |
| --- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "Deploy" in the head         | A plan page, title "Deploy shop on docker-example-01"                                                                                                                                        |
| 2   | Choose the tab "What it touches"    | The revision pair `shop-rev-1 → shop-rev-2`                                                                                                                                                  |
| 3   | Choose "Exactly what will run"      | Regions "Compose diff" (with `registry.example.internal/shop/web:4.1.0` and `:4.2.0`) and "Check-mode diff". The raw command reads `demo-runner deploy docker-example-01/shop at shop-rev-2` |
| 4   | Choose "What it touches" again      | A blast radius list                                                                                                                                                                          |
| 5   | Choose "Approve and run"            | The task log streams: "TASK [pull images]", "pulled the images of the stack", "TASK [start services]", "web is up", "worker is up"                                                           |
| 6   | Wait                                | "Plan status: applied", "outcome: succeeded", card "Outcome"                                                                                                                                 |
| 7   | Open the tab "Changes" of the stack | A table "Deploy history" lists `shop-rev-2` first, marked "current" with a succeeded badge; `shop-rev-1` below with a button "Roll back to shop-rev-1"                                       |

**Reset:** none. A deploy cannot be undone on the demo; restart the demo when you are done with D08 to D09 (see the end of this file).
**Notes:**

### D08-S2 Deploy fails

| Use case  | Actor | Help note  | e2e today                     | Automate |
| --------- | ----- | ---------- | ----------------------------- | -------- |
| UC-D08 S2 | Owner | stack-page | deploy.spec.ts (quickstart 5) | yes      |

**Start:** the world after D08-S1 · at `/estate/stacks/docker-example-01%2Fproxy`
**Setup:** none

| #   | Do                                          | Expect                                                                                                                                 |
| --- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "Deploy"                             | A plan page, title "Deploy proxy on docker-example-01"                                                                                 |
| 2   | Choose "Approve and run", wait              | "outcome: failed". The task log contains "the web service did not become healthy"                                                      |
| 3   | Open the tab "Changes" of the `proxy` stack | The "Deploy history" table still lists the earlier revision as "current"; the failed deploy is a row with a failed badge               |
| 4   | Open `/inbox`                               | An item "Deploy of proxy failed"; its detail has the link "Open the deploy plan" and a list "Last runner events" with the failure line |

**Reset:** none (restart the demo later)
**Notes:**

### D08-S3 Nothing to deploy

| Use case  | Actor | Help note  | e2e today                                 | Automate |
| --------- | ----- | ---------- | ----------------------------------------- | -------- |
| UC-D08 S3 | Owner | stack-page | deploy.spec.ts (quickstart 2, last lines) | yes      |

**Start:** the world after D08-S1 (the `shop` deployed at its declared revision) · at `/estate/stacks/docker-example-01%2Fshop`
**Setup:** none

| #   | Do                           | Expect                                               |
| --- | ---------------------------- | ---------------------------------------------------- |
| 1   | Read the head                | Instead of the button: the text "Deploy: up to date" |
| 2   | Look for a "Deploy" button   | None                                                 |
| 3   | Open `/plans?status=pending` | No new plan was made by looking at the page          |

**Reset:** none
**Notes:** If you press "Deploy" in another tab while the stack is up to date, the server answers `deploy.up_to_date` and the head shows the same text (stack-deploy-action.tsx).

---

## UC-D09 Reconcile drift on its own schedule

### D09-S1 Switch on

| Use case  | Actor | Help note  | e2e today                                | Automate |
| --------- | ----- | ---------- | ---------------------------------------- | -------- |
| UC-D09 S1 | Owner | stack-page | drift-checks.spec.ts (quickstart 1 to 4) | partly   |

**Start:** the world after D08 · signed in as Owner · at `/plans`
**Setup:** Reject any plan that is pending for the `shop` stack (an open deploy plan stops a new one being proposed): open each in "Needs you" whose title starts "Deploy shop" and choose "Reject". Then add the drift check: at `/agents#schedules` choose "New schedule", Title `Walk drift check`, Job "Drift check", Every `1`, Unit "days", "Create schedule".

| #   | Do                                                                          | Expect                                                                                                       |
| --- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 1   | Open `/estate/stacks/docker-example-01%2Fshop`, choose the line "Reconcile" | It opens; a switch "Reconcile" is off. The sentence says Reconcile is off                                    |
| 2   | Turn the switch on                                                          | The switch is on; the sentence says it was switched on here                                                  |
| 3   | At `/agents#schedules` find "Walk drift check", choose "Run now"            | The row shows a succeeded badge within a minute                                                              |
| 4   | Run it a second time                                                        | Same                                                                                                         |
| 5   | Open `/inbox`                                                               | One item "stack.deploy on shop" (a pending deploy plan), not two                                             |
| 6   | Choose the item, then "Open the plan"                                       | A plan page "Deploy shop on docker-example-01" with "via drift.check" in the head and "Plan status: pending" |
| 7   | Do not approve                                                              | Nothing has applied; the stack's deploy history is unchanged                                                 |

**Reset:** Choose "Reject" on the plan. Leave the schedule for D09-S2.
**Notes:**

### D09-S2 Switch off

| Use case  | Actor | Help note  | e2e today                           | Automate |
| --------- | ----- | ---------- | ----------------------------------- | -------- |
| UC-D09 S2 | Owner | stack-page | drift-checks.spec.ts (quickstart 4) | partly   |

**Start:** the world after D09-S1 (Reconcile on, no pending shop plan, schedule "Walk drift check" present)
**Setup:** none

| #   | Do                                                            | Expect                                                                          |
| --- | ------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| 1   | At the `shop` stack open "Reconcile" and turn the switch off  | The switch is off; the sentence says "switched it off here"                     |
| 2   | At `/agents#schedules` choose "Run now" on "Walk drift check" | A succeeded badge                                                               |
| 3   | Open `/plans?status=pending`                                  | No new deploy plan for `shop`                                                   |
| 4   | Open `/inbox`                                                 | An item "Stack shop differs from what is declared" (the drift item still shows) |
| 5   | Open `/estate/reports/drift`                                  | A row for `docker-example-01/shop` that still says what differs                 |

**Reset:** On `/agents#schedules` open "More actions" on "Walk drift check", choose "Delete", then "Delete schedule" in the dialog
**Notes:**

---

## UC-D10 Patch a host and reboot it

D10 uses VM 9002 so that VM 9001 keeps its security updates for the Hygiene report (E08).

### D10-S1 Patch

| Use case  | Actor | Help note | e2e today        | Automate |
| --------- | ----- | --------- | ---------------- | -------- |
| UC-D10 S1 | Owner | plan-page | patching.spec.ts | partly   |

**Start:** demo seed · signed in as Owner
**Setup:** Collect hygiene once: `/agents#schedules`, "New schedule", Title `Walk hygiene`, Job "Collect host hygiene", Every `6`, Unit "hours", "Create schedule", then "Run now" and wait for the succeeded badge.

| #   | Do                               | Expect                                                                            |
| --- | -------------------------------- | --------------------------------------------------------------------------------- |
| 1   | Open `/estate/vms/9002/health`   | A region "Host hygiene" with a block "Updates" showing "n pending, 0 security"    |
| 2   | Choose "Plan all updates"        | A plan page, action "Install pending package updates on the VM"                   |
| 3   | Read the tab "Steps"             | Step 1 "Take a snapshot" (safety), then "Install the pending updates"             |
| 4   | Choose the tab "What it touches" | A heading "Packages" and a table "Packages to update" with columns Name, From, To |
| 5   | Choose "Approve and run", wait   | "Plan status: applied", "outcome: succeeded"                                      |
| 6   | Read the card "Patch result"     | "n packages changed." and "Reboot required" (see D10-S2)                          |

**Reset:** none (leave the schedule `Walk hygiene` for D10-S2; delete it after)
**Notes:** On VM 9001 the same flow offers "Plan security updates" and ends with "No reboot required". Do not run it before E08.

### D10-S2 Reboot required

| Use case  | Actor | Help note | e2e today                                                             | Automate |
| --------- | ----- | --------- | --------------------------------------------------------------------- | -------- |
| UC-D10 S2 | Owner | plan-page | patching.spec.ts ("a patch that needs a reboot offers Plan a reboot") | yes      |

**Start:** the world after D10-S1 · on the patched plan's page
**Setup:** none

| #   | Do                                 | Expect                                                                                                    |
| --- | ---------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 1   | Read the card "Patch result"       | "Reboot required" and "The patch does not restart the VM. A reboot is its own plan, approved on its own." |
| 2   | Choose "Plan a reboot"             | A new plan page "Restart demo-db", pending                                                                |
| 3   | Look at the first plan             | Unchanged: applied. The reboot is a separate plan                                                         |
| 4   | Choose "Reject" on the reboot plan | "Plan status: rejected" (so E08 still finds "reboot needed")                                              |

**Reset:** On `/agents#schedules` delete the schedule `Walk hygiene` ("More actions", "Delete", "Delete schedule")
**Notes:**

### D10-S3 No patch user

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-D10 S3 | Owner | plan-page | none      | no       |

**Start:** demo seed · signed in as Owner
**Setup:** Every demo VM that has hygiene facts is a patch target; the one without (9004) is unreachable and shows no "Updates" block. GAP-L3-11: the scene cannot be shown on the demo.

| #   | Do                                                          | Expect                                                                                                                      |
| --- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 1   | Open the Health tab of a VM with facts but no patch account | In the block "Updates": "Patching is not set up for this host (see docs/host-hygiene.md#5-patching)." No "Plan ..." buttons |
| 2   | Open the Health tab of a node                               | "Patch nodes by hand."                                                                                                      |

**Reset:** none
**Notes:** Row 1 needs a host configured without a `patch` entry (docs/host-hygiene.md section 5). Row 2 can be tried on `node-a` if hygiene reads it; otherwise skip.

---

## UC-D11 Change proxy routes and DNS records

### D11-S1 Push routes

| Use case  | Actor | Help note | e2e today                           | Automate |
| --------- | ----- | --------- | ----------------------------------- | -------- |
| UC-D11 S1 | Owner | none      | network.spec.ts (quickstart 1 to 3) | yes      |

**Start:** demo seed (fresh) · signed in as Owner · at `/estate/services/proxy/routes`
**Setup:** none

| #   | Do                                     | Expect                                                                                                     |
| --- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 1   | Read the table "Routes of edge"        | Rows `shop` (changed), `wiki` (missing), `legacy` (extra), `docs` (in sync)                                |
| 2   | Choose "Plan sync of edge"             | A plan page, "Plan status: pending"                                                                        |
| 3   | Choose the tab "Exactly what will run" | A region "Route diff" naming `fake-wiki.yml` and `fake-legacy.yml` and the target `http://192.0.2.20:8080` |
| 4   | Choose "Approve and run", wait         | "Plan status: applied"                                                                                     |
| 5   | Open `/estate/services/proxy/routes`   | `shop`, `wiki`, `docs` are in sync. No "changed" or "extra" rows. "Plan sync of edge" is disabled          |
| 6   | Open `/timeline`                       | A row "Routes of edge synced"                                                                              |

**Reset:** none; restart the demo at the end of this file
**Notes:**

### D11-S2 Push DNS records

| Use case  | Actor | Help note | e2e today                      | Automate |
| --------- | ----- | --------- | ------------------------------ | -------- |
| UC-D11 S2 | Owner | none      | network.spec.ts (quickstart 4) | yes      |

**Start:** demo seed (fresh, D11-S1 may have run) · at `/estate/services/dns/dns-records`
**Setup:** none

| #   | Do                                      | Expect                                                                                                 |
| --- | --------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 1   | Read the table "DNS records of lan"     | `wiki.example.internal` missing, `shop.example.internal` in sync, `printer.example.internal` unmanaged |
| 2   | Choose "Plan sync of lan"               | A plan page                                                                                            |
| 3   | Choose the tab "Exactly what will run"  | A region "DNS records" listing `wiki.example.internal` and not `printer.example.internal`              |
| 4   | Choose "Approve and run", wait          | "Plan status: applied"                                                                                 |
| 5   | Open `/estate/services/dns/dns-records` | `wiki.example.internal` in sync; `printer.example.internal` still unmanaged                            |
| 6   | Open `/timeline`                        | A row "DNS records of lan synced"                                                                      |

**Reset:** none; restart the demo at the end of this file
**Notes:**

### D11-S3 Read-back mismatch

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-D11 S3 | Owner | none      | none      | no       |

**Start:** demo seed · signed in as Owner
**Setup:** GAP-L3-12: the fake proxy and DNS servers have no control port, so the read-back cannot be made to differ (apps/server/src/index.ts has no `IP_NETWORK_CONTROL_PORT`).

| #   | Do                              | Expect                                            |
| --- | ------------------------------- | ------------------------------------------------- |
| 1   | Plan a sync, approve and run it | The outcome says the files read back do not match |
| 2   | Open the Inbox                  | The out-of-sync item is still there               |

**Reset:** none
**Notes:**

---

## UC-D12 Renew a certificate

### D12-S1 Renew

| Use case  | Actor | Help note | e2e today            | Automate |
| --------- | ----- | --------- | -------------------- | -------- |
| UC-D12 S1 | Owner | none      | cert-renewal.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/agents#schedules`
**Setup:** Put the wiki certificate about 5.5 days out and read it:
`curl -X POST "http://localhost:9507/expiry/demo/items/demo%3Acertificate%3Awiki.example.internal%3A443" -d "{\"notAfter\":\"$(date -u -d '+5 days 12 hours' +%Y-%m-%dT%H:%M:%SZ)\"}"`
Then on the schedule "Collect expiry readings" choose "Run now" and wait.

| #   | Do                                     | Expect                                                                                                                     |
| --- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 1   | Open `/estate/reports/expiry?tab=all`  | The row for `wiki.example.internal:443` says "Expires in 5 days" and has a button "Renew wiki.example.internal:443"        |
| 2   | Choose the button                      | A plan page, title "Renew the certificate wiki.example.internal:443"                                                       |
| 3   | Read the sentence                      | "Runs the renew and reload commands on ..." (the host)                                                                     |
| 4   | Choose the tab "Exactly what will run" | The commands `'certbot' 'renew'` and `'systemctl' 'reload' 'nginx'`                                                        |
| 5   | Choose "Approve and run", wait         | "Plan status: applied", "outcome: succeeded". Outcome text "succeeded: renewed: wiki.example.internal:443 now expires ..." |
| 6   | Open `/estate/reports/expiry?tab=all`  | The row now says "Expires in 89 days" or "90 days" and is not flagged                                                      |
| 7   | Open `/inbox`                          | The item "wiki.example.internal:443 expires in ..." is gone                                                                |

**Reset:** Run the Setup command again to move the date back, then "Run now" on "Collect expiry readings"
**Notes:**

### D12-S2 No renewal entry

| Use case  | Actor | Help note | e2e today                                                | Automate |
| --------- | ----- | --------- | -------------------------------------------------------- | -------- |
| UC-D12 S2 | Owner | none      | cert-renewal.spec.ts ("only on the covered certificate") | yes      |

**Start:** demo seed · at `/estate/reports/expiry`
**Setup:** none

| #   | Do                                         | Expect                                                                  |
| --- | ------------------------------------------ | ----------------------------------------------------------------------- |
| 1   | Choose the tab "All"                       | Eight rows (five certificates, a domain, a VPN key, two tunnels in all) |
| 2   | Count the buttons named "Renew ..."        | One: on `wiki.example.internal:443`                                     |
| 3   | Look at the row `git.example.internal:443` | No "Renew" button                                                       |
| 4   | Look at the row `old.example.internal:443` | Says "Expired"; no "Renew" button                                       |

**Reset:** none
**Notes:**

---

## UC-D13 See a check run in a sandbox

The demo does not switch the sandbox on: `IP_SANDBOX` and `IP_SANDBOX_CHECKS_FILE` are absent from deploy/compose.demo.yaml. GAP-L3-13 covers the four tests below. Run them on a stack started with `IP_SANDBOX=fake` and a recipes file (docs/sandbox/README.md, "Check recipes") or leave them. The steps are written as the use case intends.

### D13-S1 Passed

| Use case  | Actor | Help note      | e2e today | Automate |
| --------- | ----- | -------------- | --------- | -------- |
| UC-D13 S1 | Owner | sandbox-checks | none      | no       |

**Start:** a stack with `IP_SANDBOX=fake` and a `compose` recipe · signed in as Owner · at `/estate/stacks/docker-example-01%2Fshop`
**Setup:** GAP-L3-13

| #   | Do                      | Expect                                                       |
| --- | ----------------------- | ------------------------------------------------------------ |
| 1   | Choose "Deploy"         | A plan page                                                  |
| 2   | Choose the tab "Checks" | "Checked in a sandbox: passed" followed by "(compose, fake)" |
| 3   | Choose "Output"         | A block with the redacted excerpt (at most 4 KiB)            |

**Reset:** Reject the plan
**Notes:**

### D13-S2 Failed

| Use case  | Actor | Help note      | e2e today | Automate |
| --------- | ----- | -------------- | --------- | -------- |
| UC-D13 S2 | Owner | sandbox-checks | none      | no       |

**Start:** as D13-S1, with a stack whose compose file fails the check (an image that is not a string)
**Setup:** GAP-L3-13

| #   | Do                          | Expect                                                                               |
| --- | --------------------------- | ------------------------------------------------------------------------------------ |
| 1   | Open the plan, tab "Checks" | "Checked in a sandbox: failed" with "(compose, fake, exit 1)"                        |
| 2   | Read below                  | "Warning: the configuration did not pass its check. The plan can still be approved." |
| 3   | Look at the buttons         | "Approve and run" is enabled                                                         |

**Reset:** Reject the plan
**Notes:**

### D13-S3 Not checked

| Use case  | Actor | Help note      | e2e today | Automate |
| --------- | ----- | -------------- | --------- | -------- |
| UC-D13 S3 | Owner | sandbox-checks | none      | no       |

**Start:** as D13-S1 with `IP_SANDBOX_MAX_OPEN` reached so no sandbox can open
**Setup:** GAP-L3-13

| #   | Do                          | Expect                                                                            |
| --- | --------------------------- | --------------------------------------------------------------------------------- |
| 1   | Open the plan, tab "Checks" | "Not checked in a sandbox." with the reason and "The plan can still be approved." |
| 2   | Read the status             | The plan is pending, not failed or invalid                                        |

**Reset:** none
**Notes:**

### D13-S4 Output blocked by the guard

| Use case  | Actor | Help note             | e2e today | Automate |
| --------- | ----- | --------------------- | --------- | -------- |
| UC-D13 S4 | Owner | sandbox-checks, guard | none      | no       |

**Start:** as D13-S1 with a check whose output the guard blocks
**Setup:** GAP-L3-13. GAP-L3-14: the page has no separate "guard blocked" label. The contract says the guard's reasons replace the excerpt (packages/contracts/src/sandbox.ts:90), so they appear under "Output" as text.

| #   | Do                                           | Expect                                      |
| --- | -------------------------------------------- | ------------------------------------------- |
| 1   | Open the plan, tab "Checks", choose "Output" | The guard's reasons, not the command output |

**Reset:** none
**Notes:**

---

## UC-D14 Apply with a short-lived credential

### D14-S1 Minted and revoked

| Use case  | Actor                    | Help note | e2e today           | Automate |
| --------- | ------------------------ | --------- | ------------------- | -------- |
| UC-D14 S1 | Owner; Credential broker | none      | credentials.spec.ts | yes      |

**Start:** demo seed (the fake Proxmox broker is on) · signed in as Owner · at `/estate/vms/9003/snapshots`
**Setup:** none

| #   | Do                                                 | Expect                                                                                                                                                                                |
| --- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Type `walk-cred` in "Name", choose "Take snapshot" | A plan page "Take a snapshot of demo-ci"                                                                                                                                              |
| 2   | Choose "Approve and run", wait                     | "Plan status: applied", "outcome: succeeded"                                                                                                                                          |
| 3   | Choose the tab "History"                           | GAP-L3-15: the use case says History shows the credential minted and revoked. The "Audit trail" table has no credential column or row; the audit entry carries the credential id only |
| 4   | Open `/settings?open=credentials`                  | A section "Credentials" with a list "Credential adapters" containing "Proxmox"                                                                                                        |
| 5   | On the "Proxmox" item choose "Details"             | A dialog with a table "Recently issued credentials"                                                                                                                                   |
| 6   | Read the first row                                 | A credential id, a link to the plan you just applied, and the word "revoked"                                                                                                          |
| 7   | Search the page for "fake-secret"                  | Not found: ids only, never values (R4)                                                                                                                                                |

**Reset:** Delete `walk-cred` on VM 9003 (row "Delete", box, "Approve delete", "Run now")
**Notes:**

### D14-S2 Mint fails

| Use case  | Actor                    | Help note | e2e today | Automate |
| --------- | ------------------------ | --------- | --------- | -------- |
| UC-D14 S2 | Owner; Credential broker | none      | none      | no       |

**Start:** demo seed · signed in as Owner
**Setup:** GAP-L3-16: the fake broker can fail (`failIssue`, packages/core/src/app/credentials/fake-broker.ts:31) but nothing in the app exposes that as a control port, so the demo cannot make a mint fail.

| #   | Do                                                   | Expect                                                                                      |
| --- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| 1   | Approve and run any VM plan while the broker is down | The plan fails and its outcome says credentials are unavailable (`credentials.unavailable`) |
| 2   | Open `/settings?open=credentials`                    | No credential is listed for this plan; the standing token was not used                      |

**Reset:** none
**Notes:**

---

## End of file: restart the demo

The pending plans, deploys, route and DNS syncs, and snapshots above cannot all be undone one at a
time. Before area E, restart the demo from a clean seed if you want its numbers to match the
expectations there:

```sh
docker compose -f deploy/compose.demo.yaml down -v
docker compose -f deploy/compose.demo.yaml up -d --build --wait
```

Area E works either way, but its counts (subjects, backups) change if D06 ran.
