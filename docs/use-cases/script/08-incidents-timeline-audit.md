# Script: H. Incidents, Timeline, Audit and Secrets

Working a failure end to end and looking back at what happened. The file expects the state areas A to
G left behind: a demo that is up, signed in as the **Owner**, no open incident and no firing alert.
Tests H01-S1 to H02-S3 share one incident: H01-S1 declares it, H01-S2 to H01-S6 work it, H02-S1 resolves
it, H02-S3 reopens it. Run them in order. The Timeline and Audit tests then read what those tests
left. **H04-S3 is last in the file** because `pnpm demo:tamper` cannot be undone: its Reset is to
restart the demo. If a test in this file fails midway, resolve the incident and post the alert as
"resolved" (the Reset of H02-S3) before going on.

The demo suggests "Declare incident" on a critical alert group after one minute
(`IP_INCIDENT_SUGGEST_AFTER_MINUTES=1`) and files postmortems in a fake knowledge store that lives
with the app process.

### H01-S1 Read the brief

| Use case  | Actor | Help note     | e2e today         | Automate |
| --------- | ----- | ------------- | ----------------- | -------- |
| UC-H01 S1 | Owner | incident-page | incidents.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** Make an incident the way e2e does. In a shell:
`curl -X POST localhost:8080/api/alerts/intake/demo -H "$DEMO_AUTH" -H 'content-type: application/json' -d '{"alerts":[{"id":"h01-proxy","name":"Proxy down","status":"firing","severity":"critical","entity":"vm:9002","summary":"The proxy does not answer on the demo VM"}]}'`
Wait one minute. Reload `/inbox`, choose the row "Proxy down", choose "Declare incident", fill "Title" with `Proxy down on the demo VM`, choose "Declare".

| #   | Do                                   | Expect                                                                                                                                      |
| --- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Read the address bar                 | `/incidents/<id>` (an id of 36 characters)                                                                                                  |
| 2   | Read the top of the page             | The heading "Proxy down on the demo VM", a state pill "open" and "Severity critical"                                                        |
| 3   | Read the sentence under them         | One sentence on where the incident stands                                                                                                   |
| 4   | Read the three facts                 | "Touches" (for example `vm:9002`), "Since" (relative time and the absolute time in brackets) and "Now" (the newest reading with its source) |
| 5   | Read the buttons                     | "Acknowledge" and "Resolve"                                                                                                                 |
| 6   | Read the tabs of "Incident sections" | "What happened" (selected), "Evidence", "Plans", "Postmortem"                                                                               |
| 7   | Read "What happened"                 | The list "Incident timeline" holds at least the opening event                                                                               |

**Reset:** none (the incident stays open for the next tests)

### H01-S2 Acknowledge

| Use case  | Actor | Help note     | e2e today         | Automate |
| --------- | ----- | ------------- | ----------------- | -------- |
| UC-H01 S2 | Owner | incident-page | incidents.spec.ts | yes      |

**Start:** the open incident from H01-S1 · signed in as Owner · at its page
**Setup:** none

| #   | Do                                                                                       | Expect                                                                                                      |
| --- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 1   | Choose "Acknowledge"                                                                     | A form named "Acknowledge" opens with "Note (optional)" and the buttons "Acknowledge incident" and "Cancel" |
| 2   | Fill "Note (optional)" with `Looking at the proxy now` and choose "Acknowledge incident" | The state pill changes to "acknowledged"; the "Acknowledge" button is gone                                  |
| 3   | Read "What happened"                                                                     | A new entry for the acknowledgement with the note text                                                      |

**Reset:** none

### H01-S3 Add a note

| Use case  | Actor | Help note     | e2e today         | Automate |
| --------- | ----- | ------------- | ----------------- | -------- |
| UC-H01 S3 | Owner | incident-page | incidents.spec.ts | yes      |

**Start:** the acknowledged incident from H01-S2 · at its page, tab "What happened"
**Setup:** none

| #   | Do                                                | Expect                                                                                                                                                                    |
| --- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Fill "Add a note" with `Restarted the proxy unit` | The text shows in the field                                                                                                                                               |
| 2   | Choose "Add note"                                 | The field empties                                                                                                                                                         |
| 3   | Read the list "Incident timeline"                 | The note is an entry, in time order with the other events: it sits above older entries (newest first) or below them, in the same order as the other events (record which) |
| 4   | Choose "Add note" with the field empty            | An alert "Write the note first."                                                                                                                                          |

