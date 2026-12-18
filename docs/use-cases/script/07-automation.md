# Script: G. Automation

Use cases: [07-automation.md](../07-automation.md). One test per scene, in the order of the use case file.

**State this file expects at its start:** the demo seed, freshly started (`docker compose -f deploy/compose.demo.yaml down -v`, then `up -d --build --wait`), signed in as the demo Owner (`operator@example.internal`). No schedules, no agent runs, no reports, no earlier runbook runs. The scripted agent runtime `demo-agent` is configured (`IP_AGENT_RUNTIME=fake`); it proposes a plan for every task and then waits. The fake host runs commands for the runbook account of VM 9004 (`demo-off`). The retrospective is off (no `IP_RETRO_MINERS`). Tests run top to bottom; some leave runs or schedules that the Reset of a later test removes. Where a test needs another stack, its Setup says so.

**Demo runbooks** (from `packages/source-fake/src/demo.ts`): "Runbook: snapshot a VM" (5 steps: two reads, a snapshot plan, a host command `uptime`, one step that cannot run) and "Runbook: check a VM's disk and uptime" (2 host commands, `df -h` and `uptime`). Both take the parameter `entity`; use `vm:9004`.

**Override files used by Setup** (in `/tmp`, not in the repository). Apply with `docker compose -f deploy/compose.demo.yaml -f /tmp/<file> up -d --wait app`; go back with `docker compose -f deploy/compose.demo.yaml up -d --wait app`.

```sh
# no agent runtime (needs Docker Compose 2.24 or newer for the reset tag)
cat > /tmp/ip-no-runtime.yaml <<'EOF'
services:
  app:
    environment:
      IP_AGENT_RUNTIME: !reset null
EOF
# retrospective on, with low thresholds so a short demo session reaches them
cat > /tmp/ip-retro.yaml <<'EOF'
services:
  app:
    environment:
      IP_RETRO_MINERS: knowledge-gaps,eval-cases,policy-hints
      IP_RETRO_GAP_MIN_QUESTIONS: "3"
      IP_RETRO_HINT_APPROVE_MIN: "2"
EOF
```

The Paperclip stack is `docker compose -f deploy/compose.demo.yaml -f deploy/compose.paperclip.yaml up -d --build --wait` (a fixture Paperclip on a loopback port).

---

## UC-G01 See what automation needs from me

### G01-S1 Needs you

| Use case  | Actor | Help note | e2e today      | Automate |
| --------- | ----- | --------- | -------------- | -------- |
| UC-G01 S1 | Owner | agents    | agents.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9001`
**Setup:** `pnpm demo:qa down docs` (so the "Check sources" job fails; see G02-S5 for the schedule it needs). Make one run wait: see rows 1 to 3.

| #   | Do                                                                                       | Expect                                                                                              |
| --- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 1   | Choose "Actions for demo-web", then "Check this VM"                                      | The run page opens at `/agents/runs/<id>`.                                                          |
| 2   | Wait until the state pill reads "input required"                                         | The sentence says the run waits for your approval.                                                  |
| 3   | Create the schedule of G02-S1 with the job "Check sources", then choose "Run now" for it | Its last run shows a failed Step pill.                                                              |
| 4   | Go to `/agents`                                                                          | A box "Needs you" sits above the tabs.                                                              |
| 5   | Read its lines                                                                           | One link "Check VM demo-web waits for you" and one link "<schedule title>: last run failed <time>". |
| 6   | Read the tabs                                                                            | "Runs" and "Schedules" each carry a small count (1). "Runbooks" and "Reports" carry none.           |
| 7   | Choose the run link                                                                      | The run page opens.                                                                                 |
| 8   | Go back and choose the schedule link                                                     | The Schedules tab opens at that schedule.                                                           |

**Reset:** `pnpm demo:qa up docs`. Cancel the run ("Cancel run") and reject its plan on the plan page. Delete the schedule ("More actions", "Delete", "Delete schedule").
**Notes:** The same two things also show in the Inbox (G02-S5, `run.waiting` item). The box and counts are `NeedsYou` in `apps/web/app/routes/agents.tsx:172`.

### G01-S2 Nothing needs you

| Use case  | Actor | Help note | e2e today      | Automate |
| --------- | ----- | --------- | -------------- | -------- |
| UC-G01 S2 | Owner | agents    | agents.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/agents`
**Setup:** none (no run waits, no schedule has failed)

| #   | Do                                         | Expect                                                          |
| --- | ------------------------------------------ | --------------------------------------------------------------- |
| 1   | Read the page under the title "Automation" | "Runs, schedules, runbooks and reports". No box "Needs you".    |
| 2   | Read the four tabs                         | "Runs", "Schedules", "Runbooks", "Reports", none with a number. |
| 3   | Read the Runs tab                          | "No agent runs yet." and a hint to choose "Check this VM".      |

**Reset:** none
**Notes:**

### G01-S3 Tab address

