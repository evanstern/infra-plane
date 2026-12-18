# Script: A. Access and shell

Signing in, roles, the shell and the command bar. The file expects a clean demo seed and a fresh
browser profile. Most tests in this file start **signed out** or as the **Owner** at `/inbox`; each
test names its own start. Tests that change person (viewer, scoped operator, household member, no
binding) switch back to the Owner in their Reset, so the next test finds the Owner default. The
Owner is `operator@example.internal`; the demo issuer signs in at once with no form.

Switch person with the commands in [README.md](README.md). One extra demo person exists for A01-S3:
`outsider@example.internal` (no binding). Command:
`DEMO_USER=outsider@example.internal docker compose -f deploy/compose.demo.yaml up -d fake-issuer`.

### A01-S1 Sign in from the front door

| Use case  | Actor                          | Help note | e2e today                         | Automate |
| --------- | ------------------------------ | --------- | --------------------------------- | -------- |
| UC-A01 S1 | Signed-out visitor, then Owner | overview  | signed-out.spec.ts, shell.spec.ts | partly   |

**Start:** demo seed · fresh browser profile (no cookies) · browser open on a blank tab
**Setup:** none

| #   | Do                                                                                  | Expect                                                                                                                                                            |
| --- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Open `http://localhost:8080/` with dev tools Network open                           | The Sign in card shows: the wordmark and "Sign in to manage your infrastructure." No estate names, counts or ids. The main document answers status 401 (GAP-L1-1) |
| 2   | Look at the whole page                                                              | Nothing about the estate: no tree, no counts, no VM names                                                                                                         |
| 3   | Choose the "Sign in" button                                                         | The browser goes to the demo issuer and straight back (no form)                                                                                                   |
| 4   | Read the address bar                                                                | The address is `/inbox` and the heading is "Inbox"                                                                                                                |
| 5   | Choose the account menu in the top bar (button named "Account menu, Fake Operator") | The menu opens and the button's name carries the signed-in name "Fake Operator"                                                                                   |

**Reset:** none (the Owner session stays for the next test)
**Notes:** The page body is the Sign in card, rendered by the root route when no one is signed in.

### A01-S2 Deep link survives sign-in

| Use case  | Actor                          | Help note | e2e today          | Automate |
| --------- | ------------------------------ | --------- | ------------------ | -------- |
| UC-A01 S2 | Signed-out visitor, then Owner | overview  | signed-out.spec.ts | yes      |

**Start:** demo seed · signed out (fresh browser profile)
**Setup:** none

| #   | Do                                                   | Expect                                                             |
| --- | ---------------------------------------------------- | ------------------------------------------------------------------ |
| 1   | Open `http://localhost:8080/estate/vms/9001/backups` | The Sign in card shows and no estate data                          |
| 2   | Choose "Sign in"                                     | The browser goes through the demo issuer and back                  |
| 3   | Read the address bar                                 | The address is `/estate/vms/9001/backups`, not `/inbox` (GAP-L1-2) |
| 4   | Look at the tab row                                  | The "Backups" tab is marked current on the page for "demo-web"     |

**Reset:** none
**Notes:** The "Sign in" button links to `/auth/sign-in` with no `returnTo`. The sign-in route does
accept `?returnTo=`, so opening `/auth/sign-in?returnTo=/estate/vms/9001/backups` by hand does land on the
deep page. Try that as step 2b to separate the two causes.

### A01-S3 No binding (failure)

| Use case  | Actor                  | Help note | e2e today | Automate |
| --------- | ---------------------- | --------- | --------- | -------- |
| UC-A01 S3 | Person with no binding | (none)    | (none)    | partly   |

**Start:** demo seed · signed out
**Setup:** `DEMO_USER=outsider@example.internal docker compose -f deploy/compose.demo.yaml up -d fake-issuer`

