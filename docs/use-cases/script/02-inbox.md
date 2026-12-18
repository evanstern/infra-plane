# Script: B. Inbox

The daily triage page. The file expects the state area A left behind: a clean demo seed, signed in
as the **Owner**, no snoozed or dismissed items, no open incidents. Most tests start at `/inbox` in a
window at least 1000 px wide (the list and the evidence sit side by side from that width). The demo
always holds these items, which the tests use by name:

- "demo-db: newest backup failed verification" (VM 9002, group "Cannot wait", address
  `/inbox/backup.verification-failed%3Avm%3A9002`).
- "demo-off: no backup" (VM 9004, group "This week").
- A down check (`/inbox/check.down%3Ademo-checks%3Ademo_cache`, group "Cannot wait") and a silent check
  (`/inbox/check.silent%3Ademo-checks%3Ademo_scratch`, group "This week").
- "Stack proxy differs from what is declared", the same for "shop" and "metrics".
- "Secret db-password is overdue for rotation" (group "When you can").
- Unknown devices, an expiring certificate, hygiene and storage items, and an IaC workspace item.

Items about collectors that read on a timer (expiry, storage, hygiene, image updates) may take a few
minutes after the demo starts. Image-update items need one run of the `image-updates.read` schedule
(see e2e/image-updates.spec.ts). Item counts differ between runs; tests say "the first item under"
where an exact count would be a lie.

### B01-S1 Read the ranked list

| Use case  | Actor | Help note | e2e today     | Automate |
| --------- | ----- | --------- | ------------- | -------- |
| UC-B01 S1 | Owner | inbox     | inbox.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/` (window 1440 px wide)
**Setup:** none

| #   | Do                                  | Expect                                                                                                                                                        |
| --- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Open `http://localhost:8080/`       | The address becomes `/inbox` and the heading "Inbox" shows                                                                                                    |
| 2   | Read the line under the heading     | "N items need you, one per decision." (or "1 item needs you, ...")                                                                                            |
| 3   | Read the top bar link for the Inbox | Its name reads "Inbox, N items need you" and it is marked current                                                                                             |
| 4   | Read the group headings in order    | "Cannot wait, N items" first, then "This week, N items", then "When you can, N items"                                                                         |
| 5   | Read one row under "Cannot wait"    | A state pill, a "since" time with a word (for example "failed verification"), the title in bold, the entity in mono text and the next action as a quiet label |
| 6   | Read the top row without opening it | The title says what is wrong in words, for example "demo-db: newest backup failed verification"                                                               |

**Reset:** none

### B01-S2 Nothing needs you

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-B01 S2 | Owner | inbox     | (none)    | no       |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** none. The demo has many items and no control that clears them, so this test clears them one by one with "Dismiss".

| #   | Do                                                                                   | Expect                                                   |
| --- | ------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| 1   | Choose the first item, choose "Dismiss", fill "Reason" with `test`, choose "Confirm" | The item leaves and the list returns to the Quiet panel  |
| 2   | Repeat step 1 until no row is left                                                   | The count in the line under the heading falls each time  |
| 3   | Read the line under the heading                                                      | "Nothing needs you."                                     |
| 4   | Read the list area                                                                   | The text "Nothing needs you" shows where the groups were |
| 5   | Read the top bar link for the Inbox                                                  | Its name has no count of items that need you             |

**Reset:** Choose "Show" in the foot line, then choose "Undo" on every row in "Snoozed and dismissed". If an item came back as a new item, restart the demo.
**Notes:** Some items (a plan waiting, an open incident) have no "Dismiss"; record any that block a clean list.

### B01-S3 See what was checked and is fine

| Use case  | Actor | Help note | e2e today     | Automate |
| --------- | ----- | --------- | ------------- | -------- |
| UC-B01 S3 | Owner | inbox     | inbox.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox` (no item selected, window 1440 px wide)
**Setup:** none

| #   | Do                                | Expect                                                                                                                                 |
| --- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Look at the right-hand side       | A section with the heading "Quiet: checked and not in the inbox" shows (it shows when no item is open; it is not a control that opens) |
| 2   | Read the lines under that heading | Each line has a count pill and a link saying what was checked and found fine                                                           |
| 3   | Read the "Reads" group            | The text "N of M reads answered" and a list named "Reads" with each source, its state and "last read ..."                              |
| 4   | Read the last paragraph           | One sentence stating the ranking rule                                                                                                  |
| 5   | Choose any row in the list        | The Quiet panel is replaced by the item's evidence                                                                                     |

**Reset:** none

### B01-S4 The list updates

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-B01 S4 | Owner | inbox     | (none)    | partly   |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** In a shell: `pnpm demo:fake stop demo-web`

| #   | Do                                                   | Expect                                                                                                                                          |
| --- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Wait one minute, watching the list without reloading | A new item about "demo-web" appears in the right group (GAP-L1-10: no Inbox kind for a stopped VM was found; record what, if anything, appears) |
| 2   | If nothing appears, reload the page                  | The item shows after the reload                                                                                                                 |
| 3   | Choose the item                                      | Its evidence names "demo-web" and a time for each fact                                                                                          |

**Reset:** `pnpm demo:fake start demo-web`
**Notes:** Record whether the list changed without a reload. The list reads on load and after an action; no timer was found in the page code.

### B02-S1 Evidence beside the list

| Use case  | Actor | Help note | e2e today     | Automate |
| --------- | ----- | --------- | ------------- | -------- |
| UC-B02 S1 | Owner | inbox     | inbox.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox` (window 1440 px wide)
**Setup:** none