| Use case  | Actor | Help note | e2e today      | Automate |
| --------- | ----- | --------- | -------------- | -------- |
| UC-G01 S3 | Owner | agents    | agents.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/agents`
**Setup:** none

| #   | Do                                            | Expect                                                           |
| --- | --------------------------------------------- | ---------------------------------------------------------------- |
| 1   | Read the selected tab                         | "Runs" is selected, with no `#` in the address.                  |
| 2   | Choose the tab "Reports"                      | The address ends `/agents#reports`. The heading "Reports" shows. |
| 3   | Choose "Schedules", then "Runbooks"           | The address ends `#schedules`, then `#runbooks`.                 |
| 4   | Open `/agents#schedules` in a new browser tab | The Schedules tab is selected and its heading has focus.         |
| 5   | Open `/agents?new=schedule`                   | The Schedules tab opens with the form "New schedule" shown.      |

**Reset:** none
**Notes:**

---

## UC-G02 Make a job repeat

### G02-S1 Create

| Use case  | Actor | Help note         | e2e today         | Automate |
| --------- | ----- | ----------------- | ----------------- | -------- |
| UC-G02 S1 | Owner | create-a-schedule | schedules.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/agents#schedules`
**Setup:** none

| #   | Do                                                                                                                   | Expect                                                                                                |
| --- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 1   | Choose "New schedule"                                                                                                | A form "New schedule" opens.                                                                          |
| 2   | Type `Manual check sources` in "Title"                                                                               | The field holds it.                                                                                   |
| 3   | In "Job" choose "Check sources"                                                                                      | The job is chosen.                                                                                    |
| 4   | In "Repeats" keep "Every N minutes, hours or days"; type `5` in "Every"; in "Unit" choose minutes                    | The fields hold 5 and minutes.                                                                        |
| 5   | Choose "Create schedule"                                                                                             | A note "Schedule created." shows. The form closes.                                                    |
| 6   | Read the new row                                                                                                     | The title, the job "Check sources", the cadence "Every 5 minutes", "Next run <time>" and "Never run". |
| 7   | Repeat with "Repeats" set to "Daily at a time" (field "At" 06:30), then to "Weekly on a day" (fields "Day" and "At") | Each is listed with its own cadence text.                                                             |

**Reset:** For each schedule: "More actions", "Delete", then "Delete schedule" in the dialog.
**Notes:** Times are in the deployment's time zone.

### G02-S2 Weekly digest suggestion

| Use case  | Actor | Help note         | e2e today | Automate |
| --------- | ----- | ----------------- | --------- | -------- |
| UC-G02 S2 | Owner | create-a-schedule | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/agents#schedules`, no digest schedule
**Setup:** none

| #   | Do                     | Expect                                                                                                                     |
| --- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 1   | Read the Schedules tab | A box "Weekly digest — Mondays 07:00" with "Suggested: writes a report of what changed, failed, drifted or is unverified." |
| 2   | Choose "Add"           | A schedule row "Weekly digest" appears with its next Monday run.                                                           |
| 3   | Read the tab           | The suggestion box is gone.                                                                                                |

**Reset:** Delete the schedule ("More actions", "Delete", "Delete schedule").
**Notes:** The job is "Write weekly digest" (`digest.weekly`).

### G02-S3 Run now

| Use case  | Actor | Help note         | e2e today         | Automate |
| --------- | ----- | ----------------- | ----------------- | -------- |
| UC-G02 S3 | Owner | create-a-schedule | schedules.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/agents#schedules`, one schedule "Manual check sources" (G02-S1)
**Setup:** none

| #   | Do                                       | Expect                                                                                               |
| --- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 1   | On the row choose "Run now"              | "Run started." shows.                                                                                |
| 2   | Wait on the row                          | A Step pill shows "succeeded" or "failed" with a time.                                               |
| 3   | Choose "Show runs, Manual check sources" | A table "Recent runs" with the columns Result, Started, Duration, Summary, Lateness. One row.        |
| 4   | Read the Summary                         | For example "2 of 2 sources answered".                                                               |
| 5   | Choose "Run now" twice in a row          | The second press shows "Not started: the previous run is still running." if the first has not ended. |

**Reset:** none (delete the schedule at the end of the area)
**Notes:** The job is quick, so row 5 shows the refusal only if you are fast; Playwright can call the run twice at once. The refusal text is `apps/web/app/components/schedules/schedules-section.tsx:145`.

### G02-S4 Edit, pause, resume, delete

| Use case  | Actor | Help note         | e2e today         | Automate |
| --------- | ----- | ----------------- | ----------------- | -------- |
| UC-G02 S4 | Owner | create-a-schedule | schedules.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/agents#schedules`, one schedule "Manual check sources"
**Setup:** none

| #   | Do                                                       | Expect                                                     |
| --- | -------------------------------------------------------- | ---------------------------------------------------------- |
| 1   | Choose "More actions, Manual check sources", then "Edit" | A form "Edit schedule" opens with the current values.      |
| 2   | Change "Every" to `10` and choose "Save changes"         | "Schedule saved." The row says "Every 10 minutes".         |
| 3   | Choose "More actions", then "Pause"                      | "Paused." The row shows "Paused" in place of the next run. |
| 4   | Read the row's button                                    | "Resume" replaces "Run now".                               |
| 5   | Choose "Resume"                                          | "Resumed." "Next run <time>" is back.                      |
| 6   | Choose "More actions", then "Delete"                     | A dialog "Delete schedule" asks first.                     |
| 7   | Choose "Cancel"                                          | The row stays.                                             |
| 8   | Choose "More actions", "Delete", then "Delete schedule"  | "Schedule deleted." The row is gone.                       |