| #   | Do                                                                        | Expect                                                                               |
| --- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 1   | Open `http://localhost:8080/` and choose "Sign in"                        | The browser comes back to a plain page, not the Inbox                                |
| 2   | Read the page heading                                                     | "Sign-in refused" (GAP-L1-3: the use case says a page that says they have no access) |
| 3   | Read the page text                                                        | "Your account is not an infra-plane operator." and a link "Back to infra-plane"      |
| 4   | Look for any estate data                                                  | None: no VM names, counts or ids                                                     |
| 5   | Choose "Back to infra-plane"                                              | The Sign in card shows again (no session was made)                                   |
| 6   | Sign in as Owner: run the Reset below, then open `/` and choose "Sign in" | The Inbox shows                                                                      |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d fake-issuer` (back to the Owner default)
**Notes:** The refusal is status 403 and is audited as tool `sign_in`, outcome "refused". Check the
row on `/audit` after step 6.

### A01-S4 Household member lands on the status page

| Use case  | Actor            | Help note | e2e today                | Automate |
| --------- | ---------------- | --------- | ------------------------ | -------- |
| UC-A01 S4 | Household member | (none)    | household-status.spec.ts | partly   |

**Start:** demo seed · signed out
**Setup:** `DEMO_USER=household@example.internal docker compose -f deploy/compose.demo.yaml up -d fake-issuer`

| #   | Do                                                 | Expect                                                                                                      |
| --- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 1   | Open `http://localhost:8080/` and choose "Sign in" | The address becomes `/status`                                                                               |
| 2   | Look at the page                                   | The household status page with its own minimal shell: no top bar links, no estate tree, no Assistant button |
| 3   | Open `http://localhost:8080/inbox` by hand         | The browser is sent back to `/status`                                                                       |
| 4   | Open `http://localhost:8080/estate` by hand        | The browser is sent back to `/status`                                                                       |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d fake-issuer`, then sign out and sign in as Owner
**Notes:** UC-L01 holds the status page's own checks.

### A02-S1 Sign out

| Use case  | Actor | Help note | e2e today     | Automate |
| --------- | ----- | --------- | ------------- | -------- |
| UC-A02 S1 | Owner | (none)    | shell.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** none

| #   | Do                                                            | Expect                                                                                         |
| --- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 1   | Choose the "Account menu, Fake Operator" button               | A menu opens with "Audit", "Secrets", "Household status", "Settings", "Sign out"               |
| 2   | Choose "Sign out" with a mouse click                          | The page leaves for the issuer's sign-out address                                              |
| 3   | Read the page                                                 | The plain text "signed out" (demo issuer). The use case says the Sign in card shows (GAP-L1-4) |
| 4   | Open `http://localhost:8080/api/authz/me`                     | Status 401                                                                                     |
| 5   | Use the browser Back button until you leave the sign-out page | No estate page shows; the Sign in card shows or the page asks to sign in                       |

**Reset:** Open `/` and choose "Sign in" (Owner is back)
**Notes:** On real infrastructure the identity provider decides where sign-out lands. Note what yours does.

### A02-S2 Session expired

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-A02 S2 | Owner | (none)    | (none)    | partly   |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9001`
**Setup:** In dev tools, delete the session cookie of `localhost` (the cookie set by the app, not the issuer's). This stands in for a lapsed session.

| #   | Do                                   | Expect                                                                           |
| --- | ------------------------------------ | -------------------------------------------------------------------------------- |
| 1   | Choose the "Backups" tab on the page | The page shows the Sign in card (the next read answered 401)                     |
| 2   | Choose "Sign in"                     | The browser goes through the issuer and back                                     |
| 3   | Read the address bar                 | The address is `/estate/vms/9001/backups`, the page the person was on (GAP-L1-2) |

**Reset:** none (Owner session is back)
**Notes:** Same cause as A01-S2: the card's link has no `returnTo`, so the Inbox is where it lands.

### A03-S1 Owner sees everything

| Use case  | Actor | Help note | e2e today             | Automate |
| --------- | ----- | --------- | --------------------- | -------- |
| UC-A03 S1 | Owner | settings  | authorization.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate`
**Setup:** none

| #   | Do                                                                    | Expect                                                                                                              |
| --- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 1   | Read the Estate tree (the "Estate" tree on the left, at 1440 px wide) | It lists "node-a" and "node-b" and the VMs "demo-web", "demo-db", "demo-ci", "demo-off"                             |
| 2   | Look further down the tree                                            | The stacks "shop", "proxy", "scratch-tool", "metrics" and the services "shop", "proxy", "dns", "scratch", "db" show |
| 3   | Open the account menu and choose "Settings"                           | The page "Settings" opens                                                                                           |
| 4   | Read the tab list named "Settings groups"                             | Five tabs: "General", "Access", "Sources", "Assistant", "Alerts and audit"                                          |
| 5   | Open `/api/authz/me`                                                  | JSON with `"settings": true` and `"engine": "cedar"`                                                                |

