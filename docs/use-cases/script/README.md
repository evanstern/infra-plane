# Manual test script

One test per scene of every use case in `docs/use-cases/`. Run it on the demo stack, alone or with
an AI session beside you, one area file at a time. The same tests later become the Playwright
suite, so each one is written as a starting state, single actions and one expectation per action.

## Before a session

1. Start the demo from a clean seed:

   ```sh
   docker compose -f deploy/compose.demo.yaml down -v
   docker compose -f deploy/compose.demo.yaml up -d --build --wait
   ```

2. Open `http://localhost:8080` in a fresh browser profile. You are the demo **Owner**
   (`operator@example.internal`).
3. Set the demo monitor's header once per shell. The token is the demo sender's public token
   (`docs/alerts.md`, "The demo"); it is not a secret, but keeping it in a variable keeps it out of
   every command:

   ```sh
   export DEMO_AUTH='Authorization: Bearer demo-token'
   ```

4. Create a results file for the session: copy [RESULTS-TEMPLATE.md](RESULTS-TEMPLATE.md) to
   `results/<yyyy-mm-dd>-<area>.md` (results stay out of git unless the owner asks to keep them).

### Playing another person

The demo issuer signs in whoever `DEMO_USER` names. Switch, then sign out and in again:

| Actor            | Command                                                                                             |
| ---------------- | --------------------------------------------------------------------------------------------------- |
| Owner            | `docker compose -f deploy/compose.demo.yaml up -d fake-issuer` (default)                            |
| Viewer           | `DEMO_USER=viewer@example.internal docker compose -f deploy/compose.demo.yaml up -d fake-issuer`    |
| Scoped operator  | `DEMO_USER=media@example.internal docker compose -f deploy/compose.demo.yaml up -d fake-issuer`     |
| Household member | `DEMO_USER=household@example.internal docker compose -f deploy/compose.demo.yaml up -d fake-issuer` |
| No binding       | `DEMO_USER=outsider@example.internal docker compose -f deploy/compose.demo.yaml up -d fake-issuer`  |

Switch back to the Owner at the end of any test that changes person.

### Making the world change (control ports)

Fakes have control ports on `127.0.0.1`. A test's **Setup** names the exact command. The common
ones:

| What                              | Command                                                                    |
| --------------------------------- | -------------------------------------------------------------------------- |
| Stop or start a VM out of band    | `pnpm demo:fake stop demo-web` / `pnpm demo:fake start demo-web`           |
| Ask the scripted knowledge source | `pnpm demo:qa ...` (see `scripts/demo-qa.mjs`)                             |
| Act as an agent over MCP          | `pnpm demo:mcp ...` (see `scripts/demo-mcp.mjs`)                           |
| Break the audit chain             | `pnpm demo:tamper`                                                         |
| Lapse or ping the heartbeat       | `curl -X POST localhost:9503/heartbeats/demo-heartbeat/lapse` (or `/ping`) |
| Drop or restore learned baseline  | `curl -X POST localhost:9512/history/vm:9002/drop` (or `/restore`)         |
| Send an alert as the monitor      | `curl -X POST localhost:8080/api/alerts/intake/demo -H "$DEMO_AUTH" ...`   |

The other ports: runtime 9502, logs 9506, storage 9504, mounts 9505, forge merge 9510,
discovery 9511, expiry 9507, MCP upstream 9508, knowledge source 9501. Their endpoints are in the
package named in the compose file's comment.

## How a test is written

```markdown
### B03-S1 Snooze an item

| Use case  | Actor | Help note                       | e2e today     | Automate |
| --------- | ----- | ------------------------------- | ------------- | -------- |
| UC-B03 S1 | Owner | snooze-or-dismiss-an-inbox-item | inbox.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** none

| #   | Do                                    | Expect                                  |
| --- | ------------------------------------- | --------------------------------------- |
| 1   | Choose the item "demo-db: backup ..." | Evidence opens beside the list          |
| 2   | Choose "Snooze"                       | "Snooze until" and "Reason" fields show |
| ... | ...                                   | ...                                     |

**Reset:** "Snoozed and dismissed" > "Undo" on the item
**Notes:**
```

- **Id** is the scene's id: `B03-S1` is UC-B03, scene S1.
- **Automate**: `yes` (Playwright can do every step), `partly` (one step needs a control port or a
  second browser, which a test fixture can do), `no` (needs real infrastructure or a human
  judgement, such as "is this readable?").
- **Do** is one action a person takes, with the exact label on screen in quotes.
- **Expect** is something you can see. Exact text in quotes; otherwise describe it plainly.
- **Reset** returns the demo to the state the next test expects. A test with no Reset leaves the
  world unchanged. When a reset is impossible, the test says "Reset: restart the demo" and is
  placed last in its file.
- **Notes** is where the walk-through's thoughts go: what felt wrong, what to change, questions.
- A **Prod** test runs on production, read-only unless the owner approves the write first.

## Order

Area files run in this order, because later areas reuse state the earlier ones explain:
A, B, C, D, E, F, G, H, I, J, K, L, M. Inside a file, tests run top to bottom.

## Files

| File                                                             | Area                                                                          |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| [01-access-and-shell.md](01-access-and-shell.md)                 | A. Access and shell                                                           |
| [02-inbox.md](02-inbox.md)                                       | B. Inbox                                                                      |
| [03-estate.md](03-estate.md)                                     | C. Estate                                                                     |
| [04-plans.md](04-plans.md)                                       | D. Plans                                                                      |
| [05-reports-backups.md](05-reports-backups.md)                   | E. Reports, backups and drills                                                |
| [06-assistant.md](06-assistant.md)                               | F. Assistant                                                                  |
| [07-automation.md](07-automation.md)                             | G. Automation                                                                 |
| [08-incidents-timeline-audit.md](08-incidents-timeline-audit.md) | H. Incidents, Timeline, Audit, Secrets                                        |
| [09-alerts.md](09-alerts.md)                                     | I. Alerts                                                                     |
| [10-settings.md](10-settings.md)                                 | J. Settings                                                                   |
| [11-agents-and-gateway.md](11-agents-and-gateway.md)             | K. Agents and the gateway                                                     |
| [12-household.md](12-household.md)                               | L. Household                                                                  |
| [13-deploy-and-adopt.md](13-deploy-and-adopt.md)                 | M. Deploy and adopt                                                           |
| [GAPS.md](GAPS.md)                                               | Where the app or the demo does not do what a use case says; detail in `gaps/` |

## Gaps

A use case says what should happen. Where the code does something else, or does not have the
feature, the test is still written, marked `GAP-<n>` beside the step, and the gap is listed in
[GAPS.md](GAPS.md) with the evidence. The walk-through decides each gap: fix the app, change the
use case, or drop the scene.

## Live tests

Real-host runs of the sandbox adapters, the memory miner, production memory and the other items of
live tests 54 to 64 stay in the live test plan. The tests here exercise the same features on the
demo stack only.