| #   | Do                                                                                      | Expect                                                                                                                |
| --- | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| 1   | Scroll the list down a little, then choose "demo-db: newest backup failed verification" | The address becomes `/inbox/backup.verification-failed%3Avm%3A9002` and an article with that title opens on the right |
| 2   | Read the top of the article                                                             | The title, a state pill, the entity link "demo-db" and the "since" text                                               |
| 3   | Read the table named "Evidence"                                                         | Columns "Fact", "Source" and "Age"; each fact has a source and an age                                                 |
| 4   | Read "Why it is here."                                                                  | One sentence starting "Cannot wait: the newest backup of demo-db failed verification"                                 |
| 5   | Read the two links at the end                                                           | "Open demo-db" and "Backups report"                                                                                   |
| 6   | Look at the list                                                                        | It has not moved: the same row is selected and the scroll is where it was                                             |

**Reset:** none

### B02-S2 Narrow screen

| Use case  | Actor | Help note | e2e today     | Automate |
| --------- | ----- | --------- | ------------- | -------- |
| UC-B02 S2 | Owner | inbox     | inbox.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox` · window 390 px wide
**Setup:** none

| #   | Do                                                                 | Expect                                                                                                     |
| --- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| 1   | Read under the heading                                             | One quiet line "N checks quiet, M of K reads answered." with a link "Coverage and reports"; no Quiet panel |
| 2   | Scroll the list down to the third group heading, then choose a row | The evidence replaces the list; the address is `/inbox/<item>`                                             |
| 3   | Read above the article                                             | A link "Back to the list"                                                                                  |
| 4   | Choose "Back to the list"                                          | The list shows again at `/inbox`                                                                           |
| 5   | Check the scroll position                                          | It is where you left it (record if it jumped to the top)                                                   |

**Reset:** Set the window wide again

### B02-S3 Item resolved meanwhile

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-B02 S3 | Owner | inbox     | (none)    | partly   |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** `curl -X POST localhost:9503/heartbeats/demo-heartbeat/lapse`

| #   | Do                                                                       | Expect                                                                                |
| --- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| 1   | Reload `/inbox` and choose the item that names "demo-heartbeat"          | Its evidence opens; copy the address                                                  |
| 2   | In a shell: `curl -X POST localhost:9503/heartbeats/demo-heartbeat/ping` | Status 204                                                                            |
| 3   | Open the copied address                                                  | The text "This item is no longer in the Inbox: it was resolved, or it never existed." |
| 4   | Choose "Back to the Inbox"                                               | The list shows and no row names "demo-heartbeat"                                      |

**Reset:** The ping in step 2 is the reset
**Notes:** The group may take a moment to close; reload once if the item is still there.

### B02-S4 Ask about this

| Use case  | Actor            | Help note | e2e today     | Automate |
| --------- | ---------------- | --------- | ------------- | -------- |
| UC-B02 S4 | Owner; Assistant | inbox     | inbox.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/inbox/backup.verification-failed%3Avm%3A9002`
**Setup:** none

| #   | Do                                                                 | Expect                                                                                                                                |
| --- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "Ask about this"                                            | The panel named "Assistant" opens                                                                                                     |
| 2   | Read the context line in the panel                                 | "Inbox · demo-db: newest backup failed verification"                                                                                  |
| 3   | Fill "Ask the assistant" with `Why is this here?` and choose "Ask" | A turn starts                                                                                                                         |
| 4   | Wait for the turn to finish                                        | The answer cites sources with citation chips (the use case says it answers; the button itself only adds the context and does not ask) |

**Reset:** Close the panel

### B03-S1 Snooze

| Use case  | Actor | Help note                       | e2e today     | Automate |
| --------- | ----- | ------------------------------- | ------------- | -------- |
| UC-B03 S1 | Owner | snooze-or-dismiss-an-inbox-item | inbox.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** none

| #   | Do                                                                            | Expect                                                                                                                        |
| --- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "demo-db: newest backup failed verification"                           | The evidence opens                                                                                                            |
| 2   | Choose "Snooze"                                                               | A form named "Snooze" opens with a "Reason" field, a "Snooze until" group and "Confirm" and "Cancel"                          |
| 3   | Read the "Snooze until" buttons                                               | "1 hour", "12 hours", "24 hours", "Next week", "Pick a time"                                                                  |
| 4   | Fill "Reason" with `Waiting for the maintenance window` and choose "24 hours" | A line "Until <day> <date>, <time>" shows under the buttons                                                                   |
| 5   | Choose "Confirm"                                                              | The address becomes `/inbox` and the row leaves its group                                                                     |
| 6   | Read the notice at the top of the list                                        | `Snoozed "demo-db: newest backup failed verification" until <time>.` with an "Undo" button                                    |
| 7   | Read the foot of the list                                                     | "1 snoozed" and a "Show" button                                                                                               |
| 8   | Choose "Show"                                                                 | A section "Snoozed and dismissed" lists the item with "Snoozed until <time>" and "Reason: Waiting for the maintenance window" |

**Reset:** In "Snoozed and dismissed" choose "Undo demo-db: newest backup failed verification"
**Notes:** To see it return after the time, use a snooze of "1 hour" and wait (Automate: no for that part).

### B03-S2 Undo at once

| Use case  | Actor | Help note                       | e2e today     | Automate |
| --------- | ----- | ------------------------------- | ------------- | -------- |
| UC-B03 S2 | Owner | snooze-or-dismiss-an-inbox-item | inbox.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** none

| #   | Do                                                                                   | Expect                                                  |
| --- | ------------------------------------------------------------------------------------ | ------------------------------------------------------- |
| 1   | Snooze "demo-db: newest backup failed verification" for "1 hour" with `Testing undo` | The row leaves and the notice with "Undo" shows         |
| 2   | Choose "Undo" in the notice                                                          | The row is back in "Cannot wait"; the foot line is gone |
| 3   | Open `/audit` and set "Show" to "Everything", choose "Filter"                        | Rows for `inbox.snooze` and the undo are listed         |