**Reset:** none

### H01-S4 Change members

| Use case  | Actor | Help note     | e2e today         | Automate |
| --------- | ----- | ------------- | ----------------- | -------- |
| UC-H01 S4 | Owner | incident-page | incidents.spec.ts | yes      |

**Start:** the incident from H01-S3 · at its page
**Setup:** none

| #   | Do                                            | Expect                                                                                                                      |
| --- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 1   | Choose the tab "Evidence"                     | A table "Evidence" with "Fact", "Source", "Age" and the link "Change what belongs to this incident"                         |
| 2   | Choose "Change what belongs to this incident" | A dialog opens with a list "Members"                                                                                        |
| 3   | Read the list                                 | At least the alert group; each member has a kind, a name and a "Remove" button; an automatic member says "joined by itself" |
| 4   | Choose "Remove" on the last member            | The member leaves the list                                                                                                  |
| 5   | Choose "Close"                                | The dialog closes; the table "Evidence" may have fewer rows                                                                 |

**Reset:** none (a removed member stays removed; the incident is resolved at the end of H02)
**Notes:** Removing the only member may leave an empty incident. Record what the page says.

### H01-S5 Link a plan

| Use case  | Actor | Help note     | e2e today         | Automate |
| --------- | ----- | ------------- | ----------------- | -------- |
| UC-H01 S5 | Owner | incident-page | incidents.spec.ts | yes      |

**Start:** the incident from H01-S4 · at its page
**Setup:** At `/estate/vms/9003/snapshots` fill "Name" with `h01-s5` and choose "Take snapshot". Copy the plan id from the plan page address (after `/plans/`). Do not approve. Return to the incident page.

| #   | Do                                                                    | Expect                                                                                                       |
| --- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 1   | Choose the tab "Plans"                                                | The text "No plan is linked to this incident." and a field "Link an existing plan"                           |
| 2   | Paste the plan id into "Link an existing plan" and choose "Link plan" | A line with the plan's title, "Waits for approval" and "linked <time>"                                       |
| 3   | Read under the brief                                                  | A section "The plan that would fix it" holds the plan block with "Approve and run", "Approve only", "Reject" |
| 4   | Read the tab label                                                    | "Plans" carries a count "1 waiting for approval"                                                             |
| 5   | Choose "Link plan" with the field empty                               | An alert "Give the id of the plan to link."                                                                  |

**Reset:** In the plan block choose "Reject"

### H01-S6 Only operators

| Use case  | Actor  | Help note     | e2e today | Automate |
| --------- | ------ | ------------- | --------- | -------- |
| UC-H01 S6 | Viewer | incident-page | (none)    | partly   |

**Start:** the open incident from H01-S5 · signed in as Viewer · at its page
**Setup:** Copy the incident address. `DEMO_USER=viewer@example.internal docker compose -f deploy/compose.demo.yaml up -d fake-issuer`, sign out and in, open the address.