**Reset:** none (deleted in row 8)
**Notes:**

### G02-S5 Last run failed

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-G02 S5 | Owner | agents    | none      | partly   |

**Start:** demo seed · signed in as Owner · at `/agents#schedules`, one schedule "Manual check sources"
**Setup:** `pnpm demo:qa down docs`

| #   | Do                                               | Expect                                                                                             |
| --- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| 1   | On the row choose "Run now"                      | After a few seconds the Step pill reads "failed".                                                  |
| 2   | Show the runs                                    | The summary says fewer sources answered, for example "1 of 2 sources answered".                    |
| 3   | Read the top of `/agents`                        | "Needs you" lists "Manual check sources: last run failed <time>". The tab "Schedules" has a count. |
| 4   | Go to `/inbox`                                   | An item "Manual check sources: last run failed" is listed under "This week".                       |
| 5   | Run `pnpm demo:qa up docs`, then "Run now" again | The run succeeds. "Needs you" no longer lists the schedule.                                        |

**Reset:** `pnpm demo:qa up docs`. Delete the schedule.
**Notes:** The failure comes from the document source being down (`packages/core/src/app/scheduler/jobs/sources-check.ts`). If other sources also answer and the job still succeeds, record the summary text.

### G02-S6 Invalid repeat

| Use case  | Actor | Help note         | e2e today | Automate |
| --------- | ----- | ----------------- | --------- | -------- |
| UC-G02 S6 | Owner | create-a-schedule | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/agents?new=schedule`
**Setup:** none

| #   | Do                                                              | Expect                                                                                   |
| --- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 1   | Type `Zero minutes` in "Title"; "Job" is "Check sources"        | Fields filled.                                                                           |
| 2   | Type `0` in "Every" and choose "Create schedule"                | The field "Every" is marked invalid: "Enter a whole number, 1 or more." No row is added. |
| 3   | Type `3` in "Every" (unit minutes) and choose "Create schedule" | "An interval must be at least 5 minutes."                                                |
| 4   | Clear "Title" and choose "Create schedule"                      | "Give the schedule a title."                                                             |
| 5   | Choose "Cancel"                                                 | The form closes. No schedule was made.                                                   |

**Reset:** none
**Notes:** The rules are `validateForm` in `apps/web/app/lib/schedules.ts:71`. The server repeats them.

---

## UC-G03 Have an agent check a VM

### G03-S1 Check this VM

| Use case  | Actor | Help note | e2e today      | Automate |
| --------- | ----- | --------- | -------------- | -------- |
| UC-G03 S1 | Owner | agents    | agents.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9001`
**Setup:** none

| #   | Do                                 | Expect                                                                              |
| --- | ---------------------------------- | ----------------------------------------------------------------------------------- |
| 1   | Choose "Actions for demo-web"      | A menu opens. "Check this VM" is enabled and has the mark "starts a run".           |
| 2   | Choose "Check this VM"             | The run page opens at `/agents/runs/<id>`. The title reads "Check VM demo-web".     |
| 3   | Wait for the pill beside the title | It reads "input required" (up to 60 seconds).                                       |
| 4   | Read the sentence under the title  | It says the run waits for your approval.                                            |
| 5   | Read the three facts               | "Agent", "Started" and "Found".                                                     |
| 6   | Choose the tab "What it did"       | One line per tool call, with its number and time.                                   |
| 7   | Open a line                        | It shows the tool name (`get_vm`), what was asked and the answer as formatted JSON. |
| 8   | Choose the tab "About this run"    | Agent, Kind, Asked by, Subject, "What its key allows", Plans and "Run id".          |

**Reset:** Choose "Cancel run" and reject the plan (G03-S4 does both).
**Notes:** Row 8's "What its key allows" says it can read and propose but not approve or run.

### G03-S2 Run proposes a plan

| Use case  | Actor | Help note              | e2e today      | Automate |
| --------- | ----- | ---------------------- | -------------- | -------- |
| UC-G03 S2 | Owner | agents, approve-a-plan | agents.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at the run page of a run waiting on a plan (G03-S1 rows 1 to 3)
**Setup:** none

| #   | Do                                      | Expect                                                                                                                      |
| --- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 1   | Read under the brief                    | A section headed "It proposes this plan" holds the plan block.                                                              |
| 2   | Read the buttons                        | "Approve and run", "Approve only", "Reject". Under the plan, "Cancel run".                                                  |
| 3   | Choose "Approve and run"                | The plan block moves through approved to applied.                                                                           |
| 4   | Wait on the run page (up to 60 seconds) | The pill changes to "completed". "It proposes this plan" is gone.                                                           |
| 5   | Look for a destructive plan             | GAP-L4-14: the scripted agent proposes one non-destructive plan only, so the link-only variant cannot be shown on the demo. |

**Reset:** none
**Notes:** On a real runtime, a destructive plan shows no approve button; the run page links its plan page (docs/help/agents.md, "The run page"). An agent can propose and cannot approve.

### G03-S3 Finished

| Use case  | Actor | Help note | e2e today      | Automate |
| --------- | ----- | --------- | -------------- | -------- |
| UC-G03 S3 | Owner | agents    | agents.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at the run page of the run completed in G03-S2
**Setup:** none