**Reset:** none (the item is back)

### B03-S3 Dismiss

| Use case  | Actor | Help note                       | e2e today     | Automate |
| --------- | ----- | ------------------------------- | ------------- | -------- |
| UC-B03 S3 | Owner | snooze-or-dismiss-an-inbox-item | inbox.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** none

| #   | Do                                                                       | Expect                                                                         |
| --- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| 1   | Choose "demo-db: newest backup failed verification" and choose "Dismiss" | A form named "Dismiss" opens: "Reason", "Confirm", "Cancel"; no "Snooze until" |
| 2   | Read the sentence in the form                                            | "The item hides until the facts it rests on change."                           |
| 3   | Fill "Reason" with `Known and tracked elsewhere` and choose "Confirm"    | The row leaves the list                                                        |
| 4   | Read the top bar link for the Inbox                                      | The count has fallen by one                                                    |
| 5   | Choose "Show" at the foot                                                | The item is listed with "Dismissed" and "Reason: Known and tracked elsewhere"  |

**Reset:** Choose "Undo demo-db: newest backup failed verification"

### B03-S4 Dismissed item returns when its facts change

| Use case  | Actor | Help note                       | e2e today | Automate |
| --------- | ----- | ------------------------------- | --------- | -------- |
| UC-B03 S4 | Owner | snooze-or-dismiss-an-inbox-item | (none)    | partly   |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** The backup item has no control that changes its facts, so this test uses an alert group, whose facts change with its severity. In a shell:
`curl -X POST localhost:8080/api/alerts/intake/demo -H "$DEMO_AUTH" -H 'content-type: application/json' -d '{"alerts":[{"id":"b03-test","name":"Disk almost full","status":"firing","severity":"warning","entity":"vm:9002","summary":"Disk almost full on the demo VM"}]}'`

| #   | Do                                                             | Expect                                                       |
| --- | -------------------------------------------------------------- | ------------------------------------------------------------ |
| 1   | Reload `/inbox`, choose the item "Disk almost full"            | Its evidence opens                                           |
| 2   | Choose "Dismiss", fill "Reason" with `Noted`, choose "Confirm" | The item leaves the list                                     |
| 3   | In a shell, post the same alert with `"severity":"critical"`   | Status 202                                                   |
| 4   | Reload `/inbox`                                                | The item "Disk almost full" is back, now under "Cannot wait" |

**Reset:** Post the alert again with `"status":"resolved"`, then reload `/inbox` and confirm no row names "Disk almost full"
**Notes:** This relies on the group's fingerprint being its id plus its severity. If the item does not return, record it.

### B03-S5 Restore from the list

| Use case  | Actor | Help note                       | e2e today     | Automate |
| --------- | ----- | ------------------------------- | ------------- | -------- |
| UC-B03 S5 | Owner | snooze-or-dismiss-an-inbox-item | inbox.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** Dismiss "demo-db: newest backup failed verification" with `Setup` as in B03-S3

| #   | Do                                                         | Expect                                    |
| --- | ---------------------------------------------------------- | ----------------------------------------- |
| 1   | Choose "Show" in the foot line                             | The section "Snoozed and dismissed" opens |
| 2   | Choose "Undo demo-db: newest backup failed verification"   | The row is back under "Cannot wait"       |
| 3   | Read the foot line                                         | It is gone (nothing hidden)               |
| 4   | Open `/audit`, "Show" set to "Everything", choose "Filter" | A row for the undo shows                  |

**Reset:** none

### B03-S6 Reason required (failure)

| Use case  | Actor | Help note                       | e2e today     | Automate |
| --------- | ----- | ------------------------------- | ------------- | -------- |
| UC-B03 S6 | Owner | snooze-or-dismiss-an-inbox-item | inbox.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** none

| #   | Do                                                                                                          | Expect                                                                                              |
| --- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 1   | Choose "demo-db: newest backup failed verification", choose "Snooze" and then "Confirm" with nothing filled | "Give a reason." shows under "Reason" and "Choose when the snooze ends." shows under "Snooze until" |
| 2   | Check the "Reason" field                                                                                    | It is marked invalid                                                                                |
| 3   | Choose "Cancel", choose "Dismiss", then "Confirm" with nothing filled                                       | "Give a reason." shows                                                                              |
| 4   | Choose "Cancel"                                                                                             | The form closes; the item is still in the list                                                      |

**Reset:** none

### B04-S1 Approve and run