**Reset:** none
**Notes:** Tree wording for services and stacks may group them; record what the tree really shows.

### A03-S2 Viewer reads, cannot act

| Use case  | Actor  | Help note | e2e today             | Automate |
| --------- | ------ | --------- | --------------------- | -------- |
| UC-A03 S2 | Viewer | settings  | authorization.spec.ts | partly   |

**Start:** demo seed · signed in as Viewer · at `/estate`
**Setup:** `DEMO_USER=viewer@example.internal docker compose -f deploy/compose.demo.yaml up -d fake-issuer`, then sign out and sign in

| #   | Do                                                                                       | Expect                                                                                                                      |
| --- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 1   | Open `/estate/vms/9001`                                                                  | The page for "demo-web" shows                                                                                               |
| 2   | Look for the "Actions for demo-web" menu and plan buttons                                | They are absent, or disabled with a reason (GAP-L1-5: the page does not read the role)                                      |
| 3   | Open `/estate/vms/9003/snapshots`, fill "Name" with `viewer-try`, choose "Take snapshot" | A refusal shows in words (an alert) and no plan is made; the address stays on the snapshots tab                             |
| 4   | Open the account menu                                                                    | The entries are "Audit", "Secrets", "Household status", "Sign out"; no "Settings"                                           |
| 5   | Open `/settings`                                                                         | "Appearance" shows, then the sentence "The other settings are managed by owners. Ask an owner if something needs changing." |
| 6   | Open `/plans` and open any plan in the list                                              | No "Approve" button is offered to the viewer (GAP-L1-5 if one shows)                                                        |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d fake-issuer`, then sign out and sign in as Owner
**Notes:** If the demo has no plan to open in step 6, take a snapshot as Owner first and delete the
note; or skip and record "no plan to open".

### A03-S3 Scoped operator sees their scope only

| Use case  | Actor           | Help note | e2e today             | Automate |
| --------- | --------------- | --------- | --------------------- | -------- |
| UC-A03 S3 | Scoped operator | settings  | authorization.spec.ts | partly   |

**Start:** demo seed · signed in as Scoped operator · at `/estate`
**Setup:** `DEMO_USER=media@example.internal docker compose -f deploy/compose.demo.yaml up -d fake-issuer`, then sign out and sign in

| #   | Do                                                                 | Expect                                                                          |
| --- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| 1   | Read the Estate tree                                               | The stack "shop" shows; the stacks "proxy", "scratch-tool" and "metrics" do not |
| 2   | Look for VM "demo-ci" in the tree                                  | It is not listed                                                                |
| 3   | Open `/api/runtime/hosts`                                          | JSON lists only the stack "shop" on "docker-example-01"                         |
| 4   | Open `/inbox`                                                      | Only items about what the scope covers; none about "demo-db" or "demo-ci"       |
| 5   | Open `/timeline`                                                   | No rows about other stacks or VMs outside the scope                             |
| 6   | Open `/api/authz/me`                                               | `"canChange": true` and `"settings": false`                                     |
| 7   | Open the "shop" stack page and choose a container's restart action | A plan is made through the plan page (do not approve; see D area)               |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d fake-issuer`, then sign out and sign in as Owner. If a plan was made in step 7, reject it as Owner on `/plans`.
**Notes:** The use case also lists search. The command bar search covers it: type `demo-ci` in the command bar and expect no match for the entity.

### A03-S4 Scoped operator refused out of scope

| Use case  | Actor           | Help note | e2e today             | Automate |
| --------- | --------------- | --------- | --------------------- | -------- |
| UC-A03 S4 | Scoped operator | (none)    | authorization.spec.ts | partly   |

**Start:** demo seed · signed in as Scoped operator · at `/estate`
**Setup:** `DEMO_USER=media@example.internal docker compose -f deploy/compose.demo.yaml up -d fake-issuer`, then sign out and sign in