| #   | Do                    | Expect                                                                                 |
| --- | --------------------- | -------------------------------------------------------------------------------------- |
| 1   | Read the pill         | "completed".                                                                           |
| 2   | Read the sentence     | It is the agent's result, followed by a note that the sentence above is its own words. |
| 3   | Read the facts        | "Agent", "Took" and "Changed" (what the applied plan changed, or "Nothing changed").   |
| 4   | Look for "Cancel run" | There is none.                                                                         |
| 5   | Go to `/agents`       | The run is listed with the pill "completed".                                           |

**Reset:** none
**Notes:**

### G03-S4 Cancel

| Use case  | Actor | Help note | e2e today                            | Automate |
| --------- | ----- | --------- | ------------------------------------ | -------- |
| UC-G03 S4 | Owner | agents    | fix-pull-requests.spec.ts (clean-up) | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9003`
**Setup:** none

| #   | Do                                                 | Expect                                                            |
| --- | -------------------------------------------------- | ----------------------------------------------------------------- |
| 1   | Choose "Actions for demo-ci", then "Check this VM" | The run page opens.                                               |
| 2   | Choose "Cancel run"                                | The pill reads "canceled". "Cancel run" disappears.               |
| 3   | Go to `/inbox`                                     | No "Run waits on plan approval" item for it, or the item is gone. |
| 4   | Go to `/plans`                                     | If the run's plan is still pending, open it and choose "Reject".  |

**Reset:** Reject any pending plan of the run (row 4).
**Notes:** The run page shows "Cancel run" under the plan section while a plan waits, and in the brief otherwise.

### G03-S5 Runtime unavailable

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-G03 S5 | Owner | agents    | none      | no       |

**Start:** the demo with no agent runtime · signed in as Owner · at `/estate/vms/9001`
**Setup:** `docker compose -f deploy/compose.demo.yaml -f /tmp/ip-no-runtime.yaml up -d --wait app`

| #   | Do                            | Expect                                                                                                                            |
| --- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "Actions for demo-web" | "Check this VM" is disabled. GAP-L4-11: the use case says the run fails to start and says why; the menu blocks it before any run. |
| 2   | Read under it                 | A link "No agent runtime is configured. Add one in Settings".                                                                     |
| 3   | Choose the link               | Settings opens.                                                                                                                   |
| 4   | Go to `/agents`               | The Runs tab says "No agent runtime is configured." with a link "Add one in Settings".                                            |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d --wait app`
**Notes:** `apps/web/app/components/vm-head.tsx:79` to `:90` and `apps/web/app/routes/agents.tsx:384`. A run that starts and then fails because the runtime is unreachable (Settings > Agent runtimes > "Check" says "Unreachable") is a live check.

### G03-S6 Real runtime

| Use case  | Actor | Help note | e2e today         | Automate                     |
| --------- | ----- | --------- | ----------------- | ---------------------------- |
| UC-G03 S6 | Owner | agents    | paperclip.spec.ts | yes (Paperclip fixture only) |

**Start:** the Paperclip demo stack · signed in as Owner · at `/estate/vms/9001`
**Setup:** `docker compose -f deploy/compose.demo.yaml -f deploy/compose.paperclip.yaml up -d --build --wait`

| #   | Do                                                                | Expect                                                                                    |
| --- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| 1   | Choose "Actions for demo-web", then "Check this VM"               | The run page opens with the title "Check VM demo-web".                                    |
| 2   | Choose "About this run"                                           | "· runtime of kind paperclip" and an issue address shown as text, not a link.             |
| 3   | Wait for the pill                                                 | "completed" within 60 seconds.                                                            |
| 4   | Choose "What it did"                                              | A line "Reading the state of vm:9001 through MCP." and one saying nothing needs a change. |
| 5   | Open `/settings?open=agent-runtimes` and choose "Check paperclip" | The result reads "Reachable".                                                             |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d --wait app`
**Notes:** OpenClaw and Hermes have no fixture in the demo; their runs are live checks (docs/agent-runtimes.md). The use case's run through MCP means the agent key is used by the runtime; its value is never shown.

---

## UC-G04 Run a runbook

### G04-S1 Start the run

| Use case  | Actor | Help note | e2e today        | Automate |
| --------- | ----- | --------- | ---------------- | -------- |
| UC-G04 S1 | Owner | agents    | runbooks.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/agents#runbooks`
**Setup:** none

| #   | Do                                                                             | Expect                                                                                                                                                          |
| --- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Read the list "Runbooks"                                                       | "Runbook: check a VM's disk and uptime" says "Can be run from here". "Runbook: snapshot a VM" says "Can be run from here, 1 step cannot run". Both say "never". |
| 2   | Choose "Runbook: snapshot a VM"                                                | The runbook page opens with a brief and a main button "Start the run".                                                                                          |
| 3   | Choose "Start the run"                                                         | A form "Run runbook" asks for `entity` and `snapshot`.                                                                                                          |
| 4   | Type `vm:9004` in "entity", keep the default in "snapshot", choose "Start run" | The run page opens with 5 steps, one line each.                                                                                                                 |
| 5   | Read the band                                                                  | "Step 3 of 5 is waiting for you". Steps 1 and 2 (the reads) show succeeded, on their own.                                                                       |
| 6   | Open step 3                                                                    | Its plan shows `snapshot.create`. Buttons "Approve and run", "Approve only".                                                                                    |
| 7   | Choose "Approve and run" on step 3                                             | Step 3 turns succeeded.                                                                                                                                         |
| 8   | Read step 4                                                                    | The exact command `uptime`, the host `vm:9004` and "Runs as" the runbook account.                                                                               |
| 9   | Choose "Approve and run" on step 4                                             | Step 4 turns succeeded. Its "Output" opens: stdout with "load average", stderr, exit code 0.                                                                    |
| 10  | Read the band                                                                  | "Run finished". Step 5 says "This step cannot run".                                                                                                             |