| #   | Do                                                             | Expect                                                                                            |
| --- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 1   | Read the page                                                  | The brief, the tabs and the events show                                                           |
| 2   | Look for "Acknowledge" (or "Resolve"), "Add note", "Link plan" | None of them shows (GAP-L1-18: the page does not read the role; they show and a write is refused) |
| 3   | If a button shows, choose "Add note" with some text            | A refusal in words and no note is added                                                           |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d fake-issuer`, then sign out and sign in as Owner

### H02-S1 Resolve and file

| Use case  | Actor                    | Help note           | e2e today         | Automate |
| --------- | ------------------------ | ------------------- | ----------------- | -------- |
| UC-H02 S1 | Owner; Knowledge sources | resolve-an-incident | incidents.spec.ts | yes      |

**Start:** the open incident from H01 · signed in as Owner · at its page
**Setup:** none

| #   | Do                                                                                                | Expect                                                                                                                                                 |
| --- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Choose "Resolve"                                                                                  | A form named "Resolve" opens with "Resolution" and the sentence "Resolving starts a postmortem draft from this incident's events, evidence and notes." |
| 2   | Choose "Resolve incident" with "Resolution" empty                                                 | An alert "Write how it was resolved."                                                                                                                  |
| 3   | Fill "Resolution" with `The proxy unit was restarted.` and choose "Resolve incident"              | The state pill reads "resolved"; the sentence includes the resolution                                                                                  |
| 4   | Choose the tab "Postmortem"                                                                       | "Drafting the postmortem from this incident's timeline, evidence and notes..." then, within 45 seconds, a form "Postmortem draft"                      |
| 5   | Read the form                                                                                     | Sections with text and a list "Sources" with cited handles                                                                                             |
| 6   | Fill "Summary" with `The proxy stopped answering and was restarted. [S1]` and choose "Save draft" | "Draft saved."                                                                                                                                         |
| 7   | Choose "File postmortem"                                                                          | A region "File postmortem" names the store and a URN starting `urn:infra-plane:postmortem:`                                                            |
| 8   | Choose "File it"                                                                                  | A line "Filed <time> to <store> as urn:infra-plane:postmortem:..." and the notice "Filed as <urn>."                                                    |
| 9   | Open the assistant panel and ask `What happened in the incident Proxy down on the demo VM?`       | The answer cites the postmortem as a source (GAP-L1-19: not confirmed in code that the demo's fake store feeds the assistant)                          |

**Reset:** none (H02-S2 and H02-S3 follow)

### H02-S2 Unfile

| Use case  | Actor                    | Help note           | e2e today | Automate |
| --------- | ------------------------ | ------------------- | --------- | -------- |
| UC-H02 S2 | Owner; Knowledge sources | resolve-an-incident | (none)    | yes      |

**Start:** the resolved incident with a filed postmortem from H02-S1 · at its page, tab "Postmortem"
**Setup:** none

| #   | Do                                                                  | Expect                                                                                                |
| --- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 1   | Choose "Unfile"                                                     | A region "Unfile postmortem": "This deletes <urn> from the knowledge store. The draft stays here."    |
| 2   | Choose "Remove from the store"                                      | The notice "The filed postmortem was removed from the store. The draft is kept."                      |
| 3   | Read the form                                                       | The draft text is still there; the line "Filed ..." is gone; the button reads "File postmortem" again |
| 4   | Choose "Unfile" then "Cancel" on a second filing (file again first) | The region closes and nothing is removed                                                              |

**Reset:** none

### H02-S3 Reopen

| Use case  | Actor | Help note           | e2e today | Automate |
| --------- | ----- | ------------------- | --------- | -------- |
| UC-H02 S3 | Owner | resolve-an-incident | (none)    | yes      |

**Start:** the resolved incident from H02-S2 · at its page
**Setup:** none

| #   | Do                   | Expect                                                                                     |
| --- | -------------------- | ------------------------------------------------------------------------------------------ |
| 1   | Read the buttons     | "Reopen" (and "Write postmortem" if none exists)                                           |
| 2   | Choose "Reopen"      | The state pill leaves "resolved" and shows "open" or "acknowledged"; "Resolve" shows again |
| 3   | Read "What happened" | A reopen event is the newest entry                                                         |
| 4   | Open `/inbox`        | A row with the incident's title shows under "Cannot wait"                                  |

**Reset:** Choose "Resolve", fill "Resolution" with `test`, choose "Resolve incident". Then post the alert as resolved:
`curl -X POST localhost:8080/api/alerts/intake/demo -H "$DEMO_AUTH" -H 'content-type: application/json' -d '{"alerts":[{"id":"h01-proxy","name":"Proxy down","status":"resolved","severity":"critical","entity":"vm:9002","summary":"The proxy does not answer on the demo VM"}]}'`

### H03-S1 Read

| Use case  | Actor | Help note | e2e today        | Automate |
| --------- | ----- | --------- | ---------------- | -------- |
| UC-H03 S1 | Owner | timeline  | timeline.spec.ts | yes      |

**Start:** demo seed with H01 and H02 done · signed in as Owner · at `/estate/vms/9003/snapshots`
**Setup:** Fill "Name" with `h03-snap`, choose "Take snapshot", on the plan page choose "Approve and run", wait for "Plan status: applied". Then open `/timeline`.

| #   | Do                                 | Expect                                                                                                                                         |
| --- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Read the heading                   | "Timeline"                                                                                                                                     |
| 2   | Read the first rows                | Newest first; each row has a time, an entity and a sentence                                                                                    |
| 3   | Find the row for the snapshot plan | One row for the plan, ending "applied, succeeded"                                                                                              |
| 4   | Choose the row's button to open it | Three events in time order: `Proposed snapshot "h03-snap" of ...`, `Approved snapshot "h03-snap" of ...`, `Applied snapshot "h03-snap" on ...` |
| 5   | Choose "Open the plan"             | The address becomes `/plans/<id>`                                                                                                              |

**Reset:** none

### H03-S2 Filter

| Use case  | Actor | Help note | e2e today        | Automate |
| --------- | ----- | --------- | ---------------- | -------- |
| UC-H03 S2 | Owner | timeline  | timeline.spec.ts | yes      |

**Start:** demo seed with H03-S1 done · signed in as Owner · at `/timeline`
**Setup:** none

| #   | Do                                                                                     | Expect                                                                                                |
| --- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 1   | Read the filters                                                                       | "Time window", "Entity", "Search", "Actor", a group "Kind" of checkboxes, buttons "Apply" and "Clear" |
| 2   | Read the options of "Time window"                                                      | "Last hour", "Last 24 hours", "Last 7 days", "All time"                                               |
| 3   | Fill "Entity" with `vm:9003`, set "Time window" to "Last hour", choose "Apply"         | The address carries `entity=vm%3A9003` and `window=1h`; every row names `vm:9003`                     |
| 4   | Tick one box under "Kind" (for example the one for applied changes) and choose "Apply" | Only rows of that kind remain                                                                         |
| 5   | Use the browser Back button                                                            | The previous filters return                                                                           |
| 6   | Choose "Clear"                                                                         | The address has no `entity=`; the fields are empty                                                    |

**Reset:** none

### H03-S3 Empty window

| Use case  | Actor | Help note | e2e today        | Automate |
| --------- | ----- | --------- | ---------------- | -------- |
| UC-H03 S3 | Owner | timeline  | timeline.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/timeline`
**Setup:** none

