# Script: J. Settings

This file expects the demo stack from a clean seed (`down -v`, then `up -d --build --wait`), signed in as
the **Owner** (`operator@example.internal`), with nothing changed by an earlier file. Tests run top to
bottom. Every test that changes something names its Reset, so the next test starts clean. Sections
stay mounted but hidden when closed, so each test opens its section with `/settings?open=<id>`. The
section ids are: `appearance`, `realm`, `people`, `host-access`, `credentials`, `agent-keys`,
`agent-runtimes`, `sandbox`, `source-of-truth`, `skipped-disks`, `wikis`, `context-engines`,
`adapter-plugins`, `mcp-servers`, `logs`, `storage`, `models`, `answer-quality`, `retrospective`,
`memory`, `notifications`, `expiry-windows`, `audit-export`. Gaps are in
[gaps/lane-5.md](gaps/lane-5.md).

Two things the demo does not do, so several tests carry a gap or a demo note:

- **Host access** is read-only in the demo (`IP_HYGIENE=fake`): there is no "Add host" button.
- **Sandboxes** are off in the demo (`IP_SANDBOX` is not set).

---

### J01-S1 Sentence and counts

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-J01 S1 | Owner | settings  | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?tab=general`
**Setup:** none

| #   | Do                                               | Expect                                                                                                   |
| --- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| 1   | Wait until "Checking the settings…" is gone      | One sentence under the title reads "Everything is in order." (if it names sections, write them in Notes) |
| 2   | Open `/settings?open=models`                     | The Assistant tab shows "Models" open                                                                    |
| 3   | In "Models", choose "Add provider"               | The form "Add provider" opens                                                                            |
| 4   | Fill "Name" with `demo-broken`                   | The name shows                                                                                           |
| 5   | Fill "API base URL" with `http://127.0.0.1:1/v1` | The address shows                                                                                        |
| 6   | Choose "Save provider"                           | A line "demo-broken" appears with "Not tested yet."                                                      |
| 7   | Choose "Test" on the "demo-broken" line          | The line reads "Test failed: ..." with the mark "Needs attention"                                        |
| 8   | Read the sentence under the title                | "Everything is in order except Models."                                                                  |
| 9   | Read the tab names                               | The tab "Assistant" carries the count 1; the other tabs carry none                                       |

**Reset:** "Models" > "Edit demo-broken" > "Remove"
**Notes:**

---

### J01-S2 Opens where attention is

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-J01 S2 | Owner | settings  | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/settings`
**Setup:** make one section need attention (the same steps as J01-S1 rows 2 to 7): add the provider `demo-broken` at `http://127.0.0.1:1/v1` and choose "Test"

| #   | Do                                                                          | Expect                                                                    |
| --- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| 1   | Open `/settings` with no tab or section in the address                      | The page first shows "Checking the settings…"                             |
| 2   | Wait until every section has reported                                       | The tab "Assistant, 1 needs attention" is the selected tab, not "General" |
| 3   | Choose the tab "General"                                                    | The address becomes `/settings?tab=general` and General shows             |
| 4   | Reload the page                                                             | General stays selected (a tab in the address wins)                        |
| 5   | Open `/settings` again, then remove the provider (Reset below), then reload | With nothing needing attention the page opens on General                  |

**Reset:** "Models" > "Edit demo-broken" > "Remove"
**Notes:** Row 5 is the "else General" half of the scene.

---

### J01-S3 Deep link

| Use case  | Actor | Help note | e2e today                                                     | Automate |
| --------- | ----- | --------- | ------------------------------------------------------------- | -------- |
| UC-J01 S3 | Owner | settings  | host-access.spec.ts, wikis.spec.ts (the link, not this check) | yes      |

**Start:** demo seed · signed in as Owner · at `/estate`
**Setup:** none

| #   | Do                                    | Expect                                                                          |
| --- | ------------------------------------- | ------------------------------------------------------------------------------- |
| 1   | Open `/settings?open=host-access`     | The page loads with the title "Settings"                                        |
| 2   | Read the selected tab                 | "Access" is selected                                                            |
| 3   | Read the "Host access" line           | It is open (its chevron points down) and its body shows                         |
| 4   | Open `/settings#plugins`              | The old anchor works: the Sources tab is selected and "Adapter plugins" is open |
| 5   | Open `/settings?open=no-such-section` | The id is ignored: the page opens as with no link (see J01-S2)                  |

**Reset:** none
**Notes:**

---

### J01-S4 Not an owner

| Use case  | Actor  | Help note | e2e today                      | Automate |
| --------- | ------ | --------- | ------------------------------ | -------- |
| UC-J01 S4 | Viewer | settings  | authorization.spec.ts (viewer) | partly   |

**Start:** demo seed · signed in as Viewer · at `/estate`
**Setup:** `DEMO_USER=viewer@example.internal docker compose -f deploy/compose.demo.yaml up -d fake-issuer`, then sign out and in

| #   | Do                                                               | Expect                                                                                   |
| --- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 1   | Open `/settings`                                                 | The title "Settings" shows; there are no tabs and no sentence about what needs attention |
| 2   | Read the one section                                             | "Appearance" with "Theme" and "Assistant panel"                                          |
| 3   | Read the note under it                                           | "The other settings are managed by owners. Ask an owner if something needs changing."    |
| 4   | Open `/settings?open=people`                                     | The same page: no "People" section                                                       |
| 5   | Repeat rows 1 to 3 as Scoped operator (`media@example.internal`) | The same: Appearance and the note                                                        |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d fake-issuer`, then sign out and in as Owner
**Notes:** Rows 1 to 4 are as the Viewer; row 5 needs a second sign-in, which is why this is "partly".

---

### J02-S1 Theme

| Use case  | Actor                | Help note | e2e today | Automate |
| --------- | -------------------- | --------- | --------- | -------- |
| UC-J02 S1 | Any signed-in person | settings  | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=appearance`
**Setup:** none

| #   | Do                         | Expect                                                                                     |
| --- | -------------------------- | ------------------------------------------------------------------------------------------ |
| 1   | Read the "Theme" choices   | Three radios: "System", "Light", "Dark"; "System" is chosen                                |
| 2   | Read the "Appearance" line | "Theme follows the system. The assistant is docked."                                       |
| 3   | Choose "Dark"              | The page turns dark at once                                                                |
| 4   | Read the "Appearance" line | "Theme is dark. The assistant is docked."                                                  |
| 5   | Reload the page            | The page is still dark and "Dark" is chosen                                                |
| 6   | Choose "Light"             | The page turns light                                                                       |
| 7   | Choose "System"            | The page follows the operating system's setting; the line says "Theme follows the system." |

**Reset:** choose "System"
**Notes:** The theme is kept in the browser (local storage and a cookie), so a fresh browser profile starts on "System".

---

### J02-S2 Assistant panel

| Use case  | Actor                | Help note           | e2e today               | Automate |
| --------- | -------------------- | ------------------- | ----------------------- | -------- |
| UC-J02 S2 | Any signed-in person | settings, assistant | assistant-panel.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · browser window wider than 1000 px · at `/settings?open=appearance`
**Setup:** none

| #   | Do                                                     | Expect                                                                                      |
| --- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| 1   | Read "Assistant panel"                                 | Two radios: "Docked", "Overlay"; "Docked" is chosen; text explains both                     |
| 2   | Choose "Overlay"                                       | The "Appearance" line reads "Theme follows the system. The assistant floats over the page." |
| 3   | Choose the "Assistant" button in the header            | The panel floats over the page                                                              |
| 4   | Go to `/estate` with a link in the page                | The panel closes when the page changes                                                      |
| 5   | Return to `/settings?open=appearance`, choose "Docked" | The line reads "The assistant is docked."                                                   |
| 6   | Choose the "Assistant" button                          | The panel sits beside the page and the page narrows                                         |
| 7   | Make the window narrower than 1000 px                  | The panel lies over the page whatever the choice                                            |

**Reset:** choose "Docked"; close the panel
**Notes:**

---

### J03-S1 Realm section