| #   | Do                                                         | Expect                                                                                         |
| --- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 1   | Open `/estate/stacks/docker-example-01%2Fproxy` by address | The page refuses and names no details of the stack (GAP-L1-6: no dedicated refusal page found) |
| 2   | Read the page                                              | No container names, no image names, no counts                                                  |
| 3   | Open `/api/vms/9003`                                       | Status 403                                                                                     |
| 4   | Open `/estate/vms/9003/snapshots`                          | The button "Take snapshot" is not offered                                                      |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d fake-issuer`, then sign out and sign in as Owner
**Notes:** Open `/audit` as Owner after: a row `authz.denied` should be there for the refusals.

### A03-S5 Second-person rule

| Use case  | Actor            | Help note                  | e2e today | Automate |
| --------- | ---------------- | -------------------------- | --------- | -------- |
| UC-A03 S5 | Owner (operator) | approve-a-destructive-plan | (none)    | no       |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9003/snapshots`
**Setup:** Take a snapshot first so a rollback can be planned: fill "Name" with `rule-test`, choose "Take snapshot", then on the plan page choose "Approve and run" and wait for "Plan status: applied". Return to `/estate/vms/9003/snapshots`.

| #   | Do                                                                                                                                                                               | Expect                                                                                                                                                                     |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | In "Snapshots" choose "Roll back to rule-test"                                                                                                                                   | The plan page opens for a rollback (destructive)                                                                                                                           |
| 2   | Read the page                                                                                                                                                                    | The sentence "You are the only approver for this plan; your approval is recorded as a self-approval." shows                                                                |
| 3   | Acknowledge the loss as the page asks, then choose "Approve rollback"                                                                                                            | The plan is approved. The page says "Approved by the person who proposed it, as a self-approval: no other approver existed." (GAP-L1-7: wording differs from the use case) |
| 4   | Second branch (needs a second operator): add a second operator binding to `deploy/demo/authz-bindings.json`, restart the app, propose a destructive plan, try "Approve rollback" | Own approval refused with the reason. Not available on the stock demo (GAP-L1-7)                                                                                           |

**Reset:** Choose "Reject" on the pending plans if any remain, or let them lapse. The snapshot `rule-test` stays on "demo-ci"; delete it with a plan if a later test needs a clean VM. Restore any edit to `authz-bindings.json` and restart.
**Notes:** On the stock demo the owner is one person, so only the self-approval branch can run.

### A04-S1 Top bar and Estate tree

| Use case  | Actor | Help note | e2e today     | Automate |
| --------- | ----- | --------- | ------------- | -------- |
| UC-A04 S1 | Owner | overview  | shell.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · browser window 1440 px wide · at `/estate/vms/9001`
**Setup:** none

| #   | Do                               | Expect                                                                                                           |
| --- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| 1   | Press Tab once, then Enter       | "Skip to content" shows first and focus moves to the main region                                                 |
| 2   | Read the navigation named "Main" | Links "Inbox", "Estate", "Plans", "Timeline", "Automation"; "Estate" is current                                  |
| 3   | Look right of the links          | The "Assistant" button, a theme button and the account menu                                                      |
| 4   | Open the account menu            | "Audit", "Secrets", "Household status", "Settings", "Sign out" (GAP-L1-8: the use case omits "Household status") |
| 5   | Press Escape                     | The menu closes                                                                                                  |
| 6   | Read the "Estate" tree           | "demo-web" is marked as the current page                                                                         |
| 7   | Choose "demo-db" in the tree     | The address becomes `/estate/vms/9002`; the tree is still open and "demo-db" is marked current                   |

**Reset:** none

### A04-S2 Narrow screen

| Use case  | Actor | Help note | e2e today     | Automate |
| --------- | ----- | --------- | ------------- | -------- |
| UC-A04 S2 | Owner | overview  | shell.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · browser window 390 px wide · at `/estate/vms/9001`
**Setup:** none

| #   | Do                                                | Expect                                                                  |
| --- | ------------------------------------------------- | ----------------------------------------------------------------------- |
| 1   | Look at the bottom of the screen                  | A tab bar named "Sections" with "Estate" marked current                 |
| 2   | Look for the estate tree                          | No tree column; a "Tree" button shows                                   |
| 3   | Choose "Tree"                                     | A dialog named "Estate" opens                                           |
| 4   | Choose "demo-db" in the dialog                    | The address becomes `/estate/vms/9002` and the dialog closes            |
| 5   | Look at the tab row                               | One button "Section: Overview" replaces the tab row                     |
| 6   | Choose "Section: Overview" and choose "Snapshots" | The address ends `/snapshots` and the button reads "Section: Snapshots" |
| 7   | Open `/inbox`, choose an item                     | The evidence replaces the list; "Back to the list" shows                |