| Use case  | Actor                       | Help note | e2e today     | Automate |
| --------- | --------------------------- | --------- | ------------- | -------- |
| UC-B04 S1 | Owner; Assistant (proposer) | inbox     | inbox.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9003/snapshots`
**Setup:** The demo has no schedule-proposed drill waiting, so make a plan the same way e2e does: fill "Name" with `b04-s1` and choose "Take snapshot". On the plan page do not approve; go to `/inbox`.

| #   | Do                                                                                                             | Expect                                                                                                                                                |
| --- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | In `/inbox` choose the row whose title ends "plan waiting for approval" (address starts `/inbox/plan.pending`) | The pane shows the plan block                                                                                                                         |
| 2   | Read the block                                                                                                 | A sentence on what the plan does and up to three facts; the buttons "Approve and run", "Approve only", "Reject"; a line "Lapses at <time>, in N min." |
| 3   | Check for a "Review and approve" link                                                                          | There is none                                                                                                                                         |
| 4   | Choose "Approve and run"                                                                                       | The block shows "Step n of m: <step>" with a bar                                                                                                      |
| 5   | Wait up to 40 seconds                                                                                          | The block shows the result in words; the row leaves the list                                                                                          |
| 6   | Open `/plans` and open the plan                                                                                | "Plan status: applied"                                                                                                                                |

**Reset:** Delete the snapshot `b04-s1` from `/estate/vms/9003/snapshots` with a plan, or leave it (no other test needs a clean "demo-ci")

### B04-S2 Approve only, run later

| Use case  | Actor | Help note | e2e today     | Automate |
| --------- | ----- | --------- | ------------- | -------- |
| UC-B04 S2 | Owner | inbox     | inbox.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** At `/estate/vms/9003/snapshots` fill "Name" with `b04-s2`, choose "Take snapshot", then go to `/inbox`

| #   | Do                                         | Expect                                                                                        |
| --- | ------------------------------------------ | --------------------------------------------------------------------------------------------- |
| 1   | Choose the "plan waiting for approval" row | The plan block shows                                                                          |
| 2   | Choose "Approve only"                      | The block shows "Approved. Nothing has run yet." with "Run now" and a lapse time              |
| 3   | Read the list                              | The pending row is gone; a new row "Approved, not run: <plan title>" sits under "Cannot wait" |
| 4   | Choose that row                            | Its pane shows "Run now" and "Lapses at <time>, in N min."                                    |
| 5   | Choose "Run now"                           | The block shows the steps, then the result                                                    |
| 6   | Read the list                              | The row "Approved, not run: ..." has left                                                     |

**Reset:** none (the snapshot `b04-s2` stays on "demo-ci")

### B04-S3 Approval lapses

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-B04 S3 | Owner | inbox     | (none)    | no       |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** The approval lapses after 15 minutes by default (`IP_PLAN_TTL_MINUTES`). To wait one minute instead, start the app with `IP_PLAN_TTL_MINUTES=1` in a compose override. Then make a plan: at `/estate/vms/9003/snapshots` fill "Name" with `b04-s3` and choose "Take snapshot".

| #   | Do                                                                | Expect                                                                                         |
| --- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 1   | In `/inbox` choose the pending plan row and choose "Approve only" | "Approved. Nothing has run yet." with the lapse time                                           |
| 2   | Wait past the lapse time, then reload `/inbox`                    | The row "Approved, not run: ..." has left the list                                             |
| 3   | Open the plan from `/plans`                                       | The plan shows as lapsed; "Lapsed. The approval ran out before the plan was run. Nothing ran." |

**Reset:** Remove the compose override and restart the demo

### B04-S4 Reject

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-B04 S4 | Owner | inbox     | (none)    | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** At `/estate/vms/9003/snapshots` fill "Name" with `b04-s4`, choose "Take snapshot", then go to `/inbox`

| #   | Do                                           | Expect                                                      |
| --- | -------------------------------------------- | ----------------------------------------------------------- |
| 1   | Choose the pending plan row, choose "Reject" | The block says it was rejected at <time> and "Nothing ran." |
| 2   | Read the list                                | The row has left                                            |
| 3   | Open the plan from `/plans`                  | "Plan status: rejected"                                     |

**Reset:** none

### B04-S5 Destructive plan

| Use case  | Actor | Help note                  | e2e today | Automate |
| --------- | ----- | -------------------------- | --------- | -------- |
| UC-B04 S5 | Owner | approve-a-destructive-plan | (none)    | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9003/snapshots`
**Setup:** Fill "Name" with `b04-s5`, choose "Take snapshot", on the plan page choose "Approve and run", wait for "Plan status: applied". Back on the snapshots tab choose "Roll back to b04-s5". Go to `/inbox`.

| #   | Do                                                    | Expect                                                                              |
| --- | ----------------------------------------------------- | ----------------------------------------------------------------------------------- |
| 1   | Choose the pending plan row for the rollback          | The pane shows the plan block                                                       |
| 2   | Read the block                                        | "Destructive. Review and approve on the plan page." and a link "Open the plan page" |
| 3   | Look for "Approve and run", "Approve only", "Run now" | None of them show                                                                   |
| 4   | Choose "Open the plan page"                           | The plan page opens, where the loss must be acknowledged                            |

**Reset:** On the plan page choose "Reject". Delete the snapshot `b04-s5` with a plan if needed.

### B04-S6 Guard-flagged plan

| Use case  | Actor            | Help note | e2e today | Automate |
| --------- | ---------------- | --------- | --------- | -------- |
| UC-B04 S6 | Owner; Assistant | guard     | (none)    | no       |

**Start:** demo seed with the guard on · signed in as Owner · at `/inbox`
**Setup:** The stock demo does not turn the guard on (GAP-L1-11: no `IP_GUARD` in the compose file). Add `IP_GUARD: fake` to a compose override and restart, then make the assistant propose a change in a turn the guard flags (see packages/guard-fake for the trigger text).

| #   | Do                                        | Expect                                                                                                                                  |
| --- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | In `/inbox` choose the flagged plan's row | The plan block shows                                                                                                                    |
| 2   | Read the block                            | The text "The guard flagged something this plan came from. Open it to review the reasons before approving." and a link "Open to review" |
| 3   | Check the approve buttons                 | "Approve and run" and "Approve only" are disabled                                                                                       |
| 4   | Choose "Reject"                           | The plan is rejected and the row leaves                                                                                                 |

**Reset:** Remove the compose override and restart the demo

### B05-S1 Investigate

