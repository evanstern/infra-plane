# Script: L. Household

UC-L01 ([../12-household.md](../12-household.md)). This file expects a fresh demo seed. Every test
runs as the Household member unless it says Owner. To play the Household member, run
`DEMO_USER=household@example.internal docker compose -f deploy/compose.demo.yaml up -d fake-issuer`
and sign in again (use a second browser profile so the Owner stays signed in). The demo marks three
services for the household: "The family shop" (with the seeded note "Slower than usual while the
nightly update runs."), "Web gateway" and "Network names". Gaps are in [gaps/lane-2.md](gaps/lane-2.md).

---

### L01-S1 Status page

| Use case  | Actor            | Help note                           | e2e today                | Automate |
| --------- | ---------------- | ----------------------------------- | ------------------------ | -------- |
| UC-L01 S1 | Household member | none (see docs/household-status.md) | household-status.spec.ts | yes      |

**Start:** demo seed · signed out · fresh browser profile
**Setup:** `DEMO_USER=household@example.internal docker compose -f deploy/compose.demo.yaml up -d fake-issuer`

| #   | Do                                              | Expect                                                                                                                     |
| --- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 1   | Open `http://localhost:8080/status` and sign in | The address stays `/status`; heading "Is everything working?"                                                              |
| 2   | Read the top of the page                        | The app name, "Signed in as Fake Household Member" and a "Sign out" button; no top bar, no "Estate" link                   |
| 3   | Count the rows                                  | Three: "Network names", "The family shop", "Web gateway"                                                                   |
| 4   | Read each row's state                           | One word with an icon: "Working", "Slow", "Not working" or "Unknown"                                                       |
| 5   | Read the "The family shop" row                  | Its description "Where the family orders things online." and the reason "Slower than usual while the nightly update runs." |
| 6   | Read the foot of the page                       | "Updated <time>"                                                                                                           |

**Reset:** none
**Notes:**

---

### L01-S2 A service breaks

| Use case  | Actor            | Help note                           | e2e today | Automate |
| --------- | ---------------- | ----------------------------------- | --------- | -------- |
| UC-L01 S2 | Household member | none (see docs/household-status.md) | none      | no       |

**Start:** L01-S1 done · at `/status`
**Setup:** none. GAP-L2-13: the demo has no control that takes the shop's check down (the health fake has a control, but the demo does not start it and publishes no port for it).

| #   | Do                                            | Expect                                                              |
| --- | --------------------------------------------- | ------------------------------------------------------------------- |
| 1   | Make the check on the shop's stack go down    | (not possible on the demo: GAP-L2-13)                               |
| 2   | Wait a minute; read the "The family shop" row | The state reads "Not working" and a line "since <time>" (GAP-L2-13) |

**Reset:** bring the check back up
**Notes:**

---

### L01-S3 Flapping

| Use case  | Actor            | Help note                           | e2e today | Automate |
| --------- | ---------------- | ----------------------------------- | --------- | -------- |
| UC-L01 S3 | Household member | none (see docs/household-status.md) | none      | no       |

**Start:** L01-S1 done · at `/status`
**Setup:** none. GAP-L2-14: same as GAP-L2-13; the demo's one flapping check is on the `metrics` stack, which no household service uses.

| #   | Do                             | Expect                                |
| --- | ------------------------------ | ------------------------------------- |
| 1   | Make the shop's check flap     | (not possible on the demo: GAP-L2-14) |
| 2   | Read the "The family shop" row | The state reads "Slow" (GAP-L2-14)    |

**Reset:** none
**Notes:**

---

### L01-S4 Silent or unwatched

| Use case  | Actor            | Help note                           | e2e today | Automate |
| --------- | ---------------- | ----------------------------------- | --------- | -------- |
| UC-L01 S4 | Household member | none (see docs/household-status.md) | none      | yes      |

**Start:** demo seed · signed in as Household member · at `/status`
**Setup:** none (no check is placed on the "Network names" service's stack)

| #   | Do                           | Expect                    |
| --- | ---------------------------- | ------------------------- |
| 1   | Read the "Network names" row | The state reads "Unknown" |
| 2   | Read the "Web gateway" row   | The state reads "Working" |

**Reset:** none
**Notes:**

---

### L01-S5 Reason from a note

| Use case  | Actor                   | Help note                           | e2e today                | Automate |
| --------- | ----------------------- | ----------------------------------- | ------------------------ | -------- |
| UC-L01 S5 | Household member; Owner | none (see docs/household-status.md) | household-status.spec.ts | partly   |

**Start:** demo seed · Owner in one profile · Household member in another · both at `/status` or the service page
**Setup:** Owner opens `/estate/services/dns`

| #   | Do                                                                                          | Expect                                                          |
| --- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| 1   | As Owner, fill "Note" in the "Status note" region with `Back by tonight`; choose "Set note" | "Shown to the household until you clear it."                    |
| 2   | As Household member, reload `/status`                                                       | The "Network names" row shows the reason "Back by tonight"      |
| 3   | As Owner, choose "Clear note"                                                               | "No note. The household page shows no reason for this service." |
| 4   | As Household member, reload `/status`                                                       | The "Network names" row has no reason line                      |

**Reset:** none (step 3 clears it)
**Notes:**

---

### L01-S6 Reason from an incident

| Use case  | Actor                   | Help note           | e2e today         | Automate |
| --------- | ----------------------- | ------------------- | ----------------- | -------- |
| UC-L01 S6 | Household member; Owner | declare-an-incident | incidents.spec.ts | partly   |

**Start:** demo seed · Owner in one profile · Household member in another
**Setup:** the "Web gateway" service has no note. As the monitor: `curl -s -o /dev/null -X POST localhost:8080/api/alerts/intake/demo -H "$DEMO_AUTH" -H 'Content-Type: application/json' -d '{"alerts":[{"id":"t-gw","name":"Gateway down","status":"firing","severity":"critical","entity":"stack:docker-example-01/proxy","summary":"The gateway does not answer"}]}'` and wait two minutes.

| #   | Do                                                                                 | Expect                                                              |
| --- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| 1   | As Owner, open `/inbox`, choose the item "Gateway down", choose "Declare incident" | The dialog "Declare incident" opens                                 |
| 2   | Fill "Title" with `The gateway is being fixed`; choose "Declare"                   | The incident page opens                                             |
| 3   | As Household member, reload `/status`                                              | The "Web gateway" row shows the reason "The gateway is being fixed" |
| 4   | As Owner, resolve the incident ("Resolve", "Resolution", "Resolve incident")       | The incident badge reads "resolved"                                 |
| 5   | As Household member, reload `/status`                                              | The "Web gateway" row has no reason line                            |

**Reset:** resolve the alert: `curl -s -o /dev/null -X POST localhost:8080/api/alerts/intake/demo -H "$DEMO_AUTH" -H 'Content-Type: application/json' -d '{"alerts":[{"id":"t-gw","name":"Gateway down","status":"resolved","severity":"critical","entity":"stack:docker-example-01/proxy"}]}'`
**Notes:** The incident reaches the service through the stack the alert named. If the reason does not show, write down the incident's entities (Evidence tab, "Change what belongs to this incident").

---

### L01-S7 Nothing else

| Use case  | Actor            | Help note                           | e2e today                | Automate |
| --------- | ---------------- | ----------------------------------- | ------------------------ | -------- |
| UC-L01 S7 | Household member | none (see docs/household-status.md) | household-status.spec.ts | yes      |

**Start:** demo seed · signed in as Household member · at `/status`
**Setup:** none

| #   | Do                                                                   | Expect                                                                         |
| --- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 1   | Go to `/estate`                                                      | The address returns to `/status`                                               |
| 2   | Go to `/inbox`, then `/settings`                                     | Each returns to `/status`                                                      |
| 3   | Open `/api/inventory`                                                | A refusal (status 403)                                                         |
| 4   | Open `/api/inbox`, `/api/services`, `/api/authz`                     | Each is refused (403)                                                          |
| 5   | Open `/api/household/status`                                         | JSON that is pretty-printed or not, with no host, address, VM id or stack name |
| 6   | Search the `/status` page text for `docker-example`, `vm:`, `stack:` | No match                                                                       |

**Reset:** none
**Notes:**

---

### L01-S8 Narrow screen

| Use case  | Actor            | Help note                           | e2e today | Automate |
| --------- | ---------------- | ----------------------------------- | --------- | -------- |
| UC-L01 S8 | Household member | none (see docs/household-status.md) | none      | no       |

**Start:** demo seed · signed in as Household member · at `/status`
**Setup:** none

| #   | Do                          | Expect                                                                   |
| --- | --------------------------- | ------------------------------------------------------------------------ |
| 1   | Narrow the window to 390 px | Each row stacks its name above the state word; nothing is cut off        |
| 2   | Read the rows               | The reason and description lines wrap; the page does not scroll sideways |
| 3   | Choose "Sign out"           | The Sign in card shows                                                   |

**Reset:** widen the window; `docker compose -f deploy/compose.demo.yaml up -d fake-issuer` and sign in as Owner
**Notes:** "Is this readable?" is a human judgement. Write it down.