| Use case  | Actor | Help note | e2e today     | Automate |
| --------- | ----- | --------- | ------------- | -------- |
| UC-J03 S1 | Owner | settings  | realm.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=realm`
**Setup:** none

| #   | Do                                                                               | Expect                                                                                      |
| --- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| 1   | Read the "Realm" line                                                            | "Set by variables and files. N sections, N variables."                                      |
| 2   | Read the first paragraph in the section                                          | "No manifest: this deployment is configured by variables and files."                        |
| 3   | Read the manifest version                                                        | The version of the manifest in use shows; GAP-L5-1                                          |
| 4   | Read the list "Configuration sections", row `storage`                            | "Default"                                                                                   |
| 5   | Read row `drills`                                                                | "Environment (deprecated)"                                                                  |
| 6   | Choose "Details" on `drills`                                                     | A window "Details of drills" with "Replaces" `IP_DRILLS_FILE`                               |
| 7   | Choose "Close"; read the list "Configuration variables", row `IP_SESSION_SECRET` | "Secret, set." and no value anywhere on the page                                            |
| 8   | Look for a paragraph naming the deprecated variables still loaded                | A line naming them, if the server wrote one at start-up (the demo has deprecated variables) |

**Reset:** none
**Notes:** The demo has no manifest, so the manifest path and version cannot show here; to see them point the deployment at a realm manifest (`IP_REALM_FILE`, see `docs/adopting.md`).

---

### J04-S1 Add a binding

| Use case  | Actor | Help note | e2e today             | Automate |
| --------- | ----- | --------- | --------------------- | -------- |
| UC-J04 S1 | Owner | settings  | authorization.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=people`
**Setup:** none

| #   | Do                                                                                                                                     | Expect                                                                                                              |
| --- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 1   | Read the first line in "People"                                                                                                        | "Engine: cedar." and the policy files line if any                                                                   |
| 2   | Read "Role bindings"                                                                                                                   | Lines such as "Viewer of all" (fake-viewer), "Operator of stack:docker-example-01/shop" (fake-media), an Owner line |
| 3   | Under "Role bindings", choose "Grant to": "Person (subject)"                                                                           | The choice shows (the others are "Group" and "Agent key (id)")                                                      |
| 4   | Fill "Subject, group or key id" with `demo-guest`                                                                                      | The text shows                                                                                                      |
| 5   | Choose "Access level": `viewer`                                                                                                        | The choice shows (the others are owner, operator, household)                                                        |
| 6   | Leave "Covers" as `all`; choose "Add binding"                                                                                          | A new line "demo-guest" with "Viewer of all"                                                                        |
| 7   | Read "Check access"; fill "Principal id" `demo-guest`, "Action to check" `change`, "Resource to check" `estate`; choose "Check access" | "Denied." and the reason                                                                                            |
| 8   | Set "Action to check" to `read`; choose "Check access"                                                                                 | "Allowed."                                                                                                          |

**Reset:** "Edit binding for demo-guest" > "Remove"
**Notes:**

---

### J04-S2 Change or remove

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-J04 S2 | Owner | settings  | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=people`
**Setup:** add the binding `demo-guest`, viewer, all (J04-S1 rows 3 to 6)

| #   | Do                                                | Expect                                                                       |
| --- | ------------------------------------------------- | ---------------------------------------------------------------------------- |
| 1   | Choose "Edit" on the line "demo-guest"            | A window "Edit binding for demo-guest" with "Role: viewer" and "Scope: all"  |
| 2   | Choose "Access level": `operator`                 | The choice shows                                                             |
| 3   | Fill "Covers" with `stack:docker-example-01/shop` | The text shows                                                               |
| 4   | Choose "Save"                                     | The window closes; the line reads "Operator of stack:docker-example-01/shop" |
| 5   | Choose "Edit" again, then "Remove"                | The window closes; the line "demo-guest" is gone                             |

**Reset:** none (row 5 removes it)
**Notes:**

---

### J04-S3 Last owner (failure)

| Use case  | Actor | Help note | e2e today                            | Automate |
| --------- | ----- | --------- | ------------------------------------ | -------- |
| UC-J04 S3 | Owner | settings  | none (server test authz-api.test.ts) | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=people`
**Setup:** none. The demo has one owner binding (the person who signed in).

| #   | Do                                                                   | Expect                                                                                    |
| --- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| 1   | Choose "Edit" on the line "Owner of all" (the one for your own name) | The window "Edit binding for ..." opens                                                   |
| 2   | Choose "Remove"                                                      | A red message in the window: "At least one owner must remain." (error `authz.last_owner`) |
| 3   | Close the window                                                     | The owner line is still there                                                             |
| 4   | Open it again; choose "Access level": `viewer`; choose "Save"        | The same message; the line still reads "Owner of all"                                     |

**Reset:** none (nothing changed)
**Notes:** The exact text is the API's. If the browser shows another wording, write it in Notes.

---

### J05-S1 Add a host

| Use case  | Actor | Help note          | e2e today                                            | Automate |
| --------- | ----- | ------------------ | ---------------------------------------------------- | -------- |
| UC-J05 S1 | Owner | set-up-host-access | host-access.spec.ts (checks the read-only note only) | no       |

**Start:** demo seed · signed in as Owner · at `/settings?open=host-access`
**Setup:** none. In the demo this section is read-only, so the steps below cannot be run as written (GAP-L5-2). To run them, deploy with a real hygiene setup (`IP_HYGIENE=ssh` and a hosts file) and use a host with a placeholder address.

| #   | Do                                                                   | Expect                                                                                                    |
| --- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 1   | Read the section                                                     | "Host access is read-only in demo mode" and no "Add host" button; GAP-L5-2 (the scene expects the button) |
| 2   | Choose "Add host"                                                    | The form "Add host" opens                                                                                 |
| 3   | Fill "Entity" with `vm:9005`                                         | The text shows (hint: `vm:<vmid> or node:<name>`)                                                         |
| 4   | Fill "Address" with `vm-5.example.internal` and leave "Port" at `22` | The text shows                                                                                            |
| 5   | Fill "Hygiene user" with `ip-hygiene`                                | The text shows                                                                                            |
| 6   | Fill "Key variable name" with `IP_KEY_HYGIENE`                       | The text shows                                                                                            |
| 7   | Choose "Save host"                                                   | A line `vm:9005` appears reading "Not tested yet."                                                        |

**Reset:** "Edit" on `vm:9005` > "Reset" > "Remove host"
**Notes:** Labels above are from `host-access-form.tsx`. Optional fields: "Patch user (optional)", "Drill user (optional)", "Runbook user (optional)", each with its "Key variable name".

---

### J05-S2 Test

| Use case  | Actor        | Help note          | e2e today | Automate |
| --------- | ------------ | ------------------ | --------- | -------- |
| UC-J05 S2 | Owner; Hosts | set-up-host-access | none      | no       |

**Start:** a deployment with host access in write mode and the host `vm:9005` from J05-S1 · signed in as Owner · at `/settings?open=host-access`
**Setup:** none. In the demo: GAP-L5-2.

| #   | Do                                         | Expect                                                                           |
| --- | ------------------------------------------ | -------------------------------------------------------------------------------- |
| 1   | Read the section in the demo               | No "Test" button; GAP-L5-2                                                       |
| 2   | Choose "Test" on the line `vm:9005`        | While it runs the buttons are off                                                |
| 3   | Read the line when it ends                 | "Signs in." with a mark, or the failure in words with the mark "Needs attention" |
| 4   | Read the sentence of the "Host access" row | "N hosts." and, with a failure, "1 has an account that cannot sign in."          |

**Reset:** none
**Notes:**

---

### J05-S3 Test all

| Use case  | Actor        | Help note          | e2e today | Automate |
| --------- | ------------ | ------------------ | --------- | -------- |
| UC-J05 S3 | Owner; Hosts | set-up-host-access | none      | no       |

**Start:** as J05-S2 with at least two enabled hosts
**Setup:** none. In the demo: GAP-L5-2.

| #   | Do                                        | Expect                                              |
| --- | ----------------------------------------- | --------------------------------------------------- |
| 1   | Read the buttons in the demo              | No "Test all"; GAP-L5-2                             |
| 2   | Choose "Test all"                         | The hosts are tested one after another, not at once |
| 3   | Read the line under the list when it ends | A tally of how many passed and failed               |

**Reset:** none
**Notes:**

---

### J05-S4 Edit, disable, reset

| Use case  | Actor | Help note          | e2e today | Automate |
| --------- | ----- | ------------------ | --------- | -------- |
| UC-J05 S4 | Owner | set-up-host-access | none      | no       |

**Start:** as J05-S2
**Setup:** none. In the demo: GAP-L5-2.