| Use case  | Actor        | Help note                 | e2e today            | Automate |
| --------- | ------------ | ------------------------- | -------------------- | -------- |
| UC-B05 S1 | Owner; Agent | investigate-an-inbox-item | investigator.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox/check.down%3Ademo-checks%3Ademo_cache`
**Setup:** none

| #   | Do                                                   | Expect                                                                    |
| --- | ---------------------------------------------------- | ------------------------------------------------------------------------- |
| 1   | Read the evidence article                            | A button "Investigate" is enabled with the mark "starts a run"            |
| 2   | Choose "Investigate"                                 | The address becomes `/agents/runs/<id>`                                   |
| 3   | Wait up to 60 seconds                                | The run's state reads "input required"                                    |
| 4   | Choose the tab "What it thinks"                      | A list "Hypotheses" lists at least one; the leading one reads "supported" |
| 5   | Choose the tab "What it did"                         | Tool lines include `find_runbook`, `get_document`, `report_hypothesis`    |
| 6   | Read the section "It proposes this plan"             | A plan block waits for the owner                                          |
| 7   | Open `/agents` (Automation) and read the "Runs" list | The first run shows the kind "Investigation"                              |

**Reset:** On the run page choose "Reject" in the plan block, or "Approve and run" to complete the run
**Notes:** Only down or silent checks and backup items offer "Investigate".

### B05-S2 No runtime configured (failure)

| Use case  | Actor | Help note                 | e2e today | Automate |
| --------- | ----- | ------------------------- | --------- | -------- |
| UC-B05 S2 | Owner | investigate-an-inbox-item | (none)    | no       |

**Start:** demo started without an agent runtime · signed in as Owner · at `/inbox/check.down%3Ademo-checks%3Ademo_cache`
**Setup:** Remove `IP_AGENT_RUNTIME: fake` from `deploy/compose.demo.yaml` in a throwaway copy and restart; the stock demo always has one

| #   | Do                            | Expect                                                                                                                                       |
| --- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Read the "Investigate" button | It is disabled (GAP-L1-12: the use case says the button leads to "Add one in Settings"; here the button is dead and a separate link follows) |
| 2   | Read the text under it        | "No investigator runtime is configured. Add one in Settings with the Investigator role."                                                     |
| 3   | Choose "Add one in Settings"  | `/settings` opens                                                                                                                            |

**Reset:** Restore the compose file and restart the demo

### B05-S3 Agent cannot approve

| Use case  | Actor        | Help note                 | e2e today            | Automate |
| --------- | ------------ | ------------------------- | -------------------- | -------- |
| UC-B05 S3 | Owner; Agent | investigate-an-inbox-item | investigator.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · on the run page from B05-S1 (state "input required")
**Setup:** none

| #   | Do                                                        | Expect                                                       |
| --- | --------------------------------------------------------- | ------------------------------------------------------------ |
| 1   | Read the sentence under the run's title                   | It says the run "waits for your approval"                    |
| 2   | Open `/plans` and find the plan the run proposed          | Its status is "pending"; nobody approved it                  |
| 3   | Open `/audit` and filter by the run's plan                | No approve row by an agent; the proposal row names the agent |
| 4   | Choose "Approve and run" in the run's plan block as Owner | The run's state becomes "completed" within 60 seconds        |

**Reset:** none (the plan is applied); a repeat run proposes a new plan

### B06-S1 Declare

| Use case  | Actor | Help note           | e2e today         | Automate |
| --------- | ----- | ------------------- | ----------------- | -------- |
| UC-B06 S1 | Owner | declare-an-incident | incidents.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox/check.down%3Ademo-checks%3Ademo_cache`
**Setup:** none

| #   | Do                                                                     | Expect                                                                                         |
| --- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 1   | Choose "Declare incident"                                              | A dialog "Declare incident" opens                                                              |
| 2   | Read the text in the dialog                                            | "This groups <item title> and <entity> under a new incident. Nothing changes on any host. ..." |
| 3   | Fill "Title" with `Cache down on the demo VM`                          | The field holds it                                                                             |
| 4   | Read "Severity"                                                        | A list with a default value (the severity of the item)                                         |
| 5   | Choose "Declare"                                                       | The address becomes `/incidents/<id>`; the heading is the title                                |
| 6   | Choose the tab "Evidence", then "Change what belongs to this incident" | A dialog "What belongs to this incident" lists the item as a member                            |

**Reset:** On the incident page choose "Resolve", fill "Resolution" with `test`, choose "Resolve incident". The resolved incident stays on `/timeline?kind=incident`.

### B06-S2 Suggested

| Use case  | Actor | Help note           | e2e today         | Automate |
| --------- | ----- | ------------------- | ----------------- | -------- |
| UC-B06 S2 | Owner | declare-an-incident | incidents.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** `curl -X POST localhost:8080/api/alerts/intake/demo -H "$DEMO_AUTH" -H 'content-type: application/json' -d '{"alerts":[{"id":"b06-test","name":"Proxy down","status":"firing","severity":"critical","entity":"vm:9002","summary":"The proxy does not answer on the demo VM"}]}'` and wait one minute

| #   | Do                                               | Expect                                                                                                         |
| --- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| 1   | Reload `/inbox` and choose the item "Proxy down" | The item opens under "Cannot wait"                                                                             |
| 2   | Read the buttons above the evidence              | A second button "Declare incident" shows, after the primary action (GAP-L1-13: the use case says first action) |
| 3   | Check `/incidents` and the Timeline              | No incident was declared by itself                                                                             |
| 4   | Choose "Declare incident"                        | The dialog opens (see B06-S1)                                                                                  |

**Reset:** Choose "Cancel", then post the alert with `"status":"resolved"`
**Notes:** Before one minute has passed the button may be missing. That is the suggest-after setting (1 minute in the demo).

### B07-S1 Backup missing, overdue or failed

| Use case  | Actor             | Help note      | e2e today                      | Automate |
| --------- | ----------------- | -------------- | ------------------------------ | -------- |
| UC-B07 S1 | Owner; Collectors | backups-report | inbox.spec.ts, backups.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** none