**Reset:** On `/estate/vms/9004/snapshots` choose "Delete runbook-snapshot", tick the box that names it, choose "Approve delete", then "Run now" on the plan page.
**Notes:** The use case says "Step 2 of 4"; the demo runbook gives "Step 3 of 5". There is no button to run a step by hand or to run to the next write.

### G04-S2 Approve only, Run now

| Use case  | Actor | Help note | e2e today        | Automate |
| --------- | ----- | --------- | ---------------- | -------- |
| UC-G04 S2 | Owner | agents    | runbooks.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/agents/runbooks/docs%3Arunbook-check-disk`
**Setup:** none

| #   | Do                                                               | Expect                                                                       |
| --- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 1   | Choose "Ask me at each command" (selected), then "Start the run" | The form "Run runbook" opens.                                                |
| 2   | Type `vm:9004` in "entity" and choose "Start run"                | Band: "Step 1 of 2 is waiting for you".                                      |
| 3   | On step 1 (`df -h`) choose "Approve only"                        | "Approved. Nothing has run yet." The step shows a link "Open the plan page". |
| 4   | Choose "Run now" on the step                                     | The step turns succeeded. "Output" holds stdout, stderr and "exit code 0".   |
| 5   | On step 2 (`uptime`) choose "Approve and run"                    | Step 2 turns succeeded. Band: "Run finished".                                |

**Reset:** none (read commands change nothing)
**Notes:** As UC-D01 S2, inside the step.

### G04-S3 Approve all commands once

| Use case  | Actor | Help note | e2e today        | Automate |
| --------- | ----- | --------- | ---------------- | -------- |
| UC-G04 S3 | Owner | agents    | runbooks.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/agents/runbooks/docs%3Arunbook-check-disk`
**Setup:** none

| #   | Do                                                                     | Expect                                                                          |
| --- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| 1   | Choose "Show me both commands now and approve once"                    | The radio is selected.                                                          |
| 2   | Choose "Start the run", type `vm:9004` in "entity", choose "Start run" | A region "Approve the commands" shows `df -h` and `uptime`, both for `vm:9004`. |
| 3   | Choose "Approve these 2 commands"                                      | Band: "You approved the 2 commands at <time>". Steps still pending.             |
| 4   | Choose "Run the approved commands"                                     | Both steps turn succeeded. Band: "Run finished".                                |
| 5   | Open step 2                                                            | It says "Approved with the run" and shows the `load average` output.            |

**Reset:** none
**Notes:** Each command is still its own plan; the approval covers only what was shown.

### G04-S4 A command fails

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-G04 S4 | Owner | agents    | none      | no       |

**Start:** a runbook with a failing first command and a second command · signed in as Owner
**Setup:** GAP-L4-12: the demo's runbooks have no failing command. The fake host exits 1 only for a command that contains the word `false` (`packages/host-fake/src/command.ts:73`). Add a runbook with two `infra-plane-sh` steps, the first `false`, to `packages/source-fake/src/demo.ts` and rebuild the demo.

| #   | Do                                                                                                              | Expect                                                             |
| --- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 1   | Start the run with "Show me both commands now and approve once", approve both, then "Run the approved commands" | The first step fails with exit code 1 and stderr "command failed". |
| 2   | Read the band                                                                                                   | The approval ended, with the reason in words.                      |
| 3   | Look at step 2                                                                                                  | It is pending and asks for its own approval ("Approve and run").   |

**Reset:** Remove the test runbook and rebuild.
**Notes:** `approval-ended` text is `a.endedReason` in `apps/web/app/components/runbooks/runbook-bands.tsx`.

### G04-S5 Destructive step

| Use case  | Actor | Help note                  | e2e today | Automate |
| --------- | ----- | -------------------------- | --------- | -------- |
| UC-G04 S5 | Owner | approve-a-destructive-plan | none      | no       |

**Start:** a runbook with a destructive step · signed in as Owner
**Setup:** GAP-L4-13: no demo runbook has a destructive step (a `plan_change` with `snapshot.delete` or `snapshot.rollback`). Add one to `packages/source-fake/src/demo.ts` and rebuild.

| #   | Do                                           | Expect                                                             |
| --- | -------------------------------------------- | ------------------------------------------------------------------ |
| 1   | Start the run and reach the destructive step | The step shows no "Approve and run" and no "Approve only".         |
| 2   | Read the step                                | A link "Open the plan page".                                       |
| 3   | Choose the link and approve there            | The plan page asks for the loss to be acknowledged, then approves. |
| 4   | Return to the run                            | The step follows the plan's state.                                 |