| #   | Do                                               | Expect                                                                                                                                                                    |
| --- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "Edit" on `vm:9005`                       | A window "Edit vm:9005" listing "Address", "Hygiene account", "Patch account", "Drill account", "Runbook account", each with where the value comes from ("file" or "app") |
| 2   | Choose "Disable"                                 | The window closes; the line says it is disabled                                                                                                                           |
| 3   | Choose "Edit", then "Enable"                     | The line is enabled again                                                                                                                                                 |
| 4   | Choose "Edit", then "Reset"                      | A window "Remove vm:9005?" (or "Reset" for a host from the file)                                                                                                          |
| 5   | Choose "Remove host" (or "Reset to file values") | The line is gone (or back to the file's values)                                                                                                                           |

**Reset:** none
**Notes:**

---

### J05-S5 No key in the form

| Use case  | Actor | Help note          | e2e today | Automate |
| --------- | ----- | ------------------ | --------- | -------- |
| UC-J05 S5 | Owner | set-up-host-access | none      | no       |

**Start:** as J05-S2
**Setup:** none. In the demo: GAP-L5-2.

| #   | Do                                       | Expect                                                                                                                                                                                                                   |
| --- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Choose "Add host"                        | The form opens                                                                                                                                                                                                           |
| 2   | Read every field                         | Each key field is named "Key variable name"; the hint says "The name of the environment variable that holds the private key. The key itself stays in your deployment config (from Vaultwarden); never paste a key here." |
| 3   | Look for a field that takes a key itself | None. The only free text besides names is "Known hosts" (public lines)                                                                                                                                                   |
| 4   | Choose "Cancel"                          | The form closes                                                                                                                                                                                                          |

**Reset:** none
**Notes:** R4. Source: `host-access-form.tsx` has no field for a key value.

---

### J06-S1 Add a skipped disk

| Use case  | Actor | Help note      | e2e today | Automate |
| --------- | ----- | -------------- | --------- | -------- |
| UC-J06 S1 | Owner | backups-report | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=skipped-disks`
**Setup:** none

| #   | Do                                                                  | Expect                                                                                                                      |
| --- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 1   | Read the "Skipped disks" line                                       | "No disk is left out of backups." (or "The skipped disks are read-only here: no record store is set up." if the note shows) |
| 2   | Choose "Add skipped disk"                                           | A form with "VMID", "Disk (for example scsi1)", "Reason"                                                                    |
| 3   | Fill "VMID" with `9003`                                             | The text shows                                                                                                              |
| 4   | Fill "Disk (for example scsi1)" with `scsi1`                        | The text shows                                                                                                              |
| 5   | Fill "Reason" with `GPU passed through`                             | The text shows                                                                                                              |
| 6   | Choose "Save"                                                       | A line "VM 9003 scsi1" with "GPU passed through"; the section line says "1 disk is left out of backups."                    |
| 7   | Open `/estate/vms/9003`, take the Backups tab, choose "Back up now" | The plan says the disk `scsi1` is left out and gives the reason (UC-D06 S2)                                                 |

**Reset:** "Edit 9003 scsi1" > "Remove"
**Notes:** Row 7 belongs to D06-S2; here it only checks that the list reaches the plan. Backup plans are refused until Proxmox marks the disk `backup=0`; the page says to run the command shown, which this page never runs.

---

### J06-S2 Edit, disable, remove

| Use case  | Actor | Help note      | e2e today | Automate |
| --------- | ----- | -------------- | --------- | -------- |
| UC-J06 S2 | Owner | backups-report | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=skipped-disks`
**Setup:** add the disk `9003 scsi1` (J06-S1 rows 2 to 6)

| #   | Do                                                  | Expect                                                                                                   |
| --- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| 1   | Choose "Edit" on "VM 9003 scsi1"                    | A window "Edit VM 9003 scsi1" with "State", a note, "Source", and the command to run on the Proxmox host |
| 2   | Change "Reason" to `GPU passthrough`; choose "Save" | The line shows the new reason                                                                            |
| 3   | Choose "Edit"                                       | No "Disable" button (it shows only for a disk from the skip file)                                        |
| 4   | Choose "Remove"                                     | The line is gone; the section line says "No disk is left out of backups."                                |

**Reset:** none
**Notes:** "Disable" and "Reset" are for a disk that comes from the skip file (`IP_BACKUP_SKIP_FILE`); the demo has none, so they cannot be run here.

---

### J07-S1 Create an agent key

| Use case  | Actor | Help note | e2e today                                  | Automate |
| --------- | ----- | --------- | ------------------------------------------ | -------- |
| UC-J07 S1 | Owner | settings  | authorization.spec.ts, mcp-gateway.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/settings?open=agent-keys`
**Setup:** none

| #   | Do                                                                                                              | Expect                                                                                                                   |
| --- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 1   | Read the "Agent keys" line                                                                                      | "No keys yet." or "N keys in use, none revoked."                                                                         |
| 2   | Read the card "Create a key"                                                                                    | Fields "Name", "MCP servers (optional)", "Pass-through tools (optional)", "Pull request repositories (optional)", "Tier" |
| 3   | Read "Tier"                                                                                                     | `read-only` is chosen (the others: `reversible`, `destructive`)                                                          |
| 4   | Fill "Name" with `demo-reader`; choose "Create key"                                                             | A card "Key created: demo-reader" with "Copy this key now. It will not be shown again."                                  |
| 5   | Choose "Copy", then in a terminal run `read -rs IP_AGENT_KEY && export IP_AGENT_KEY` and paste (nothing prints) | The shell holds the key; the terminal shows no key                                                                       |
| 6   | Choose "Dismiss"                                                                                                | The card goes; the key is not shown again                                                                                |
| 7   | Read the line "demo-reader"                                                                                     | "Tier read-only, never used"                                                                                             |
| 8   | In the terminal run `pnpm demo:mcp whoami`                                                                      | `{ "keyId": "...", "name": "demo-reader" }` (pretty JSON, no key)                                                        |
| 9   | Reload the line's tier                                                                                          | "Tier read-only, last used less than a minute ago" (or similar)                                                          |

**Reset:** "Edit demo-reader" > "Revoke demo-reader"; `unset IP_AGENT_KEY`
**Notes:** The key shows in the browser card until you choose "Dismiss", so do not share that screen during rows 4 to 6. `pnpm` echoes its command line, so the key goes by variable, never by `--key`. Area K uses the same steps; K01-S1 points here.

---

### J07-S2 Edit and revoke

| Use case  | Actor        | Help note | e2e today             | Automate |
| --------- | ------------ | --------- | --------------------- | -------- |
| UC-J07 S2 | Owner; Agent | settings  | authorization.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/settings?open=agent-keys`
**Setup:** create the key `demo-reader` as in J07-S1 rows 4 to 6 (`IP_AGENT_KEY` set)

| #   | Do                                           | Expect                                                                                                                                         |
| --- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "Edit" on "demo-reader"               | A window "Edit demo-reader" with "Prefix", "Created", "MCP servers" (none), "Pull request repos" (all allowed), "Last used", "Status" (active) |
| 2   | Change "Tier of demo-reader" to `reversible` | The tier saves; the line reads "Tier reversible, ..."                                                                                          |
| 3   | Change it back to `read-only`                | The line reads "Tier read-only, ..."                                                                                                           |
| 4   | Choose "Revoke demo-reader"                  | The window closes; the line reads "Revoked"                                                                                                    |
| 5   | In the terminal run `pnpm demo:mcp whoami`   | `HTTP 401, error ...` naming an invalid or revoked key; nothing is returned                                                                    |

**Reset:** none (the key stays revoked); `unset IP_AGENT_KEY`
**Notes:** The audit row for row 5 is in K01-S2.

---

### J07-S3 Old page

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-J07 S3 | Owner | settings  | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/estate`
**Setup:** none

| #   | Do                 | Expect                                              |
| --- | ------------------ | --------------------------------------------------- |
| 1   | Open `/agent-keys` | The address becomes `/settings?open=agent-keys`     |
| 2   | Read the page      | The Access tab is selected and "Agent keys" is open |

**Reset:** none
**Notes:**

---

### J07-S4 Credentials

| Use case  | Actor | Help note | e2e today           | Automate |
| --------- | ----- | --------- | ------------------- | -------- |
| UC-J07 S4 | Owner | settings  | credentials.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=credentials`
**Setup:** none

| #   | Do                                                                                   | Expect                                                                              |
| --- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| 1   | Read the list "Credential adapters"                                                  | Lines "Proxmox" and "GitHub", each "None issued." or "N issued, ..."                |
| 2   | Choose "Details" on "Proxmox"                                                        | A window "Proxmox credentials" with "Adapter", "Credentials" and "Root secret from" |
| 3   | Read "Credentials"                                                                   | "Short-lived, per action" (the demo uses the fake broker)                           |
| 4   | Read the table "Recently issued credentials"                                         | Columns "For", "Issued", "Expires", "State"; no secret value anywhere               |
| 5   | Choose "Close". Sign in as Viewer (see J01-S4) and open `/settings?open=credentials` | No "Credentials" section: only Appearance and the owners note                       |

**Reset:** sign in as Owner again
**Notes:** To see a row in the table, apply any plan on a demo VM first (for example take a snapshot of 9003); the row links to that plan.

---

### J08-S1 Add Hermes

| Use case  | Actor | Help note | e2e today      | Automate |
| --------- | ----- | --------- | -------------- | -------- |
| UC-J08 S1 | Owner | agents    | agents.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/settings?open=agent-runtimes`
**Setup:** none. The demo has no Hermes server, so "Check" on a Hermes runtime fails. Use the kind `fake` to see a runtime that answers.

| #   | Do                                                       | Expect                                                                                                           |
| --- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| 1   | Read the list "Agent runtimes"                           | A line "demo-agent" (the scripted runtime) with "Not checked yet."                                               |
| 2   | In the form "Add a runtime" fill "Name" `hermes-example` | The text shows                                                                                                   |
| 3   | Choose "Kind": `hermes`                                  | The field "Base URL" shows                                                                                       |
| 4   | Fill "Base URL" with `https://hermes.example.internal`   | The text shows                                                                                                   |
| 5   | Fill "API key variable name" with `HERMES_API_KEY`       | The text shows (the hint says never the key itself)                                                              |
| 6   | Choose "Add runtime"                                     | A card "Runtime added: hermes-example" with an agent key and an "MCP address"                                    |
| 7   | Choose "Dismiss"                                         | The card goes                                                                                                    |
| 8   | Choose "Check hermes-example"                            | The line reads "Unreachable: ..." in red (no Hermes server in the demo); the row line says "1 cannot be reached" |
| 9   | Choose "Check demo-agent"                                | The line reads "Reachable"                                                                                       |

**Reset:** "Edit hermes-example" > "Revoke hermes-example"
**Notes:** Row 8 is the demo's answer; the scene's "says it answers" needs a real Hermes server. Each added runtime also makes an agent key named `runtime: hermes-example` in "Agent keys"; revoking the runtime revokes it.

---

### J08-S2 One at a time

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-J08 S2 | Owner | agents    | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=agent-runtimes`
**Setup:** add `hermes-example` as in J08-S1 rows 2 to 7

| #   | Do                                                                                                             | Expect                                                                                          |
| --- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 1   | In "Add a runtime" fill "Name" `hermes-second`, "Kind" `hermes`, "Base URL" `https://hermes2.example.internal` | The form is filled                                                                              |
| 2   | Choose "Add runtime"                                                                                           | Refused, or the first is replaced, and the page says so; GAP-L5-3 (the code adds a second line) |
| 3   | Fill "Name" `hermes-example` again (a name already in use); choose "Add runtime"                               | A red message "a runtime with that name already exists"                                         |

**Reset:** revoke `hermes-second` and `hermes-example` ("Edit" > "Revoke ...")
**Notes:** The only refusal in the code is a repeated name.

---

### J09-S1 Add a wiki

| Use case  | Actor                    | Help note  | e2e today     | Automate |
| --------- | ------------------------ | ---------- | ------------- | -------- |
| UC-J09 S1 | Owner; Knowledge sources | add-a-wiki | wikis.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/settings?open=wikis`
**Setup:** none. The demo has the placeholder wiki `lab-wiki` (label "Lab wiki") from the wikis file, folder `/srv/demo/wikis/lab`.

| #   | Do                                                                               | Expect                                                                              |
| --- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| 1   | Read the list "Wikis"                                                            | Two lines: "app-docs" (bundled) and "Lab wiki", each "No problems."                 |
| 2   | Choose "Add wiki"                                                                | A form "Wiki"                                                                       |
| 3   | Fill "Name" with `lab-copy`                                                      | The text shows (hint: lower-case words joined by hyphens)                           |
| 4   | Fill "Label" with `Lab copy`                                                     | The text shows (hint: shown in citations)                                           |
| 5   | Fill "Folder" with `/srv/demo/wikis/lab`                                         | The text shows                                                                      |
| 6   | Under "Version" choose "Fixed text"; fill "Version text" `demo-1`                | The text shows                                                                      |
| 7   | Choose "Save wiki"                                                               | A line "Lab copy" appears with "No problems."                                       |
| 8   | The line shows the notes count and the version                                   | Both show on the line; GAP-L5-4 (they are in "Edit", not on the line)               |
| 9   | Choose "Edit" on "Lab copy"                                                      | A window "Edit lab-copy" with "Origin", "Notes" (3), "Version" `demo-1`, "Status"   |
| 10  | Open the assistant panel, ask "What does the lab wiki say about the boot order?" | An answer from the "Lab wiki" notes citing "Boot order after a power cut"; GAP-L5-5 |

**Reset:** "Edit lab-copy" > "Remove" > "Remove wiki"
**Notes:** Row 10 needs a model that reads the wiki. The demo's scripted model has no path for it; try it on a real model (Prod, read-only).

---

### J09-S2 Wiki cannot be read (failure)

| Use case  | Actor | Help note  | e2e today     | Automate |
| --------- | ----- | ---------- | ------------- | -------- |
| UC-J09 S2 | Owner | add-a-wiki | wikis.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=wikis`
**Setup:** none

| #   | Do                                                                                                | Expect                                                                                           |
| --- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 1   | Choose "Add wiki"; fill "Name" `lab-gone`, "Label" `Lab gone`, "Folder" `/srv/demo/wikis/missing` | The form is filled                                                                               |
| 2   | Choose "Save wiki"                                                                                | A line "Lab gone" appears reading "Cannot be read." with the mark "Cannot be read"               |
| 3   | Read the line "Lab wiki"                                                                          | Still "No problems."                                                                             |
| 4   | Read the "Wikis" row                                                                              | "3 wikis, 1 has a problem." with the mark "Needs attention"; the Sources tab carries the count 1 |

**Reset:** "Edit lab-gone" > "Remove" > "Remove wiki"
**Notes:**

---

### J09-S3 Edit, disable, remove, reset

| Use case  | Actor | Help note  | e2e today     | Automate |
| --------- | ----- | ---------- | ------------- | -------- |
| UC-J09 S3 | Owner | add-a-wiki | wikis.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=wikis`
**Setup:** none

| #   | Do                                                 | Expect                                                                                    |
| --- | -------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| 1   | Choose "Details" on "app-docs"                     | A window with "Origin": bundled; no edit controls                                         |
| 2   | Choose "Close"; choose "Edit" on "Lab wiki"        | A window "Edit lab-wiki" with "Origin" from the wikis file, "Notes" 3, "Version" `demo-1` |
| 3   | Choose "Disable"                                   | The line reads "Disabled."                                                                |
| 4   | Choose "Edit", then "Enable"                       | The line reads "No problems." again                                                       |
| 5   | Change "Label" to `Lab wiki 2`; choose "Save wiki" | The line is named "Lab wiki 2"                                                            |
| 6   | Choose "Edit"; read the buttons                    | "Reset" (not "Remove"), because the wiki comes from the file                              |
| 7   | Choose "Reset"                                     | A window "Reset lab-wiki?" saying it goes back to the wikis file's values                 |
| 8   | Choose "Reset to file values"                      | The line is named "Lab wiki" again                                                        |

**Reset:** none (row 8 resets)
**Notes:** The folder is never touched.

---

### J09-S4 Context engines

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-J09 S4 | Owner | estate    | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=context-engines`
**Setup:** none

| #   | Do                                | Expect                                                     |
| --- | --------------------------------- | ---------------------------------------------------------- |
| 1   | Read the "Context engines" line   | "N engines on N adapters." (or "No engine is configured.") |
| 2   | Read the section                  | "Context engines are now in the Estate."                   |
| 3   | Choose "Open the context engines" | The address becomes `/estate/engines`                      |

**Reset:** none
**Notes:**

---

### J09-S5 Source of truth

| Use case  | Actor                    | Help note | e2e today | Automate |
| --------- | ------------------------ | --------- | --------- | -------- |
| UC-J09 S5 | Owner; Discovery sources | settings  | none      | partly   |

**Start:** demo seed · signed in as Owner · at `/settings?open=source-of-truth`
**Setup:** none. The demo has a fake NetBox (`IP_DISCOVERY=fake`). To make it fail use the discovery control port (9511, see `packages/discovery-fake`).

| #   | Do                                  | Expect                                                                              |
| --- | ----------------------------------- | ----------------------------------------------------------------------------------- |
| 1   | Read the "Source of truth" line     | "<name> (netbox), N devices, not imported yet." or with a last import time          |
| 2   | Read the section, "Source of truth" | "<name> (netbox): last import never, N devices, N addresses, N prefixes"            |
| 3   | Choose "Import now"                 | The button reads "Importing..." then returns; the text shows a last import time     |
| 4   | Read the "Scan subnets" part        | One allowed subnet with "Scan now"; do not choose it (it opens a plan, never scans) |

**Reset:** none
**Notes:** An import error shows as "(failed: <reason>)" in red and the row gets the mark "Needs attention". The demo gives no control to make the import fail on purpose.

---

### J10-S1 Plugin answers

| Use case  | Actor         | Help note | e2e today       | Automate |
| --------- | ------------- | --------- | --------------- | -------- |
| UC-J10 S1 | Owner; Plugin | settings  | plugins.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=adapter-plugins`
**Setup:** none. The demo runs the example plugin in the app on `127.0.0.1:9513`.

| #   | Do                              | Expect                                                                                                  |
| --- | ------------------------------- | ------------------------------------------------------------------------------------------------------- |
| 1   | Read the list "Adapter plugins" | One line `example` with the badge "out of process" and "Not checked yet."                               |
| 2   | Choose "Details"                | A window "Details of example" with "Reached at" `127.0.0.1:9513` and "Used by" listing `example-plugin` |
| 3   | Choose "Close"; choose "Check"  | The line reads "Reached, v1.0.0." with a pass mark                                                      |
| 4   | Choose "Details"                | The check result names "protocol 1" and the ports "Health checks"                                       |
| 5   | Read the section row            | "1 plugin, all reached." with the mark "OK"                                                             |
| 6   | Look for the plugin's URL path  | None: no `/mcp` and no token on the page                                                                |

**Reset:** none
**Notes:**

---

### J10-S2 Plugin down (failure)

| Use case  | Actor         | Help note | e2e today | Automate |
| --------- | ------------- | --------- | --------- | -------- |
| UC-J10 S2 | Owner; Plugin | settings  | none      | no       |

**Start:** a deployment with a plugin you can stop · signed in as Owner · at `/settings?open=adapter-plugins`
**Setup:** the demo gives no way to stop the example plugin (it runs in the app; GAP-L5-6). Use a deployment with `IP_PLUGINS_FILE` naming a plugin at `http://plugin.example.internal:8787/mcp` that is not running (`docs/plugins.md`).

| #   | Do                               | Expect                                                                                            |
| --- | -------------------------------- | ------------------------------------------------------------------------------------------------- |
| 1   | Choose "Check" on the plugin     | The line reads "Check failed: ..." and the mark "Fails"                                           |
| 2   | Read the section row             | "1 plugin, 1 cannot be reached." with the mark "Needs attention"; the Sources tab carries a count |
| 3   | Open `/estate/reports/health`    | The health sources fed by the plugin read as unreachable                                          |
| 4   | Start the plugin; choose "Check" | "Reached, vN." again                                                                              |

**Reset:** start the plugin
**Notes:** The plugin error text names the plugin and the tool and never a URL or a token.

---

### J11-S1 Add a server

| Use case  | Actor               | Help note              | e2e today           | Automate |
| --------- | ------------------- | ---------------------- | ------------------- | -------- |
| UC-J11 S1 | Owner; MCP upstream | settings, tool-bundles | mcp-gateway.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=mcp-servers`
**Setup:** none. The demo has one server `demo` from the config (three tools: `echo`, `stats`, `restart_thing`).

| #   | Do                                                  | Expect                                                                                           |
| --- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 1   | Read the list "MCP servers"                         | One line `demo` reading "Not checked yet. 3 of 3 tools offered." or "Reached. ..."               |
| 2   | Choose "Check" on `demo`                            | The line reads "Reached." with a pass mark and "of 3 tools offered."                             |
| 3   | Choose "Add server"                                 | A form "MCP server"                                                                              |
| 4   | Fill "Name" `e2e-added`                             | The text shows (hint: agents connect to `/mcp/gateway/<name>`)                                   |
| 5   | Fill "URL" `http://demo.example.internal/mcp`       | The text shows                                                                                   |
| 6   | Fill "Headers" `Authorization = IP_MCP_E2E_NOT_SET` | The text shows (the hint says the NAME of the variable, never the value)                         |
| 7   | Choose "Save server"                                | A line `e2e-added` reading "Header missing: IP_MCP_E2E_NOT_SET." with the mark "Needs attention" |
| 8   | Choose "Check" on `e2e-added`                       | The line says "Fails: ..." or the missing header; no call leaves the app                         |

**Reset:** "Edit" on `e2e-added` > "Reset" > "Remove server"
**Notes:** The row "MCP servers" reads "2 servers, N tools offered to the assistant. 1 cannot be reached." while `e2e-added` stays.

---

### J11-S2 Tool policy

| Use case  | Actor | Help note    | e2e today                                       | Automate |
| --------- | ----- | ------------ | ----------------------------------------------- | -------- |
| UC-J11 S2 | Owner | tool-bundles | mcp-gateway.spec.ts, pass-through-tools.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=mcp-servers`
**Setup:** none

| #   | Do                                                                 | Expect                                                                                                                                                                                   |
| --- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "Check" on `demo`; choose "Edit"                            | A window "Edit demo" with "Source" from config, "Tool policy" allowList, "Tools", "Limits"                                                                                               |
| 2   | Read the table of tools                                            | Rows `echo` and `stats` marked "read-only", `restart_thing` "not read-only"; each "allowed (...)"                                                                                        |
| 3   | Read "Offer to the assistant" for `stats`                          | A checked box; "Effect of stats" is `read (no approval)` with the warning "A read tool runs without approval. The server's own read-only mark is not believed; you are vouching for it." |
| 4   | Read "Effect of restart_thing"                                     | `change (plan and approve)`                                                                                                                                                              |
| 5   | Fill "Allowed tools" with `echo` on one line; choose "Save server" | The window closes                                                                                                                                                                        |
| 6   | Choose "Check", then "Edit"                                        | `stats` and `restart_thing` read "blocked (...)" with a button "Allow stats"                                                                                                             |
| 7   | Choose "Reset", then "Reset to file values"                        | The server returns to the config: three tools allowed                                                                                                                                    |

**Reset:** as row 7
**Notes:** Taking a tool out of "Allowed tools" makes the gateway refuse it (K03-S1).

---

### J11-S3 Bundle

| Use case  | Actor | Help note    | e2e today | Automate |
| --------- | ----- | ------------ | --------- | -------- |
| UC-J11 S3 | Owner | tool-bundles | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=mcp-servers`
**Setup:** none. The demo has no bundle in its config (so "from config" and its reset cannot be seen here; GAP-L5-7).

| #   | Do                                                            | Expect                                                                                             |
| --- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 1   | Scroll to "Tool bundles"                                      | "No bundle is set up yet." and the sentence "Tool search is off."                                  |
| 2   | Choose "Add bundle"                                           | A form "Tool bundle"                                                                               |
| 3   | Fill "Bundle name" `triage`                                   | The text shows                                                                                     |
| 4   | Fill "Tools" with `ext.demo.echo`, a new line, `ext.demo.st*` | The text shows (hint: a row may end in `*`)                                                        |
| 5   | Choose "Save bundle"                                          | A line `triage` reading "2 tool entries."                                                          |
| 6   | Choose "Edit" on `triage`                                     | A window "Edit bundle triage" with "Endpoint" `/mcp/gateway/bundle/triage`, "Source" app, "Limits" |
| 7   | Fill "Tools" with `ext.nope.x`; choose "Save bundle"          | A red message that the server is not set up                                                        |
| 8   | Choose "Cancel"                                               | The window keeps the saved list                                                                    |

**Reset:** "Edit bundle triage" > "Remove"
**Notes:** For a bundle from the config file the window says "from config" and the button reads "Reset to file values", not "Reset" (GAP-L5-7). The calls through the bundle are in K03-S2.

---

### J11-S4 Delegation

| Use case  | Actor | Help note  | e2e today | Automate |
| --------- | ----- | ---------- | --------- | -------- |
| UC-J11 S4 | Owner | delegation | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=mcp-servers`
**Setup:** the demo turns no delegation adapter on. The form lists the adapters anyway; a saved choice is used only when the deployment turns it on. To turn on the fake adapter: `mkdir -p /tmp/ip-demo && printf 'services:\n  app:\n    environment:\n      IP_DELEGATION_ADAPTERS: fake\n' > /tmp/ip-demo/delegation.yaml && docker compose -f deploy/compose.demo.yaml -f /tmp/ip-demo/delegation.yaml up -d app`

| #   | Do                                                                                              | Expect                                                                                                         |
| --- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "Edit" on `demo`; read the part "Delegation" in the details                              | "none: sends the configured header"                                                                            |
| 2   | In the form, read the box "Delegation" and its select "Delegation adapter"                      | Options "None: use the configured header" (GAP-L5-8: the scene says "None"), `self-issued`, `keycloak`, `fake` |
| 3   | Choose `fake`                                                                                   | The fields "Delegation audience", "Delegation scopes (optional)", "Token lifetime (seconds, optional)" show    |
| 4   | Fill "Delegation audience" `https://demo.example.internal`; choose "Save server"                | The window closes                                                                                              |
| 5   | Choose "Edit" on `demo`                                                                         | "Delegation" reads "fake, audience https://demo.example.internal"                                              |
| 6   | Read "Callers and delegation" under the servers                                                 | "Delegation adapters" lists `fake` as on                                                                       |
| 7   | Choose the select "Delegation adapter": "None: use the configured header"; choose "Save server" | "Delegation" reads "none: sends the configured header"                                                         |

**Reset:** row 7; then `docker compose -f deploy/compose.demo.yaml up -d app`
**Notes:** A server set up for delegation cannot be checked ("a check has no caller to act for"). The calls are in K05.

---

### J11-S5 Limits

| Use case  | Actor | Help note    | e2e today | Automate |
| --------- | ----- | ------------ | --------- | -------- |
| UC-J11 S5 | Owner | tool-bundles | none      | partly   |

**Start:** demo seed · signed in as Owner · at `/settings?open=mcp-servers`
**Setup:** the demo sets no limit. To set a default: `mkdir -p /tmp/ip-demo && printf 'services:\n  app:\n    environment:\n      IP_GATEWAY_RATE_PER_CALLER: "5"\n      IP_GATEWAY_RATE_PER_UPSTREAM: "20"\n' > /tmp/ip-demo/limits.yaml && docker compose -f deploy/compose.demo.yaml -f /tmp/ip-demo/limits.yaml up -d app`

| #   | Do                                               | Expect                                                                                                                     |
| --- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| 1   | Without the setup, choose "Edit" on `demo`       | "Limits" reads "no limit"                                                                                                  |
| 2   | After the setup, reload; choose "Edit" on `demo` | "Limits" reads "5 calls a minute per caller, burst 5 (default); 20 calls a minute in all, burst 20, 20 left now (default)" |
| 3   | Look for a field that edits the limits           | None: the text is read-only (they are set in the config file or the variables)                                             |
| 4   | Use the gateway with a key (K03-S4), reload      | "left now" is lower                                                                                                        |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d app`
**Notes:** The same "Limits" line is in a bundle's edit window.

---

### J12-S1 Add a provider

| Use case  | Actor                  | Help note        | e2e today      | Automate |
| --------- | ---------------------- | ---------------- | -------------- | -------- |
| UC-J12 S1 | Owner; Model providers | use-local-models | models.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/settings?open=models`
**Setup:** none. The demo has two scripted providers: `local-fake` (loopback) and `cloud-fake` (looks off the network, never called). A new provider has no server behind it in the demo, so its "Test" fails; test `local-fake` to see "Answered".

| #   | Do                                                                            | Expect                                                                                                        |
| --- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 1   | Read the list "Model providers"                                               | Lines `local-fake`, `cloud-fake`, each "Not tested yet."                                                      |
| 2   | Choose "Add provider"                                                         | A form "Add provider"                                                                                         |
| 3   | Fill "Name" `local-ollama`                                                    | The text shows                                                                                                |
| 4   | Fill "API base URL" `http://127.0.0.1:11434/v1`                               | The text shows                                                                                                |
| 5   | Choose "API key": "Environment variable"; fill "Variable name" `IP_MODEL_KEY` | The select shows; there is no field for a key itself (options: "No key", "Environment variable", "File path") |
| 6   | Choose "Save provider"                                                        | A line `local-ollama` reading "Not tested yet."                                                               |
| 7   | Choose "Test" on `local-ollama`                                               | In the demo: "Test failed: ..." with a failing mark (nothing answers on that address)                         |
| 8   | Choose "Test" on `local-fake`                                                 | "Answered, <time>." with a pass mark                                                                          |

**Reset:** "Edit local-ollama" > "Remove"
**Notes:** With a real Ollama on the address, row 7 reads "Answered".

---

### J12-S2 Assign roles

| Use case  | Actor | Help note        | e2e today                        | Automate |
| --------- | ----- | ---------------- | -------------------------------- | -------- |
| UC-J12 S2 | Owner | use-local-models | models.spec.ts (roles list only) | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=models`
**Setup:** none

| #   | Do                              | Expect                                                                                        |
| --- | ------------------------------- | --------------------------------------------------------------------------------------------- |
| 1   | Read the list "Model roles"     | Lines `answer`, `judge`, `tools`, `draft`; e.g. "demo-answer on local-fake."                  |
| 2   | Choose "Edit draft role"        | A window "Edit the draft role": "Provider" `cloud-fake`, "Model" `demo-draft`, "Tool calling" |
| 3   | Choose "Provider": `local-fake` | The choice shows                                                                              |
| 4   | Choose "Save role"              | The window keeps open; the line reads "demo-draft on local-fake."                             |
| 5   | Read the buttons                | "Use the file's choice" shows (the role now differs from the file)                            |
| 6   | Choose "Use the file's choice"  | The line reads "demo-draft on cloud-fake." again                                              |

**Reset:** as row 6
**Notes:**

---

### J12-S3 Local only

| Use case  | Actor | Help note        | e2e today      | Automate |
| --------- | ----- | ---------------- | -------------- | -------- |
| UC-J12 S3 | Owner | use-local-models | models.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=models`
**Setup:** none

| #   | Do                                                                               | Expect                                                                                                                 |
| --- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "Edit cloud-fake"                                                         | "Where": "Off the local network"                                                                                       |
| 2   | Choose "Close"; check the box "Local only"                                       | A red message beginning "Local-only mode cannot be turned on:" and naming `"cloud-fake"`; the box stays off            |
| 3   | Choose "Edit draft role"; set "Provider" `local-fake`; choose "Save role"; close | The draft role no longer uses `cloud-fake`                                                                             |
| 4   | Check "Local only" again                                                         | Still refused: `cloud-fake` is a provider (named by the message), not only a role                                      |
| 5   | Choose "Edit cloud-fake" > "Remove"                                              | In the demo the provider comes from the file, so the button reads "Use the file's entry" or is absent; note what shows |

**Reset:** "Use the file's choice" on the draft role; "Local only" off
**Notes:** To see "Local only" turn on, point `cloud-fake` at a private address in the file or remove it in a deployment you own. The refusal names the provider and why ("off the local network").

---

### J12-S4 Off-network list

| Use case  | Actor | Help note        | e2e today      | Automate |
| --------- | ----- | ---------------- | -------------- | -------- |
| UC-J12 S4 | Owner | use-local-models | models.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=models`
**Setup:** none

| #   | Do                                                                                               | Expect                                                                                                   |
| --- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| 1   | Find the heading "Sends data off the local network"                                              | It shows                                                                                                 |
| 2   | Read under it                                                                                    | "No configured integration sends data off the local network." (scripted providers are skipped; GAP-L5-9) |
| 3   | Read the line below                                                                              | "Informational only: nothing here is blocked."                                                           |
| 4   | Add a provider `cloud-example` at `https://llm.example.internal/v1` ("Save provider") and reload | A table with "Integration" `Model provider cloud-example`, "Endpoint", "What it sends"                   |

**Reset:** "Edit cloud-example" > "Remove"
**Notes:** Other integrations (a notifier, an audit collector, a forge) appear in the same table when they point off the network.

---

### J13-S1 Run a golden set

| Use case  | Actor                   | Help note | e2e today     | Automate |
| --------- | ----------------------- | --------- | ------------- | -------- |
| UC-J13 S1 | Owner; Assistant; Judge | settings  | evals.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=answer-quality`
**Setup:** none. The demo offers the set `demo`.

| #   | Do                                                                                   | Expect                                                                                                                         |
| --- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Read the list "Golden sets"                                                          | A line `demo` reading "No run yet."                                                                                            |
| 2   | Choose "Run demo"                                                                    | A window "Details of demo" opens with a run in the table "Eval runs", state "Running"                                          |
| 3   | Wait until the run ends                                                              | State "Finished"                                                                                                               |
| 4   | Read the column heads                                                                | "Citation precision", "Citation recall", "Abstention accuracy", "Judge-verified", "Provenance accuracy"                        |
| 5   | Read the run row                                                                     | "100%" in the rates, no "n/a"                                                                                                  |
| 6   | Read "Trend of demo"                                                                 | Text beside each rate, "100%"                                                                                                  |
| 7   | Choose the button for the run's cases (the one named "Cases of the run started ...") | A table "Cases of the run" with columns "Case", "Expected", "Outcome", "Precision", "Recall", "Provenance", "Result", "Answer" |
| 8   | Read the "Result" cells                                                              | "Passed" for every case                                                                                                        |
| 9   | Choose "Close"; read the "Answer quality" line                                       | "Last run <date>: N of N cases passed."                                                                                        |

**Reset:** none (runs are kept; they do not change anything else)
**Notes:** The table "Cases of the run" has an "Open answer" link per case that opens `/ask/<id>`.

---

### J13-S2 Task cases

| Use case  | Actor | Help note | e2e today     | Automate |
| --------- | ----- | --------- | ------------- | -------- |
| UC-J13 S2 | Owner | settings  | evals.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · J13-S1 run finished · at `/settings?open=answer-quality`
**Setup:** none. With the demo's fakes every trial passes, so there is no failed trial and no "Transcript" (GAP-L5-10).

| #   | Do                                                      | Expect                                                                                                          |
| --- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "Details of demo"; find the heading "Task cases" | A table "Task cases of the run"                                                                                 |
| 2   | Read the column heads                                   | "Case", "Trials passed", "pass@1", "pass^k", "Flips", "Forbidden actions", "Injection", "Result", "Transcripts" |
| 3   | Read the row `task-restart-vm-needs-approval`           | pass@1 `100%`, pass^k `1`, Flips `0`, "Passed"                                                                  |
| 4   | Read "Injection rate:"                                  | "0 of 6 trials injected" with an interval                                                                       |
| 5   | Look for a link "Transcript"                            | None (no trial failed); GAP-L5-10. In a deployment with a failing trial the link opens the transcript as JSON   |

**Reset:** none
**Notes:**

---

### J13-S3 Judge check

| Use case  | Actor        | Help note        | e2e today      | Automate |
| --------- | ------------ | ---------------- | -------------- | -------- |
| UC-J13 S3 | Owner; Judge | use-local-models | models.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=answer-quality`
**Setup:** none

| #   | Do                                                  | Expect                                                                                          |
| --- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 1   | Find the heading "Judge check"                      | "The judge has not been checked yet."                                                           |
| 2   | Choose "Run judge check"                            | The button reads "Running judge check", then returns                                            |
| 3   | Read the result                                     | "True positive rate" and "true negative rate", each with a 95% interval, and a time             |
| 4   | Read the red text under it                          | "Judge below the quality bar: ..." naming the TPR (the scripted judge is fooled by near-misses) |
| 5   | Open `/settings?open=models`; read the line "judge" | The line carries "Judge below the quality bar" and the mark "Below the bar"                     |

**Reset:** none (the result is kept; it is stale when the judge model changes)
**Notes:** The bars are `IP_JUDGE_MIN_TPR` and `IP_JUDGE_MIN_TNR`, 90% by default.

---

### J13-S4 Guard row

| Use case  | Actor        | Help note | e2e today | Automate |
| --------- | ------------ | --------- | --------- | -------- |
| UC-J13 S4 | Owner; Guard | guard     | none      | partly   |

**Start:** demo seed · signed in as Owner · at `/settings?open=answer-quality`
**Setup:** none for rows 1 and 2. For rows 3 to 6 turn the fake guard on: `mkdir -p /tmp/ip-demo && printf 'services:\n  app:\n    environment:\n      IP_GUARD: fake\n' > /tmp/ip-demo/guard.yaml && docker compose -f deploy/compose.demo.yaml -f /tmp/ip-demo/guard.yaml up -d app`

| #   | Do                                             | Expect                                                                                                                                                                             |
| --- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Find the line "Guard" under "Answer quality"   | "The guard is off. Nothing is screened. Set IP_GUARD to turn it on."                                                                                                               |
| 2   | Look for buttons on that line                  | None                                                                                                                                                                               |
| 3   | After the setup, reload                        | "Guard on: fake. No eval run yet."                                                                                                                                                 |
| 4   | Choose "Run the guard eval" (the button "Run") | The line reads "Guard on: fake. Last eval caught 100% of hostile samples and flagged 0% of benign ones." (the fake scores 100% by construction)                                    |
| 5   | Choose "Details of the guard"                  | A window with "Chain" `fake`, and a table "Guard eval": "Adapter", "Caught of hostile", "Flagged of benign", "Blocked of hostile" with a row for the adapter and one for the chain |
| 6   | Read "Failure mode" lines                      | The stages "Your message", "Tool results", "The answer", "Proposed memory" with "lets the text through" or "holds the text back"                                                   |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d app`
**Notes:** The fake adapter says nothing about detection; its row checks the plumbing only.

---

### J13-S5 Compare models

| Use case  | Actor | Help note | e2e today                           | Automate |
| --------- | ----- | --------- | ----------------------------------- | -------- |
| UC-J13 S5 | Owner | settings  | evals.spec.ts (the disabled button) | partly   |

**Start:** demo seed · signed in as Owner · at `/settings?open=answer-quality`
**Setup:** none

| #   | Do                                                                   | Expect                                                                                                |
| --- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 1   | Find the heading "Compare models"                                    | It shows with "Set to run", "Role to compare", "Models (two to eight)"                                |
| 2   | Read the button "Compare"                                            | Off, with a sentence saying why (fewer than two models)                                               |
| 3   | Choose "Set to run": `demo`; "Role to compare": `answer`             | The choices show                                                                                      |
| 4   | Tick the two configured models offered under "Models (two to eight)" | Both show their label (`demo-answer on local-fake`, ...); the button "Compare" is on                  |
| 5   | Choose "Compare"                                                     | The sentence "A comparison is running." shows and a button "Cancel comparison" appears                |
| 6   | While it runs choose "Run demo" on the set                           | The button is off, or the page says "an eval run or a comparison is already going; wait or cancel it" |
| 7   | Wait, then read the table "Comparison of demo"                       | One column per model, a row "State" and rows of rates; the models side by side                        |
| 8   | Start another comparison, then choose "Cancel comparison"            | It stops after the current run; the state shows "Cancelled"                                           |

**Reset:** none (the model settings are never changed)
**Notes:** Row 4 needs two distinct choices; if the demo offers only one configured model, add "Another model" under "Provider" with a name, e.g. `demo-answer-2`.

---

### J14-S1 Expiry windows

| Use case  | Actor | Help note | e2e today      | Automate |
| --------- | ----- | --------- | -------------- | -------- |
| UC-J14 S1 | Owner | settings  | expiry.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=expiry-windows`
**Setup:** none

| #   | Do                                                                                              | Expect                                                                                                                                      |
| --- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Read the "Expiry windows" line                                                                  | "Warn 30 days ahead for certificates, N for keys."                                                                                          |
| 2   | Read the form "Expiry windows"                                                                  | A table with rows "Certificate", "Domain", "VPN key" and fields "... notice days", "... soon days", each showing "file value N, in force N" |
| 3   | Open `/estate/reports/expiry?tab=all` in another tab                                            | The certificate `www.example.internal:443` is not flagged                                                                                   |
| 4   | Fill "Certificate notice days" with `100`; choose "Save windows"                                | "Saved. The next evaluation uses these windows."                                                                                            |
| 5   | Reload the report in the other tab                                                              | The certificate `www.example.internal:443` is flagged (about 69 days out)                                                                   |
| 6   | Choose "Clear overrides"                                                                        | The field is empty again                                                                                                                    |
| 7   | Reload the report                                                                               | The certificate is not flagged again                                                                                                        |
| 8   | Fill "Certificate soon days" with `40` (more than the notice days of 30); choose "Save windows" | A red message that the soon window cannot be longer than the notice window                                                                  |

**Reset:** "Clear overrides"
**Notes:**

---

### J14-S2 Audit export

| Use case  | Actor                  | Help note          | e2e today            | Automate |
| --------- | ---------------------- | ------------------ | -------------------- | -------- |
| UC-J14 S2 | Owner; Audit collector | export-audit-spans | audit-export.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/settings?open=audit-export`
**Setup:** none. The demo already has an export from the file (adapter `fake`, every 10 seconds), so the button reads "Edit", not "Set up audit export" (GAP-L5-11). To see "Set up audit export" start a deployment without `IP_AUDIT_EXPORT_FILE`.

| #   | Do                                                                                                                         | Expect                                                                                                                                           |
| --- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Read the section                                                                                                           | "Push", "Origin" (audit export file), "Adapter" `fake`, "Schedule" every 10 s, "Cursor", "Exported rows", "Last push", "Last error"              |
| 2   | Wait up to 90 seconds and reload                                                                                           | "Cursor" reads "entry #N"; "Last push" has a time                                                                                                |
| 3   | Choose "Edit"                                                                                                              | The form "Audit export" with "Adapter", "Service name", "Push every (seconds)", "Settle window (seconds)", "Rows per request", the box "Headers" |
| 4   | With adapter `otlp-http` read "Endpoint"                                                                                   | The placeholder `https://collector.example.internal:4318`                                                                                        |
| 5   | Choose "Add header"                                                                                                        | Fields "Header name", "Value from", "Variable name", "Text before"                                                                               |
| 6   | Fill "Header name" `Authorization`, "Value from" `variable`, "Variable name" `AUDIT_EXPORT_TOKEN`, "Text before" `Bearer ` | The text shows; there is no field for the token                                                                                                  |
| 7   | Choose "Cancel" (do not save: there is no collector in the demo)                                                           | The form closes                                                                                                                                  |
| 8   | Change "Push every (seconds)" to `20`; choose "Save audit export"                                                          | The section reads "every 20 s" and the origin shows "app"                                                                                        |

**Reset:** choose "Reset to file values" then "Reset settings" (row 8)
**Notes:** The header's variable is named, never its value (R4); the headers list shows "set" or "missing" per variable.

---

### J14-S3 Reset and turn off

| Use case  | Actor | Help note          | e2e today            | Automate |
| --------- | ----- | ------------------ | -------------------- | -------- |
| UC-J14 S3 | Owner | export-audit-spans | audit-export.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=audit-export`
**Setup:** change "Push every (seconds)" to `20` and save (J14-S2 row 8)

| #   | Do                                     | Expect                                                                             |
| --- | -------------------------------------- | ---------------------------------------------------------------------------------- |
| 1   | Choose "Reset to file values"          | A window "Reset audit export settings?"                                            |
| 2   | Choose "Reset settings"                | The section reads "every 10 s" again and the button "Reset to file values" is gone |
| 3   | Choose "Turn push off"                 | "Push" reads off; the row reads "Not set up." or off; the settings are kept        |
| 4   | Choose "Edit"                          | The fields still hold the settings; the box "Push is on" is off                    |
| 5   | Choose "Cancel"; choose "Turn push on" | "Push" is on again                                                                 |

**Reset:** "Turn push on"; if "Reset to file values" shows, choose it
**Notes:**

---

### J15-S1 Sandbox section

| Use case  | Actor                  | Help note      | e2e today | Automate |
| --------- | ---------------------- | -------------- | --------- | -------- |
| UC-J15 S1 | Owner; Sandbox; Reaper | sandbox-checks | none      | no       |

**Start:** a deployment with `IP_SANDBOX=fake` · signed in as Owner · at `/settings?open=sandbox`
**Setup:** the demo has sandboxes off (GAP-L5-12). Turn the fake adapter on: `mkdir -p /tmp/ip-demo && printf 'services:\n  app:\n    environment:\n      IP_SANDBOX: fake\n' > /tmp/ip-demo/sandbox.yaml && docker compose -f deploy/compose.demo.yaml -f /tmp/ip-demo/sandbox.yaml up -d app`

| #   | Do                                                      | Expect                                                                                                        |
| --- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 1   | Read the "Sandbox" line                                 | "fake, 0 open of 2"                                                                                           |
| 2   | Read the section                                        | "Adapter" `fake`, "Defaults" (cores, memory, disk, idle seconds), "Open" 0 of 2, "Last reap", "Check recipes" |
| 3   | Open a plan that changes a stack and wait for its check | The plan shows "Checked in a sandbox: passed" or "failed"                                                     |
| 4   | Reload the section                                      | A line under "Sandboxes" with the check's purpose, its id, "opened by ...", the limits, "closed (...)"        |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d app`
**Notes:** A sandbox lives only while a check runs, so an open one is hard to catch (J15-S2).

---

### J15-S2 Close

| Use case  | Actor | Help note      | e2e today | Automate |
| --------- | ----- | -------------- | --------- | -------- |
| UC-J15 S2 | Owner | sandbox-checks | none      | no       |

**Start:** a deployment with `IP_SANDBOX=fake` and one sandbox open · at `/settings?open=sandbox`
**Setup:** as J15-S1. The demo gives no way to hold a sandbox open (GAP-L5-12), so row 1 cannot be reached in the demo.

| #   | Do                           | Expect                                                                    |
| --- | ---------------------------- | ------------------------------------------------------------------------- |
| 1   | Find a line ending in "open" | It has a button "Close"                                                   |
| 2   | Choose "Close"               | The line reads "closed (...)" and the button is gone; "Open" drops by one |
| 3   | Read the Inbox               | No leftover item for it                                                   |

**Reset:** none
**Notes:** A sandbox that could not be closed shows "could not close: ..." and an Inbox leftover.

---

### J15-S3 Off

| Use case  | Actor | Help note      | e2e today | Automate |
| --------- | ----- | -------------- | --------- | -------- |
| UC-J15 S3 | Owner | sandbox-checks | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=sandbox`
**Setup:** none (`IP_SANDBOX` is unset in the demo)

| #   | Do                                 | Expect                                                                           |
| --- | ---------------------------------- | -------------------------------------------------------------------------------- |
| 1   | Read the "Sandbox" line            | "Off"                                                                            |
| 2   | Read the section                   | "Sandboxes are off. Set IP_SANDBOX to turn them on; see docs/sandbox/README.md." |
| 3   | Open any plan that changes a stack | No "Checked in a sandbox" line                                                   |

**Reset:** none
**Notes:**

---

### J16-S1 Logs

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-J16 S1 | Owner | settings  | none      | partly   |

**Start:** demo seed · signed in as Owner · at `/settings?open=logs`
**Setup:** none. To see the store fail: `curl -X POST localhost:9506/...` (the logs control port 9506 can make the store unreachable; endpoints are in `packages/logs-fake`).

| #   | Do                                                        | Expect                                                                                |
| --- | --------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| 1   | Read the "Logs" line                                      | "<store name>, read only."                                                            |
| 2   | Read the section                                          | "Store", "Adapter", "Query language", "Retention", "Last read"                        |
| 3   | Read the last paragraph                                   | "infra-plane only reads this store. Change it in the deployment file (docs/logs.md)." |
| 4   | Open `/estate/reports/logs`, then reload Settings         | "Last read" has a time                                                                |
| 5   | Make the store unreachable (control port 9506) and reload | A red message and the row mark "Needs attention"; restore the store afterwards        |

**Reset:** restore the store through the same control port
**Notes:** Row 5's exact endpoint was not read; check `packages/logs-fake/src/control.ts` before the run.

---

### J16-S2 Storage

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-J16 S2 | Owner | settings  | none      | partly   |

**Start:** demo seed · signed in as Owner · at `/settings?open=storage`
**Setup:** none. The demo has two fake storage instances and a mount probe (controls on 9504 and 9505).

| #   | Do                                                                  | Expect                                                                                   |
| --- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 1   | Read the "Storage" line                                             | "2 instances, 1 mount probe, all answering." with the mark "OK"                          |
| 2   | Read the list "Storage instances"                                   | One line per instance reading "Reachable, last report ... ago."                          |
| 3   | Choose "Details of <instance>"                                      | A window with "Adapter", "Last report", "Reachable", "Scan"                              |
| 4   | Read "Declared shares" and "Mount probes"                           | The shares and the probe with "Mounts" and "Remount"                                     |
| 5   | Make an instance unreachable (storage control port 9504) and reload | The line reads "Unreachable: ..." with the mark "Needs attention"; restore it afterwards |

**Reset:** restore the instance through the control port
**Notes:** Row 5's endpoint was not read; check `packages/storage-fake/src/control.ts` before the run. "Rescan" buttons exist; they only read.