| #   | Do                                                                                  | Expect                                                           |
| --- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 1   | Find "demo-db: newest backup failed verification" under "Cannot wait" and choose it | The article shows; its action button reads "Back up now"         |
| 2   | Read the evidence table                                                             | A fact "Backup <id> failed verification" with its source and age |
| 3   | Choose "Back up now"                                                                | The address becomes `/estate/vms/9002/backups`                   |
| 4   | Go back and choose "demo-off: no backup" under "This week"                          | The action reads "Open the Backups tab"                          |
| 5   | Choose "Backups report" in the article                                              | The address becomes `/estate/reports/backups`                    |

**Reset:** none

### B07-S2 Check down or flapping

| Use case  | Actor             | Help note | e2e today      | Automate |
| --------- | ----------------- | --------- | -------------- | -------- |
| UC-B07 S2 | Owner; Collectors | (none)    | health.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** none

| #   | Do                                                                                                                                                     | Expect                                             |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- |
| 1   | Find the row whose title starts "Check " and ends "is down" under "Cannot wait" (address `/inbox/check.down%3Ademo-checks%3Ademo_cache`) and choose it | The article shows with a down pill                 |
| 2   | Choose the link "Open the Health tab"                                                                                                                  | The address becomes `/estate/vms/9001/health`      |
| 3   | Go back and choose the row "Check ... has gone silent" under "This week"                                                                               | The article shows with the action "Open the check" |
| 4   | Choose the report link "Health report"                                                                                                                 | `/estate/reports/health` opens                     |

**Reset:** none
**Notes:** A "flapping" check has no demo control. Record that only down and silent were run.

### B07-S3 Heartbeat lapsed or workload idle

| Use case  | Actor            | Help note | e2e today      | Automate |
| --------- | ---------------- | --------- | -------------- | -------- |
| UC-B07 S3 | Owner; Detectors | (none)    | alerts.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** `curl -X POST localhost:9503/heartbeats/demo-heartbeat/lapse`

| #   | Do              | Expect                                                                               |
| --- | --------------- | ------------------------------------------------------------------------------------ |
| 1   | Reload `/inbox` | A row titled "demo-heartbeat" shows (address starts `/inbox/alert.group%3A`)         |
| 2   | Choose it       | The article lists the alerts in the group and a list "Pushes" with "demo-push: sent" |
| 3   | Read the action | "Open the alerts" or "Open the Health tab"                                           |

**Reset:** `curl -X POST localhost:9503/heartbeats/demo-heartbeat/ping`, reload `/inbox`, confirm the row is gone
**Notes:** "Workload idle" has no demo control; only the heartbeat half was run.

### B07-S4 Learned baseline dropped

| Use case  | Actor            | Help note | e2e today                 | Automate |
| --------- | ---------------- | --------- | ------------------------- | -------- |
| UC-B07 S4 | Owner; Detectors | (none)    | learned-baselines.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** `curl -X POST localhost:9512/history/vm:9002/drop`

| #   | Do                               | Expect                                         |
| --- | -------------------------------- | ---------------------------------------------- |
| 1   | Reload `/inbox`                  | A row naming "demo-learned-quiet" shows        |
| 2   | Choose it                        | The evidence includes text like "of usual for" |
| 3   | Choose the entity link "demo-db" | `/estate/vms/9002` opens                       |

**Reset:** `curl -X POST localhost:9512/history/vm:9002/restore`, reload `/inbox`, confirm the row is gone

### B07-S5 Drift detected on a stack

| Use case  | Actor            | Help note  | e2e today                           | Automate |
| --------- | ---------------- | ---------- | ----------------------------------- | -------- |
| UC-B07 S5 | Owner; Scheduler | stack-page | drift.spec.ts, drift-checks.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** none

| #   | Do                                                                              | Expect                                                                     |
| --- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| 1   | Find "Stack shop differs from what is declared" under "This week" and choose it | The article shows a "Config check" group naming the image `shop/web:4.2.0` |
| 2   | Choose "Open the Changes tab"                                                   | The address becomes `/estate/stacks/docker-example-01%2Fshop/changes`      |
| 3   | Go back and choose "Drift report" in the article                                | `/estate/reports/drift` opens                                              |

**Reset:** none

### B07-S6 IaC workspace drifted

| Use case  | Actor            | Help note | e2e today            | Automate |
| --------- | ---------------- | --------- | -------------------- | -------- |
| UC-B07 S6 | Owner; Scheduler | (none)    | drift-checks.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** none

| #   | Do                                                                                | Expect                                                                                       |
| --- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 1   | Choose the row "Infrastructure workspace compute differs from its recorded state" | The article shows a list "Resources of compute" with `example_vm.web: update (memory, tags)` |
| 2   | Choose "Open the Infrastructure section"                                          | The address becomes `/estate/reports/drift#infrastructure`                                   |

**Reset:** none

### B07-S7 Image update available

| Use case  | Actor             | Help note | e2e today             | Automate |
| --------- | ----------------- | --------- | --------------------- | -------- |
| UC-B07 S7 | Owner; Collectors | (none)    | image-updates.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** If no image row shows, run the `image-updates.read` job once: Automation > Schedules, "New schedule", "Job" `image-updates.read`, "Every" `1` "Unit" `days`, "Create schedule", then "Run now"

| #   | Do                                   | Expect                                                                                                                                                                    |
| --- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Reload `/inbox` under "When you can" | Three rows: `registry.example.internal/shop/web 4.2.0 → 5.0.0`, `registry.example.internal/mirror/caddy 2.7 → 2.8`, `registry.example.internal/shop/worker 4.2.0 → 4.2.1` |
| 2   | Choose the "shop/web" row            | The article says "major", names the stack "docker-example-01/shop", shows "Summary by the model (fake)" and a link "Release notes"                                        |
| 3   | Choose "Open bump PR"                | The address becomes `/updates?update=<id>`                                                                                                                                |