| #   | Do                                                                                             | Expect                                                                                                                                     |
| --- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Fill "Search" with `no-such-change-anywhere`                                                   | The address carries `q=`                                                                                                                   |
| 2   | Read the page                                                                                  | `No changes match "no-such-change-anywhere" in this window.`                                                                               |
| 3   | Clear "Search"; fill "Entity" with `vm:9004`, set "Time window" to "Last hour", choose "Apply" | "No changes in this window."                                                                                                               |
| 4   | Choose "Show all time"                                                                         | The window becomes "All time" and rows show (if "demo-off" has any event; otherwise the text stays and the button is absent: record which) |

**Reset:** Choose "Clear"

### H03-S4 Load older

| Use case  | Actor | Help note | e2e today        | Automate |
| --------- | ----- | --------- | ---------------- | -------- |
| UC-H03 S4 | Owner | timeline  | timeline.spec.ts | partly   |

**Start:** demo seed with several plans run · signed in as Owner · at `/timeline?window=all`
**Setup:** none. The button shows only when more rows exist than one page. After the earlier tests there may be enough; if not, run a few more snapshot plans.

| #   | Do                                            | Expect                                                                          |
| --- | --------------------------------------------- | ------------------------------------------------------------------------------- |
| 1   | Scroll to the end of the list                 | A button "Load older" (if there is more)                                        |
| 2   | Count the rows, then choose "Load older"      | More rows are added at the end                                                  |
| 3   | Compare with the rows above                   | No row appears twice                                                            |
| 4   | Fill "Search" with a word and read the button | The button reads "Search further" and the line "Searched back to <time>." shows |

**Reset:** none
**Notes:** If no button shows, record "not enough events" and the row count.

### H03-S5 Entity Changes tab

| Use case  | Actor | Help note | e2e today        | Automate |
| --------- | ----- | --------- | ---------------- | -------- |
| UC-H03 S5 | Owner | timeline  | timeline.spec.ts | yes      |

**Start:** demo seed with H03-S1 done · signed in as Owner · at `/estate/vms/9003`
**Setup:** none

| #   | Do                              | Expect                                                                    |
| --- | ------------------------------- | ------------------------------------------------------------------------- |
| 1   | In the tab row choose "Changes" | The address becomes `/estate/vms/9003/changes`                            |
| 2   | Read the filters                | There is no "Entity" field                                                |
| 3   | Read the rows                   | Only events about "demo-ci"; the `h03-snap` plan is there with its events |

**Reset:** none

### H03-S6 Incidents in the timeline

| Use case  | Actor | Help note | e2e today         | Automate |
| --------- | ----- | --------- | ----------------- | -------- |
| UC-H03 S6 | Owner | timeline  | incidents.spec.ts | yes      |

**Start:** demo seed with H01 and H02 done · signed in as Owner · at `/timeline?kind=incident`
**Setup:** none