**Reset:** Set the window back to a wide size
**Notes:** Between 1000 and 1279 px the links collapse into one menu button (also check once).

### A04-S3 Theme

| Use case  | Actor | Help note | e2e today       | Automate |
| --------- | ----- | --------- | --------------- | -------- |
| UC-A04 S3 | Owner | settings  | gallery.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/settings`
**Setup:** none

| #   | Do                                                      | Expect                                                                                      |
| --- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| 1   | Choose the "General" tab, open the "Appearance" section | A "Theme" group shows with radios "System", "Light", "Dark"                                 |
| 2   | Choose "Dark"                                           | The app turns dark at once                                                                  |
| 3   | Choose "Light"                                          | The app turns light at once                                                                 |
| 4   | Choose "System"                                         | The app follows the operating system; the note "System follows the operating system." shows |
| 5   | Choose "Dark", then reload the page                     | The page loads dark with no flash of light; "Dark" is still chosen                          |
| 6   | Press the theme button in the top bar                   | The theme cycles to the next of the three values                                            |

**Reset:** Choose "System" in "Theme"
**Notes:** The theme is kept in a cookie and in browser storage; record whether another browser profile keeps it (it should not).

### A04-S4 Old addresses

| Use case  | Actor | Help note | e2e today     | Automate |
| --------- | ----- | --------- | ------------- | -------- |
| UC-A04 S4 | Owner | (none)    | shell.spec.ts | yes      |

**Start:** demo seed · signed in as Owner
**Setup:** none

| #   | Do                                                          | Expect                                                   |
| --- | ----------------------------------------------------------- | -------------------------------------------------------- |
| 1   | Open `/vms/9001`                                            | The address becomes `/estate/vms/9001`                   |
| 2   | Open `/vms/9001?from=bookmark`                              | The address becomes `/estate/vms/9001?from=bookmark`     |
| 3   | Open `/backups`                                             | The address becomes `/estate/reports/backups`            |
| 4   | Open `/backups/vm%3A9001`                                   | The address becomes `/estate/vms/9001/backups`           |
| 5   | Open `/backups/service%3Adb`                                | The address becomes `/estate/reports/backups/service:db` |
| 6   | In dev tools Network, read the status of the first redirect | 301 (the `/` address is a 302 to `/inbox`)               |

**Reset:** none

### A05-S1 Go to an entity

| Use case  | Actor | Help note   | e2e today           | Automate |
| --------- | ----- | ----------- | ------------------- | -------- |
| UC-A05 S1 | Owner | command-bar | command-bar.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox` · window 1440 px wide
**Setup:** none

| #   | Do                            | Expect                                                                      |
| --- | ----------------------------- | --------------------------------------------------------------------------- |
| 1   | Press Ctrl+K (Cmd+K on a Mac) | A dialog "Go to, run or ask" opens; the field "Go to, run or ask" has focus |
| 2   | Type `demo-db`                | Under "Go to" the first result is "demo-db" with the detail "VM"            |
| 3   | Press Enter                   | The address becomes `/estate/vms/9002`; the dialog closes                   |
| 4   | Repeat with `jump to vm-9001` | The first result is "demo-web"; Enter opens `/estate/vms/9001`              |

**Reset:** none

### A05-S2 Open a report

| Use case  | Actor | Help note   | e2e today | Automate |
| --------- | ----- | ----------- | --------- | -------- |
| UC-A05 S2 | Owner | command-bar | (none)    | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** none

| #   | Do                          | Expect                                                                           |
| --- | --------------------------- | -------------------------------------------------------------------------------- |
| 1   | Press Ctrl+K                | The bar opens                                                                    |
| 2   | Type `backups`              | A group "Reports" lists "Backups"                                                |
| 3   | Press Enter on "Backups"    | The address becomes `/estate/reports/backups`                                    |
| 4   | Press Ctrl+K, type `expiry` | "Reports" lists "Expiry" (the built reports are Backups, Drift, Hygiene, Expiry) |

**Reset:** none

### A05-S3 Run