**Reset:** Remove the test runbook and rebuild.
**Notes:** The block's buttons come from the shared plan block (`packages/ui/src/components/ds/plan-block.tsx`), which never offers a destructive plan a button.

### G04-S6 A run is already open

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-G04 S6 | Owner | agents    | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/agents/runbooks/docs%3Arunbook-check-disk`
**Setup:** Start a run (`vm:9004`) and leave it at "Step 1 of 2 is waiting for you". Go to `/agents#runbooks` and open the runbook again.

| #   | Do                                          | Expect                                                                                                 |
| --- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 1   | Read the runbook list row                   | A running mark and the start time of the open run.                                                     |
| 2   | Open the runbook and choose "Start the run" | A dialog "A run is open" says "A run of this runbook is open: step 1 of 2 waits for you. Continue it?" |
| 3   | Choose the continue button                  | The open run shows. No second run was made.                                                            |

**Reset:** Finish the run (approve both commands) so the next test starts clean.
**Notes:** `open-run-dialog.tsx` also lets you start another run.

### G04-S7 Earlier runs

| Use case  | Actor | Help note | e2e today        | Automate |
| --------- | ----- | --------- | ---------------- | -------- |
| UC-G04 S7 | Owner | agents    | runbooks.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/agents/runbooks/docs%3Arunbook-check-disk`, after at least one finished run
**Setup:** none

| #   | Do                                 | Expect                                                                       |
| --- | ---------------------------------- | ---------------------------------------------------------------------------- |
| 1   | Choose the tab "Earlier runs"      | A list "Earlier runs" with one row per run and its start time.               |
| 2   | Choose a row                       | The run opens with its steps and outputs, read only.                         |
| 3   | Choose the tab "Steps"             | The runbook's steps, one line each.                                          |
| 4   | Go to `/timeline?kind=runbook.run` | "Finished a run of runbook Runbook: check a VM's disk and uptime" is listed. |

**Reset:** none
**Notes:** On a runbook never run, the tab says "This runbook has not been run yet."

---

## UC-G05 Read the weekly digest

### G05-S1 Reports tab

| Use case  | Actor | Help note | e2e today       | Automate |
| --------- | ----- | --------- | --------------- | -------- |
| UC-G05 S1 | Owner | agents    | reports.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/agents#reports`, one digest written (G05-S2)
**Setup:** Run G05-S2 first, or choose "Write now" once.

| #   | Do                      | Expect                                                                                                |
| --- | ----------------------- | ----------------------------------------------------------------------------------------------------- |
| 1   | Read the list "Reports" | A row "Weekly digest" with its first finding (or "Nothing found") and when written.                   |
| 2   | Choose the row          | The page `/agents/reports/<id>` opens, titled "Weekly digest".                                        |
| 3   | Read the top            | "Period" with two dates and "Written" with a time.                                                    |
| 4   | Read the headings       | "Changed", "Failed", "Drifted", "Unverified", "Health". Each lists facts or "Nothing in this period." |
| 5   | Open a fact             | It links to the entity or source it came from.                                                        |

**Reset:** none
**Notes:** The "Health" section holds what went unhealthy. The use case words "went unhealthy" map to it.

### G05-S2 Write now

| Use case  | Actor | Help note | e2e today       | Automate |
| --------- | ----- | --------- | --------------- | -------- |
| UC-G05 S2 | Owner | agents    | reports.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/agents#reports`
**Setup:** none

| #   | Do                      | Expect                                                  |
| --- | ----------------------- | ------------------------------------------------------- |
| 1   | Choose "Write now"      | The new report opens at `/agents/reports/<id>`.         |
| 2   | Read "Period"           | It covers the last seven days.                          |
| 3   | Go to `/agents#reports` | The report is the first row.                            |
| 4   | Go to `/timeline`       | A row "Weekly digest written" links to the same report. |

**Reset:** none
**Notes:**

---

## UC-G06 Review the weekly retrospective

The retrospective is off in the demo. Tests here use `/tmp/ip-retro.yaml`. Without a run or with no repeat in the audit log, the review reads "Read N audit rows and found nothing to propose."

### G06-S1 Review proposals

| Use case  | Actor | Help note            | e2e today | Automate |
| --------- | ----- | -------------------- | --------- | -------- |
| UC-G06 S1 | Owner | weekly-retrospective | none      | partly   |

**Start:** the demo with the retrospective on · signed in as Owner · at `/ask`
**Setup:** `docker compose -f deploy/compose.demo.yaml -f /tmp/ip-retro.yaml up -d --wait app`. Then ask three different questions that abstain, one in each new conversation, all about the coffee machine: `What is the warranty on the coffee machine?`, `Who sold the coffee machine?`, `Where is the coffee machine kept?`.