**Reset:** Delete the schedule made in setup (the row's "More actions" menu, "Delete")

### B07-S8 Secret rotation overdue

| Use case  | Actor             | Help note | e2e today       | Automate |
| --------- | ----------------- | --------- | --------------- | -------- |
| UC-B07 S8 | Owner; Collectors | secrets   | secrets.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** none

| #   | Do                                                                       | Expect                                                                   |
| --- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| 1   | Choose "Secret db-password is overdue for rotation" under "When you can" | The article shows a table "The secret" with "200 days"                   |
| 2   | Read the action                                                          | "Open the runbook" linking to `https://example.internal/runbooks/rotate` |
| 3   | Read the second button                                                   | "Open the Secrets page"; choose it, `/secrets` opens                     |

**Reset:** none

### B07-S9 Certificate, domain or VPN key expiring

| Use case  | Actor             | Help note | e2e today                            | Automate |
| --------- | ----------------- | --------- | ------------------------------------ | -------- |
| UC-B07 S9 | Owner; Collectors | (none)    | expiry.spec.ts, cert-renewal.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** none

| #   | Do                                                                         | Expect                                                                                      |
| --- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| 1   | Choose the row "Certificate wiki.example.internal:443 expires in <n> days" | The article shows "Not valid after" in the evidence                                         |
| 2   | Read the action                                                            | "Renew" (a link to the plan, since the wiki certificate has a renewal entry)                |
| 3   | Read the report link                                                       | "Expiry report"; choose it, `/estate/reports/expiry` opens                                  |
| 4   | Go back, choose "Renew"                                                    | A plan page opens titled "Renew the certificate wiki.example.internal:443"; nothing has run |

**Reset:** On the plan page choose "Reject"
**Notes:** Rows for the domain, the VPN key and the down tunnel "Tunnel laptop-example is down" may show too.

### B07-S10 Store filling

| Use case   | Actor             | Help note | e2e today       | Automate |
| ---------- | ----------------- | --------- | --------------- | -------- |
| UC-B07 S10 | Owner; Collectors | (none)    | storage.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** none

| #   | Do                                                   | Expect                                 |
| --- | ---------------------------------------------------- | -------------------------------------- |
| 1   | Choose the row "nas-a/media will fill around <date>" | The article shows a capacity chart     |
| 2   | Choose "Open the share"                              | The share page for "nas-a/media" opens |
| 3   | Go back, read the report link "Storage report"       | It opens `/estate/reports/storage`     |

**Reset:** none

### B07-S11 Network routes or DNS out of sync

| Use case   | Actor             | Help note | e2e today       | Automate |
| ---------- | ----------------- | --------- | --------------- | -------- |
| UC-B07 S11 | Owner; Collectors | (none)    | network.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** none

| #   | Do                                                                                                 | Expect                                                            |
| --- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| 1   | Find the row "The routes of <instance> differ from the repository" under "This week" and choose it | The article shows counts of changed, missing and extra routes     |
| 2   | Choose its action link                                                                             | The service's routes page opens (`/estate/services/proxy/routes`) |
| 3   | Go back and find "The DNS records of <instance> differ from the repository"                        | Its action opens `/estate/services/dns/dns-records`               |

**Reset:** none
**Notes:** The instance names come from the demo's fake proxy and DNS server; record them.

### B07-S12 Unknown device found

| Use case   | Actor            | Help note | e2e today                 | Automate |
| ---------- | ---------------- | --------- | ------------------------- | -------- |
| UC-B07 S12 | Owner; Discovery | (none)    | network-discovery.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** none (if the rows are missing, wait for the next discovery read)

| #   | Do                                     | Expect                                                                                                     |
| --- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 1   | Read the "When you can" group          | Rows "Unknown device found: label-printer-example", "... door-camera-example", "... garage-sensor-example" |
| 2   | Choose the "label-printer-example" row | Buttons "Adopt" and "Ignore" show                                                                          |
| 3   | Choose "Adopt"                         | A form "Adopt device" opens with "Catalog name" holding `label-printer-example`; do not submit             |
| 4   | Choose the entity link                 | `/estate/devices/<key>` opens                                                                              |

**Reset:** Close the form without planning

### B07-S13 Drill left something behind

| Use case   | Actor        | Help note           | e2e today      | Automate |
| ---------- | ------------ | ------------------- | -------------- | -------- |
| UC-B07 S13 | Owner; Drill | run-a-restore-drill | drills.spec.ts | no       |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** None found. The drill fakes have no control that leaves a target behind (GAP-L1-14).

| #   | Do                                                                                                              | Expect                                                                     |
| --- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| 1   | Look under "Cannot wait" for "A drill VM was left behind: <label>" or "A drill folder was left behind: <label>" | A row shows (GAP-L1-14: cannot be produced on the demo)                    |
| 2   | Choose it                                                                                                       | The action reads "Plan a drill clean-up"; its link goes to the Backups tab |

**Reset:** none
**Notes:** Record "not run" unless a drill was made to fail its clean-up some other way.

### B07-S14 Sandbox could not be closed

| Use case   | Actor         | Help note      | e2e today | Automate |
| ---------- | ------------- | -------------- | --------- | -------- |
| UC-B07 S14 | Owner; Reaper | sandbox-checks | (none)    | no       |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** None. The demo has no sandbox (no `IP_SANDBOX` in the compose file) (GAP-L1-15).

| #   | Do                                                                    | Expect                                                  |
| --- | --------------------------------------------------------------------- | ------------------------------------------------------- |
| 1   | Look under "This week" for "A sandbox could not be closed: <purpose>" | A row shows (GAP-L1-15: cannot be produced on the demo) |
| 2   | Choose it, read the action                                            | "Open the sandboxes", linking to Settings               |

**Reset:** none
**Notes:** Production check, read only: run it on a host with a sandbox set up.

### B07-S15 Operator must sign in again (delegation)

| Use case   | Actor          | Help note  | e2e today | Automate |
| ---------- | -------------- | ---------- | --------- | -------- |
| UC-B07 S15 | Owner; Gateway | delegation | (none)    | no       |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** None. The demo has no delegation adapter, so no call is refused with `delegation.unavailable` (GAP-L1-16).

| #   | Do                                                                                                   | Expect                                                  |
| --- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| 1   | Look under "When you can" for "An operator needs to sign in again for their agents' delegated calls" | A row shows (GAP-L1-16: cannot be produced on the demo) |
| 2   | Choose it                                                                                            | The action "Sign in again" links to `/auth/sign-in`     |

**Reset:** none
**Notes:** Production check, read only.

### B07-S16 Memory note pending or expiring

| Use case   | Actor            | Help note | e2e today      | Automate |
| ---------- | ---------------- | --------- | -------------- | -------- |
| UC-B07 S16 | Owner; Assistant | memory    | memory.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/memory`
**Setup:** In "Add a note" fill "Title" with `Restart order` and "Note" with `The cache first, then the gateway.`, choose "File note"

| #   | Do            | Expect                                                          |
| --- | ------------- | --------------------------------------------------------------- |
| 1   | Open `/inbox` | A row "Memory note: Restart order" shows under "When you can"   |
| 2   | Choose it     | The article shows the note; its action "Open" goes to `/memory` |

**Reset:** On `/memory` open the note and drop it ("Drop"), or accept and leave it
**Notes:** The "expiring" half has no demo control.

### B07-S17 Weekly retrospective

| Use case   | Actor                | Help note            | e2e today | Automate |
| ---------- | -------------------- | -------------------- | --------- | -------- |
| UC-B07 S17 | Owner; Retrospective | weekly-retrospective | (none)    | partly   |

**Start:** demo started with a miner · signed in as Owner · at `/settings?open=retrospective`
**Setup:** The stock demo has the retrospective off (no `IP_RETRO_MINERS` in the compose file) (GAP-L1-17). Add `IP_RETRO_MINERS: memory` to a compose override and restart.

| #   | Do                                                                                                                                          | Expect                                                                                                                       |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "Run now"                                                                                                                            | "Done: N proposals. Open the review" (or "The retrospective is off; enable a miner with IP_RETRO_MINERS." on the stock demo) |
| 2   | Open `/inbox`                                                                                                                               | A row "Weekly retrospective: N proposals" under "When you can"                                                               |
| 3   | Choose it, then "Review proposals"                                                                                                          | `/retrospective/<id>` opens                                                                                                  |
| 4   | The "stopped" row ("Weekly retrospective stopped: the audit chain did not verify", under "Cannot wait") shows only after `pnpm demo:tamper` | Run only after H04-S3 and then restart the demo                                                                              |

**Reset:** Remove the override and restart the demo

### B07-S18 Schedule's last run failed

| Use case   | Actor            | Help note         | e2e today         | Automate |
| ---------- | ---------------- | ----------------- | ----------------- | -------- |
| UC-B07 S18 | Owner; Scheduler | create-a-schedule | schedules.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/agents#schedules`
**Setup:** `pnpm demo:qa down docs`

| #   | Do                                                                                                                                          | Expect                                                          |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| 1   | Choose "New schedule", fill "Title" with `E2E check sources`, "Job" `sources.check`, "Every" `5` "Unit" `minutes`, choose "Create schedule" | The row shows                                                   |
| 2   | Choose "Run now" on the row                                                                                                                 | A "Step" pill settles to "failed" (the document source is down) |
| 3   | Open `/inbox`                                                                                                                               | A row "E2E check sources: last run failed" under "This week"    |
| 4   | Choose it, read the action                                                                                                                  | "Open the schedule", linking to `/agents#schedule-<id>`         |

**Reset:** `pnpm demo:qa up docs`; delete the schedule from its "More actions" menu
**Notes:** The e2e spec only asserts "succeeded or failed"; record which one you got.

### B07-S19 Host security updates or reboot needed

| Use case   | Actor             | Help note | e2e today                         | Automate |
| ---------- | ----------------- | --------- | --------------------------------- | -------- |
| UC-B07 S19 | Owner; Collectors | (none)    | hygiene.spec.ts, patching.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** none (do not run patching.spec first: it installs the updates)

| #   | Do                                                                       | Expect                                                                                   |
| --- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| 1   | Choose the row "demo-web: security updates pending" under "When you can" | The article shows; action "Open the Health tab"; a second button "Plan security updates" |
| 2   | Go back and choose "demo-db: reboot required"                            | The article shows; action "Open the Health tab"                                          |
| 3   | Choose the report link "Hygiene report"                                  | `/estate/reports/hygiene` opens                                                          |

**Reset:** none

### B07-S20 Plan waiting or approved, not run

| Use case   | Actor               | Help note          | e2e today     | Automate |
| ---------- | ------------------- | ------------------ | ------------- | -------- |
| UC-B07 S20 | Owner; any proposer | plans-and-approval | inbox.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9003/snapshots`
**Setup:** Fill "Name" with `b07-s20`, choose "Take snapshot", then open `/inbox`

| #   | Do                                                                  | Expect                                                            |
| --- | ------------------------------------------------------------------- | ----------------------------------------------------------------- |
| 1   | Find the row ending "plan waiting for approval" under "Cannot wait" | Its pane shows the plan block                                     |
| 2   | Choose "Approve only"                                               | A row "Approved, not run: <plan title>" shows under "Cannot wait" |
| 3   | Read the "since" word on that row                                   | "approved, not run yet"                                           |
| 4   | Choose "Run now" in its pane                                        | The row leaves after the plan applies                             |

**Reset:** none (the snapshot `b07-s20` stays on "demo-ci")