| #   | Do                                        | Expect                                                         |
| --- | ----------------------------------------- | -------------------------------------------------------------- |
| 1   | Read the list                             | A group for "Proxy down on the demo VM" with its events inside |
| 2   | Choose the link with the incident's title | The address becomes `/incidents/<id>`                          |
| 3   | Read the top bar                          | "Timeline" is marked current on the incident page              |

**Reset:** none

### H04-S1 Audit page

| Use case  | Actor                  | Help note          | e2e today          | Automate |
| --------- | ---------------------- | ------------------ | ------------------ | -------- |
| UC-H04 S1 | Owner; Audit collector | export-audit-spans | audit-kind.spec.ts | yes      |

**Start:** demo seed with earlier tests done · signed in as Owner · at `/audit`
**Setup:** none

| #   | Do                                             | Expect                                                                                                                      |
| --- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 1   | Read the table headers                         | "Time", "Actor", "Surface", "Tool", "Target", "Outcome", "Plan", "Hash"                                                     |
| 2   | Read the first rows                            | Changes and decisions, for example `approve`, `sign_in`, `inbox.snooze`; no `get_plan` rows                                 |
| 3   | Read the filters                               | "From", "To", "Actor", "VM", "Outcome", "Surface", "Show"; the button reads "Filter" (GAP-L1-20: the use case says "Apply") |
| 4   | Set "Show" to "Everything" and choose "Filter" | Read rows such as `get_plan` appear                                                                                         |
| 5   | Set "Outcome" to one value and choose "Filter" | Only rows with that outcome                                                                                                 |
| 6   | Scroll to the end                              | A button "Load more" if more rows exist                                                                                     |

**Reset:** none

### H04-S2 Chain verifies

| Use case  | Actor | Help note          | e2e today | Automate |
| --------- | ----- | ------------------ | --------- | -------- |
| UC-H04 S2 | Owner | export-audit-spans | (none)    | yes      |

**Start:** demo seed with earlier tests done · signed in as Owner · at `/audit`
**Setup:** none

| #   | Do                               | Expect                                                                                                                                       |
| --- | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Read the top of the page on load | No integrity statement shows yet (GAP-L1-21: the use case says the page shows the chain verifies; it shows only after the button is pressed) |
| 2   | Choose "Verify integrity"        | A banner "Chain intact"                                                                                                                      |

**Reset:** none

### H04-S4 Export spans

| Use case  | Actor                  | Help note          | e2e today            | Automate |
| --------- | ---------------------- | ------------------ | -------------------- | -------- |
| UC-H04 S4 | Owner; Audit collector | export-audit-spans | audit-export.spec.ts | partly   |

**Start:** demo seed with earlier tests done · signed in as Owner · at `/audit`
**Setup:** none

| #   | Do                                                                   | Expect                                                                                       |
| --- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 1   | Set "Show" to "Everything" and choose "Filter"                       | Rows show                                                                                    |
| 2   | Choose "Export spans"                                                | A file downloads (JSON, OpenTelemetry spans)                                                 |
| 3   | Read the status line                                                 | "Exported N rows as spans (limit 10000 rows per export)."                                    |
| 4   | Open the file and read the first span's attributes                   | `infra_plane.audit.hash` is 64 hex characters, with the entry's seq                          |
| 5   | Cut case: needs more than 10,000 rows (not reachable in a short run) | "Exported N rows, the newest 10000 of this range. Narrow the range to get the older rows..." |

**Reset:** delete the downloaded file
**Notes:** Step 5 is marked partly: only the message text is grounded in code.

### H04-S5 Push to a collector