| #   | Do                                  | Expect                                                                                                                  |
| --- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| 1   | Open `/settings?open=retrospective` | A button "Run now".                                                                                                     |
| 2   | Choose "Run now"                    | "Done: N proposals." with a link "Open the review".                                                                     |
| 3   | Go to `/inbox` and read the item    | An item "Weekly retrospective: N proposals".                                                                            |
| 4   | Choose it, then its action          | `/retrospective/<id>` opens, titled "Weekly retrospective", with a line "Read N audit rows; N proposals, N still open." |
| 5   | Read a proposal                     | A title such as "Add knowledge about coffee machine", its kind ("Knowledge gap"), the text and what accepting does.     |
| 6   | Open "Evidence"                     | Links `#<seq>` to rows of `/audit`.                                                                                     |
| 7   | Read the buttons                    | "Accept" and "Dismiss" on every open proposal. Nothing is accepted by itself.                                           |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d --wait app`. Dismiss the Inbox item and the research item.
**Notes:** The knowledge-gap miner needs three distinct abstained questions on one topic, and a turn counts only when it made a tool call (`docs/retrospective-knowledge-gaps.md`). If the review is empty, record the summary line; the other miners need more history. The kinds shown are in `apps/web/app/lib/retrospective.ts:4`.

### G06-S2 Accept a knowledge gap

| Use case  | Actor | Help note            | e2e today | Automate |
| --------- | ----- | -------------------- | --------- | -------- |
| UC-G06 S2 | Owner | weekly-retrospective | none      | partly   |

**Start:** the demo with the retrospective on · signed in as Owner · at the review of G06-S1 with a "Knowledge gap" proposal
**Setup:** G06-S1 setup and rows 1 and 2.

| #   | Do                                                      | Expect                                                                                                                                |
| --- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | On the proposal read "Accepting opens a research item." | The line is shown.                                                                                                                    |
| 2   | Choose "Accept"                                         | The proposal reads "Accepted".                                                                                                        |
| 3   | Go to `/inbox`                                          | A "Research: ..." item is listed under "When you can".                                                                                |
| 4   | Open it                                                 | The questions asked and "No source supports an answer to this question." or the sources searched, and a link "Open the conversation". |

**Reset:** Dismiss the research item. The proposal is not offered again for 90 days.
**Notes:** Accept and Dismiss are each one audit row (`retrospective` rows in `/audit`).

### G06-S3 Accept a lesson or runbook draft

| Use case  | Actor | Help note            | e2e today | Automate |
| --------- | ----- | -------------------- | --------- | -------- |
| UC-G06 S3 | Owner | weekly-retrospective | none      | no       |

**Start:** the demo with the retrospective and the lessons or runbook-drafts miner on · signed in as Owner
**Setup:** Add `lessons` and `IP_RETRO_LESSON_MIN_REPEATS` to the override, or `runbook-drafts`. The recipes are in `docs/retrospective/lessons.md` ("Check that it works") and `docs/retrospective/runbook-drafts.md`: the same alert resolved after the same restart three times, or the same three-step sequence run in three sessions more than 30 minutes apart. This takes a long session and is not a quick demo test.

| #   | Do                                                                               | Expect                                                                            |
| --- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 1   | In the review choose "Accept" on the lesson proposal                             | The proposal reads "Accepted" and a link "Review the lesson" shows.               |
| 2   | Choose "Review the lesson"                                                       | Ask opens on a conversation with the lesson review, prefilled, citing audit rows. |
| 3   | Check the knowledge store                                                        | Nothing is written yet.                                                           |
| 4   | Choose "Review", then "Confirm"                                                  | The settled line shows `urn:infra-plane:lesson:<id>` and "Undo".                  |
| 5   | For a runbook draft, "Review the runbook change" opens the Runbook change review | No pull request exists until "Confirm".                                           |

**Reset:** "Undo" on the lesson; close the pull request on the forge.
**Notes:**

### G06-S4 Policy hint

| Use case  | Actor | Help note                            | e2e today | Automate |
| --------- | ----- | ------------------------------------ | --------- | -------- |
| UC-G06 S4 | Owner | weekly-retrospective, write-a-policy | none      | partly   |

**Start:** the demo with the retrospective on (`policy-hints`, `IP_RETRO_HINT_APPROVE_MIN=2`) · signed in as Owner · at `/estate/vms/9001`, panel open
**Setup:** `docker compose -f deploy/compose.demo.yaml -f /tmp/ip-retro.yaml up -d --wait app`. In the panel send `restart demo-web` twice (a new plan each time), and choose "Approve and run" on each, unchanged.

| #   | Do                                                                         | Expect                                                                                                               |
| --- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| 1   | In `/settings?open=retrospective` choose "Run now", then "Open the review" | A proposal of the kind "Policy hint" (an autonomy candidate).                                                        |
| 2   | Read it                                                                    | "Accepting only marks the hint as noted. No policy is written; copy the snippet into your own policy file yourself." |
| 3   | Choose "Accept"                                                            | The proposal reads "Noted".                                                                                          |
| 4   | Read the block "Cedar snippet"                                             | A snippet (a commented-out example for an autonomy candidate).                                                       |
| 5   | Choose "Copy snippet"                                                      | The button reads "Copied".                                                                                           |
| 6   | Read the line beside it                                                    | "How to write a policy: docs/help/write-a-policy.md".                                                                |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d --wait app`
**Notes:** A missing-permit hint needs five denials over two days (`IP_RETRO_HINT_DENY_MIN`), so it is not a quick demo test. No policy file changes in either case.

### G06-S5 Chain does not verify

| Use case  | Actor | Help note            | e2e today | Automate |
| --------- | ----- | -------------------- | --------- | -------- |
| UC-G06 S5 | Owner | weekly-retrospective | none      | partly   |