| Use case  | Actor | Help note   | e2e today           | Automate |
| --------- | ----- | ----------- | ------------------- | -------- |
| UC-A05 S3 | Owner | command-bar | command-bar.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9001`
**Setup:** none

| #   | Do                                | Expect                                                                                                                                                |
| --- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Press Ctrl+K                      | A chip "Scope: demo-web. Remove" shows in the bar                                                                                                     |
| 2   | Type `check demo-web`             | A "Run" group offers a check (GAP-L1-9: no "check" command exists; the commands are "Start", "Shut down", "Reboot", "Back up now", "Take a snapshot") |
| 3   | Clear the field and type `reboot` | A "Run" result "Reboot" shows with the tag "makes a plan"                                                                                             |
| 4   | Press Enter                       | The address becomes `/estate/vms/9001?run=reboot`                                                                                                     |
| 5   | Read the page                     | The line "Plan a reboot of demo-web?" shows and the button "Actions for demo-web" has focus                                                           |
| 6   | Open `/plans`                     | No new plan was made by the bar                                                                                                                       |

**Reset:** none
**Notes:** "Run" rows show only on an entity page (the scope). On `/inbox` the same words give no "Run" group.

### A05-S4 Ask

| Use case  | Actor            | Help note   | e2e today           | Automate |
| --------- | ---------------- | ----------- | ------------------- | -------- |
| UC-A05 S4 | Owner; Assistant | command-bar | command-bar.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate`
**Setup:** none

| #   | Do                                               | Expect                                                                              |
| --- | ------------------------------------------------ | ----------------------------------------------------------------------------------- |
| 1   | Press Ctrl+K and type `which VMs run on node-a?` | An "Ask" row "Ask: which VMs run on node-a?" shows                                  |
| 2   | Choose the "Ask" row                             | The bar closes and the panel named "Assistant" opens                                |
| 3   | Read the first turn in the panel                 | It shows the question                                                               |
| 4   | Wait up to 40 seconds                            | The turn finishes and the answer names "demo-web" and "demo-db" with citation chips |

**Reset:** Close the panel. The conversation stays in `/conversations`.

### A05-S5 Keyboard only

| Use case  | Actor | Help note   | e2e today           | Automate |
| --------- | ----- | ----------- | ------------------- | -------- |
| UC-A05 S5 | Owner | command-bar | command-bar.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** none

| #   | Do                                                     | Expect                                                             |
| --- | ------------------------------------------------------ | ------------------------------------------------------------------ |
| 1   | Tab to the button "Go to, run or ask" and press Ctrl+K | The bar opens with focus in the field                              |
| 2   | Type `demo`                                            | Several results show; the first is active                          |
| 3   | Press the Down key twice                               | The active result moves down two rows                              |
| 4   | Press the Up key once                                  | The active result moves up one row                                 |
| 5   | Press Enter                                            | The active result opens                                            |
| 6   | Press Ctrl+K again, then Escape                        | The bar closes and focus returns to the "Go to, run or ask" button |

**Reset:** none

### A06-S1 Ask how

| Use case  | Actor            | Help note             | e2e today                 | Automate |
| --------- | ---------------- | --------------------- | ------------------------- | -------- |
| UC-A06 S1 | Owner; Assistant | citations-and-sources | qa.spec.ts, wikis.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/ask`
**Setup:** none

| #   | Do                                                                      | Expect                                                                   |
| --- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| 1   | Fill "Ask a question" with `how do I take a snapshot?` and choose "Ask" | An answer starts                                                         |
| 2   | Wait for the turn to finish                                             | The answer has two sentences with citation chips                         |
| 3   | Read the second sentence                                                | It names the page where it is done: `/estate/vms/:vmid/:tab`             |
| 4   | Hover a citation chip                                                   | The card names the source "App docs" and a version (the release version) |
| 5   | Read the "Sources" line                                                 | It lists "app-docs" shown as "App docs"                                  |

**Reset:** none
**Notes:** The demo model answers from the first help note it finds; wording is scripted.

### A06-S2 Design gallery

| Use case  | Actor | Help note | e2e today       | Automate |
| --------- | ----- | --------- | --------------- | -------- |
| UC-A06 S2 | Owner | (none)    | gallery.spec.ts | yes      |

**Start:** demo seed · signed in as Owner
**Setup:** none

| #   | Do                                                              | Expect                                    |
| --- | --------------------------------------------------------------- | ----------------------------------------- |
| 1   | Open `/design`                                                  | The heading "Design system: Signal" shows |
| 2   | Scroll the page                                                 | Components show with their states         |
| 3   | Switch the theme to "Dark" in Settings and open `/design` again | The gallery shows in the dark theme       |

**Reset:** Set "Theme" back to "System" in Settings