| Use case  | Actor                  | Help note          | e2e today            | Automate |
| --------- | ---------------------- | ------------------ | -------------------- | -------- |
| UC-H04 S5 | Owner; Audit collector | export-audit-spans | audit-export.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/settings?open=audit-export`
**Setup:** none. The full walk belongs to UC-J14 in the area J script; this test only checks the demo's push is alive.

| #   | Do                               | Expect                                                                        |
| --- | -------------------------------- | ----------------------------------------------------------------------------- |
| 1   | Read the tab and section         | The tab "Alerts and audit" is selected and the section "Audit export" is open |
| 2   | Read the section                 | "audit export file" as the source and "every 10 s"                            |
| 3   | Wait up to 90 seconds and reload | The line shows a cursor "entry #<n>" instead of "none yet"                    |

**Reset:** none

### H05-S1 Secrets page

| Use case  | Actor                 | Help note | e2e today       | Automate |
| --------- | --------------------- | --------- | --------------- | -------- |
| UC-H05 S1 | Owner; Secret manager | secrets   | secrets.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** none

| #   | Do                                          | Expect                                                                                          |
| --- | ------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 1   | Open the account menu and choose "Secrets"  | The address becomes `/secrets`; the heading "Secrets"                                           |
| 2   | Read the sentence under the heading         | "Names, sources and ages only. A secret's value is never read or shown here."                   |
| 3   | Read the list "Sources"                     | It names "secrets-demo"                                                                         |
| 4   | Read the table "Secrets" headers            | "Secret", "State", "Used by", "Manager entry", "Age", "Rule"                                    |
| 5   | Read the first row                          | "db-password" with the state "overdue"                                                          |
| 6   | Scan the other rows                         | States "due", "unmanaged", "unknown", "no-rule", "fresh" each show; no row holds a secret value |
| 7   | Read the list "Findings for ADMIN_PASSWORD" | "A value is written in a compose file" and the value itself is not shown                        |

**Reset:** none

### H05-S2 Overdue

| Use case  | Actor | Help note | e2e today       | Automate |
| --------- | ----- | --------- | --------------- | -------- |
| UC-H05 S2 | Owner | secrets   | secrets.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/secrets`
**Setup:** none

| #   | Do                                                                          | Expect                                                   |
| --- | --------------------------------------------------------------------------- | -------------------------------------------------------- |
| 1   | Read the "db-password" row                                                  | State "overdue", age 200 days against a rule of 180 days |
| 2   | Open `/inbox` and find the row "Secret db-password is overdue for rotation" | It sits under "When you can"                             |
| 3   | Choose it                                                                   | A table "The secret" shows "200 days"                    |

**Reset:** none

### H05-S3 Runbook link

| Use case  | Actor | Help note | e2e today       | Automate |
| --------- | ----- | --------- | --------------- | -------- |
| UC-H05 S3 | Owner | secrets   | secrets.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/secrets`
**Setup:** none

| #   | Do                                     | Expect                                                            |
| --- | -------------------------------------- | ----------------------------------------------------------------- |
| 1   | Read the "Rule" cell of "db-password"  | The rule text and a link "Runbook"                                |
| 2   | Read the link's address                | `https://example.internal/runbooks/rotate`; it opens in a new tab |
| 3   | Read the "Rule" cell of "backup-token" | No "Runbook" link (it has no rule)                                |

**Reset:** none

### H05-S4 No source

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-H05 S4 | Owner | secrets   | (none)    | no       |

**Start:** demo started without a secret source · signed in as Owner · at `/secrets`
**Setup:** In a throwaway copy of `deploy/compose.demo.yaml` remove `IP_SECRETS: fake`, restart the demo. The stock demo always has a source.

| #   | Do               | Expect                                                                                                                              |
| --- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Read the page    | "No secret source is configured. Add one to list the secrets your stacks use and when each was last rotated (see docs/secrets.md)." |
| 2   | Look for a table | There is none                                                                                                                       |

**Reset:** Restore the compose file and restart the demo

### H04-S3 Tampered (failure)

Placed last in the file: the reset is a restart. Moved from its place after H04-S2.

| Use case  | Actor                  | Help note          | e2e today | Automate |
| --------- | ---------------------- | ------------------ | --------- | -------- |
| UC-H04 S3 | Owner; Audit collector | export-audit-spans | (none)    | partly   |

**Start:** demo seed with earlier tests done · signed in as Owner · at `/audit`
**Setup:** In a shell: `pnpm demo:tamper` (it prints "changed audit record seq N (of M); run the integrity check")

| #   | Do                                                        | Expect                                                                                                                                                    |
| --- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Reload `/audit` and choose "Verify integrity"             | A red banner "Broken at entry #N: <reason>" where N is the seq the script printed                                                                         |
| 2   | Set "Show" to "Everything", choose "Filter", find entry N | The row N is marked as the break                                                                                                                          |
| 3   | Open `/inbox`                                             | Nothing new from the audit chain unless the retrospective is on (then "Weekly retrospective stopped: the audit chain did not verify" shows after its run) |

**Reset:** Restart the demo from a clean seed: `docker compose -f deploy/compose.demo.yaml down -v` then `up -d --build --wait`