**Start:** the demo with the retrospective on · signed in as Owner · at `/settings?open=retrospective`
**Setup:** `docker compose -f deploy/compose.demo.yaml -f /tmp/ip-retro.yaml up -d --wait app`, use the app for a minute, then `pnpm demo:tamper`.

| #   | Do               | Expect                                                                                      |
| --- | ---------------- | ------------------------------------------------------------------------------------------- |
| 1   | Choose "Run now" | "The run stopped: the audit log did not verify." with a link "See why".                     |
| 2   | Choose "See why" | The review shows the reason and no proposals.                                               |
| 3   | Go to `/inbox`   | An item "Weekly retrospective stopped: the audit chain did not verify" under "Cannot wait". |
| 4   | Read its action  | "Open the audit log".                                                                       |

**Reset:** `docker compose -f deploy/compose.demo.yaml down -v`, then start the demo again. The tamper cannot be undone.
**Notes:** Place this test last in the file. It leaves the audit chain broken.

---

## UC-G07 Review an agent's fix as a pull request

All three need an agent key limited to the demo repository. On `/agent-keys`: Name `manual-fixpr`, "Pull request repositories (optional)" `example/infra`, Tier `destructive`, then "Create key". Copy the key into `IP_AGENT_KEY`. The demo wires the fake forge with the repository `example/infra` (`IP_FAKE_SOURCE=true`).

### G07-S1 Draft PR

| Use case  | Actor | Help note | e2e today                 | Automate |
| --------- | ----- | --------- | ------------------------- | -------- |
| UC-G07 S1 | Agent | agents    | fix-pull-requests.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at the run page of a run (`Check this VM` on demo-ci)
**Setup:** Start a run (G03-S4 rows 1), copy its id from the address, and create the key above.

| #   | Do                                                                                                                                                                                                                                                                        | Expect                                                               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| 1   | Run `IP_AGENT_KEY=<key> pnpm demo:mcp forge_open_fix_pr '{"repo":"example/infra","kind":"repin","title":"Pin relay image","rationale":"The doc names a floating tag.","files":[{"path":"docs/manual-pin.md","content":"Relay runs image 1.2.3.\n"}],"runId":"<run id>"}'` | The tool answers with the repository and the run id, no error.       |
| 2   | On the run page choose the tab "About this run"                                                                                                                                                                                                                           | A list "Pull requests" shows the title, `example/infra` and "repin". |
| 3   | Go to `/timeline?kind=fix-pr.opened`                                                                                                                                                                                                                                      | A row "Pull request opened" with an agent tag.                       |

**Reset:** Cancel the run and reject its plan. `docker compose -f deploy/compose.demo.yaml restart app` clears the fake forge. Revoke the key (`/agent-keys`, "Edit manual-fixpr", "Revoke manual-fixpr").
**Notes:** The title on the forge is `[agent] Pin relay image`. The pull request is a draft on a branch `infra-plane/fix/repin-<hash>`.

### G07-S2 Refused

| Use case  | Actor | Help note | e2e today                 | Automate |
| --------- | ----- | --------- | ------------------------- | -------- |
| UC-G07 S2 | Agent | agents    | fix-pull-requests.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · the key of G07-S1 exists
**Setup:** none beyond the key

| #   | Do                                                                               | Expect                                                                       |
| --- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 1   | Run the call of G07-S1 with `"repo":"example/elsewhere"`                         | An error: the repository is not allowed for this key (`forbidden`).          |
| 2   | Run it with `"repo":"example/infra"` and the file path `.github/workflows/x.yml` | An error: a forbidden path (`invalid`). No pull request.                     |
| 3   | Run it with a file whose content is `password: hunter2`                          | An error that names the file, the line and the kind, never the matched text. |
| 4   | Open `/audit`                                                                    | Rows for the refused calls, with the repository and paths.                   |
| 5   | Open `/timeline?kind=fix-pr.opened`                                              | No row for the refused calls.                                                |

**Reset:** Revoke the key.
**Notes:** Rules are in `docs/agent-fix-pull-requests.md` ("What it refuses").

### G07-S3 Never merged by infra-plane

| Use case  | Actor | Help note | e2e today                 | Automate |
| --------- | ----- | --------- | ------------------------- | -------- |
| UC-G07 S3 | Owner | agents    | fix-pull-requests.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · a pull request opened as in G07-S1
**Setup:** G07-S1

| #   | Do                                                                   | Expect                                                                                   |
| --- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 1   | On the run page, tab "About this run", read the "Pull requests" list | The entry has no "Merge" and no "Mark ready" button.                                     |
| 2   | Read the pull request on the forge side: `curl localhost:9510/pulls` | It is a draft and open. (Skip if the endpoint is not listed; see `packages/forge-fake`.) |
| 3   | Wait and reload the run page                                         | Nothing changed on infra-plane's side. It never merges or marks it ready.                |
| 4   | Only by hand: `curl -X POST localhost:9510/pulls/<number>/merge`     | The forge merges it. infra-plane only shows what the forge says.                         |

**Reset:** `docker compose -f deploy/compose.demo.yaml restart app`. Revoke the key.
**Notes:** The merge port is the demo's stand-in for a person merging on the forge.
