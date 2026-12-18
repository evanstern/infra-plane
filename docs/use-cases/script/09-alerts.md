# Script: I. Alerts

Use cases UC-I01 to UC-I03 ([../09-alerts.md](../09-alerts.md)). This file expects a fresh demo
seed, signed in as the demo Owner, with the Inbox free of alert items and no incident open. Alerts
come from the demo sender `demo` (token `demo-token`); the fake notifier is `demo-push`. Count the
pushes with `curl -s localhost:9503/notifiers/demo-push` (the answer holds `"sent": N`). Every test
leaves the alerts resolved and the heartbeat pinged. Gaps are in [gaps/lane-2.md](gaps/lane-2.md).

Shell shorthand used in the Setup lines (set it once in your shell):

```sh
AUTH='Authorization: Bearer demo-token'
URL=localhost:8080/api/alerts/intake/demo
```

---

### I01-S1 Firing alert

| Use case  | Actor          | Help note                 | e2e today      | Automate |
| --------- | -------------- | ------------------------- | -------------- | -------- |
| UC-I01 S1 | Monitor; Owner | none (see docs/alerts.md) | alerts.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** note the push count: `curl -s localhost:9503/notifiers/demo-push` (call it N). Then
`curl -s -o /dev/null -w '%{http_code}\n' -X POST $URL -H "$AUTH" -H 'Content-Type: application/json' -d '{"alerts":[{"id":"t-disk","name":"Disk almost full","status":"firing","severity":"critical","entity":"vm:9001","summary":"98% used"}]}'`

| #   | Do                                               | Expect                                         |
| --- | ------------------------------------------------ | ---------------------------------------------- |
| 1   | Read the curl output                             | `202`                                          |
| 2   | Reload `/inbox`                                  | An item "Disk almost full" under "Cannot wait" |
| 3   | Choose the item                                  | The evidence names `vm:9001`                   |
| 4   | Read the list "Pushes"                           | A line "demo-push: sent"                       |
| 5   | Run `curl -s localhost:9503/notifiers/demo-push` | `sent` is N + 1                                |

**Reset:** resolve it (see I01-S3 Setup), or leave it for I01-S2 and I01-S3
**Notes:**

---

### I01-S2 Repeat

| Use case  | Actor          | Help note                 | e2e today      | Automate |
| --------- | -------------- | ------------------------- | -------------- | -------- |
| UC-I01 S2 | Monitor; Owner | none (see docs/alerts.md) | alerts.spec.ts | yes      |

**Start:** I01-S1 done (item "Disk almost full" open) · signed in as Owner · at `/inbox`
**Setup:** note the push count (N). Send the same alert id twice more: run the I01-S1 curl command two times.

| #   | Do                                               | Expect                                            |
| --- | ------------------------------------------------ | ------------------------------------------------- |
| 1   | Reload `/inbox`                                  | Still one item "Disk almost full"; no second item |
| 2   | Choose the item                                  | The text "seen 3 times"                           |
| 3   | Run `curl -s localhost:9503/notifiers/demo-push` | `sent` has not changed (still N)                  |

**Reset:** none (continue to I01-S3)
**Notes:**

---

### I01-S3 Resolved

| Use case  | Actor          | Help note                 | e2e today      | Automate |
| --------- | -------------- | ------------------------- | -------------- | -------- |
| UC-I01 S3 | Monitor; Owner | none (see docs/alerts.md) | alerts.spec.ts | yes      |

**Start:** I01-S2 done · signed in as Owner · at `/inbox`
**Setup:** note the push count (N). Then `curl -s -o /dev/null -w '%{http_code}\n' -X POST $URL -H "$AUTH" -H 'Content-Type: application/json' -d '{"alerts":[{"id":"t-disk","name":"Disk almost full","status":"resolved","severity":"critical","entity":"vm:9001"}]}'`

| #   | Do                                               | Expect                                                |
| --- | ------------------------------------------------ | ----------------------------------------------------- |
| 1   | Read the curl output                             | `202`                                                 |
| 2   | Reload `/inbox`                                  | The item "Disk almost full" is gone                   |
| 3   | Run `curl -s localhost:9503/notifiers/demo-push` | `sent` is N + 1 (the default route pushes "resolved") |

**Reset:** none
**Notes:**

---

### I01-S4 Bad token

| Use case  | Actor   | Help note                 | e2e today | Automate |
| --------- | ------- | ------------------------- | --------- | -------- |
| UC-I01 S4 | Monitor | none (see docs/alerts.md) | none      | yes      |

**Start:** demo seed · a shell
**Setup:** note the push count (N)

| #   | Do                                                                                                                                                                                                                        | Expect              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| 1   | Run `curl -s -o /dev/null -w '%{http_code}\n' -X POST $URL -H 'Authorization: Bearer wrong' -H 'Content-Type: application/json' -d '{"alerts":[{"id":"t-bad","name":"Bad token","status":"firing","entity":"vm:9001"}]}'` | `401`               |
| 2   | Reload `/inbox` as Owner                                                                                                                                                                                                  | No item "Bad token" |
| 3   | Run `curl -s localhost:9503/notifiers/demo-push`                                                                                                                                                                          | `sent` is still N   |

**Reset:** none
**Notes:** The use case says the refusal is recorded. Look in `/audit` for a row that names the refusal and write down what it says.

---

### I01-S5 Too big or too fast

| Use case  | Actor   | Help note                 | e2e today | Automate |
| --------- | ------- | ------------------------- | --------- | -------- |
| UC-I01 S5 | Monitor | none (see docs/alerts.md) | none      | yes      |

**Start:** demo seed · a shell · no alert sent in the last minute
**Setup:** build a body over 256 KB: `{ printf '{"alerts":[{"id":"big","name":"'; head -c 300000 /dev/zero | tr '\0' a; printf '","status":"firing","entity":"vm:9001"}]}'; } > /tmp/big.json`

| #   | Do                                                                                                                                                                                                                                                     | Expect                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------ |
| 1   | Run `curl -s -o /dev/null -w '%{http_code}\n' -X POST $URL -H "$AUTH" -H 'Content-Type: application/json' --data-binary @/tmp/big.json`                                                                                                                | `413`                                      |
| 2   | Run `for i in $(seq 1 70); do curl -s -o /dev/null -w '%{http_code}\n' -X POST $URL -H "$AUTH" -H 'Content-Type: application/json' -d '{"alerts":[{"id":"rate","name":"Rate test","status":"resolved","entity":"vm:9001"}]}'; done \| sort \| uniq -c` | About 60 lines of `202` and the rest `429` |
| 3   | Reload `/inbox` as Owner                                                                                                                                                                                                                               | No item "Rate test" and no item "big"      |

**Reset:** wait one minute so the rate limit clears; `rm /tmp/big.json`
**Notes:**

---

### I01-S6 Suggest an incident

| Use case  | Actor          | Help note           | e2e today         | Automate |
| --------- | -------------- | ------------------- | ----------------- | -------- |
| UC-I01 S6 | Monitor; Owner | declare-an-incident | incidents.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** `curl -s -o /dev/null -X POST $URL -H "$AUTH" -H 'Content-Type: application/json' -d '{"alerts":[{"id":"t-proxy","name":"Proxy down","status":"firing","severity":"critical","entity":"vm:9002","summary":"The proxy does not answer"}]}'` then wait two minutes (the demo threshold is one minute).

| #   | Do                                                         | Expect                                                                               |
| --- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 1   | Reload `/inbox` and choose the item "Proxy down"           | The evidence shows a "Declare incident" button                                       |
| 2   | Choose "Declare incident"                                  | A dialog "Declare incident" says it groups the item under a new incident             |
| 3   | Fill "Title" with `Manual test incident`; choose "Declare" | `/incidents/<id>` opens; heading "Manual test incident"; a badge "open"              |
| 4   | Go to `/inbox`                                             | The alert group's own item is gone; an incident item "Manual test incident" is there |

**Reset:** on the incident page choose "Resolve", fill "Resolution" with `Manual test`, choose "Resolve incident"; then resolve the alert: `curl -s -o /dev/null -X POST $URL -H "$AUTH" -H 'Content-Type: application/json' -d '{"alerts":[{"id":"t-proxy","name":"Proxy down","status":"resolved","severity":"critical","entity":"vm:9002"}]}'`
**Notes:**

---

### I02-S1 Heartbeat lapses

| Use case  | Actor            | Help note                 | e2e today      | Automate |
| --------- | ---------------- | ------------------------- | -------------- | -------- |
| UC-I02 S1 | Detectors; Owner | none (see docs/alerts.md) | alerts.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** note the push count (N). `curl -X POST localhost:9503/heartbeats/demo-heartbeat/lapse`

| #   | Do                                               | Expect                                                              |
| --- | ------------------------------------------------ | ------------------------------------------------------------------- |
| 1   | Run `curl -s localhost:9503/notifiers/demo-push` | `sent` is N + 1                                                     |
| 2   | Reload `/inbox`                                  | An item naming `demo-heartbeat`                                     |
| 3   | Choose the item                                  | The reason reads "No heartbeat since <time>"                        |
| 4   | Go to `/estate/reports/health`                   | On "Needs you" a row with `demo-heartbeat` that says "Down for ..." |

**Reset:** continue to I02-S2
**Notes:**

---

### I02-S2 Heartbeat returns

| Use case  | Actor            | Help note                 | e2e today      | Automate |
| --------- | ---------------- | ------------------------- | -------------- | -------- |
| UC-I02 S2 | Detectors; Owner | none (see docs/alerts.md) | alerts.spec.ts | yes      |

**Start:** I02-S1 done · signed in as Owner · at `/inbox`
**Setup:** `curl -X POST localhost:9503/heartbeats/demo-heartbeat/ping`

| #   | Do                             | Expect                                     |
| --- | ------------------------------ | ------------------------------------------ |
| 1   | Reload `/inbox`                | The item for `demo-heartbeat` is gone      |
| 2   | Go to `/estate/reports/health` | No row for `demo-heartbeat` on "Needs you" |

**Reset:** none
**Notes:**

---

### I02-S3 Learned baseline drops

| Use case  | Actor            | Help note                 | e2e today                 | Automate |
| --------- | ---------------- | ------------------------- | ------------------------- | -------- |
| UC-I02 S3 | Detectors; Owner | none (see docs/alerts.md) | learned-baselines.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox`
**Setup:** note the push count (N). `curl -X POST 'localhost:9512/history/vm:9002/drop'`

| #   | Do                                                                           | Expect                                                                         |
| --- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 1   | Reload `/inbox`                                                              | An item naming `demo-learned-quiet`                                            |
| 2   | Choose the item                                                              | A line with "of usual for" (for example "Activity 3% of usual for ...")        |
| 3   | Run `curl -s localhost:9503/notifiers/demo-push`                             | `sent` is still N (no push)                                                    |
| 4   | Go to `/estate/reports/health`; choose the `demo-learned-quiet` row          | `/estate/vms/9002/health` opens with a region "Baseline of demo-learned-quiet" |
| 5   | Run `curl -X POST 'localhost:9512/history/vm:9002/restore'`; reload `/inbox` | The item is gone                                                               |

**Reset:** step 5 is the reset
**Notes:**

---

### I02-S4 Idle workload

| Use case  | Actor            | Help note                 | e2e today | Automate |
| --------- | ---------------- | ------------------------- | --------- | -------- |
| UC-I02 S4 | Detectors; Owner | none (see docs/alerts.md) | none      | no       |

**Start:** demo seed · signed in as Owner · at `/settings?open=notifications`
**Setup:** none. GAP-L2-11: the demo has no control that makes `demo-idle-worker` flag (it needs the workload's CPU under 1% for two minutes, and the demo workload reads 3.2%).

| #   | Do                                                              | Expect                                                                                                                      |
| --- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 1   | Under "Detectors" choose "Details of detector demo-idle-worker" | A dialog "Details of detector demo-idle-worker" with a "State" pill and a "Why" line (for example "CPU at 3.2% (floor 1%)") |
| 2   | Wait for the workload to be idle (not reachable on the demo)    | The detector goes down; the "Why" line reads "Idle for 2m (CPU below 1%)"; an Inbox item names it (GAP-L2-11)               |

**Reset:** none
**Notes:**

---

### I03-S1 See routes and test

| Use case  | Actor           | Help note | e2e today      | Automate |
| --------- | --------------- | --------- | -------------- | -------- |
| UC-I03 S1 | Owner; Notifier | settings  | alerts.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=notifications` (tab "Alerts and audit", section "Notifications")
**Setup:** note the push count (N)

| #   | Do                                               | Expect                                                                                                     |
| --- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| 1   | Read the list "Notifiers"                        | `demo-push` and `demo-expiry-push`                                                                         |
| 2   | Read the list "Routes"                           | `default`, `demo-expiry`, `demo-fallback`                                                                  |
| 3   | Read the list "Senders"                          | `demo`                                                                                                     |
| 4   | Read the list "Detectors"                        | `demo-heartbeat`, `demo-idle-worker`, `demo-learned-quiet`, `demo-backup-fresh` (and the expiry detectors) |
| 5   | Choose "Details of notifier demo-push"           | A dialog "Details of notifier demo-push" with "Kind", "Can do", "Last delivery"                            |
| 6   | Close it; choose "Details of route default"      | "Matches" lists the entity prefixes; "Resolved" reads "pushed"                                             |
| 7   | Choose "Send a test through demo-push"           | The status "A test push was sent through demo-push."                                                       |
| 8   | Run `curl -s localhost:9503/notifiers/demo-push` | `sent` is N + 1                                                                                            |

**Reset:** none
**Notes:**

---

### I03-S2 Notifier down

| Use case  | Actor           | Help note | e2e today | Automate |
| --------- | --------------- | --------- | --------- | -------- |
| UC-I03 S2 | Owner; Notifier | settings  | none      | no       |

**Start:** demo seed · signed in as Owner · at `/settings?open=notifications`
**Setup:** none. GAP-L2-12: the demo has no control port that makes the fake notifier fail (the notifier can fail in code, but the alerts control port has only heartbeat and count routes). Run this on a deployment with a real notifier that you can switch off.

| #   | Do                                      | Expect                                                                             |
| --- | --------------------------------------- | ---------------------------------------------------------------------------------- |
| 1   | Switch the notifier off                 | (not possible on the demo: GAP-L2-12)                                              |
| 2   | Choose "Send a test through <notifier>" | The status reads "The test push through <notifier> failed (<reason>)." (GAP-L2-12) |
| 3   | Choose "Details of notifier <notifier>" | "Last delivery" shows a "Failed" outcome                                           |

**Reset:** switch the notifier on again
**Notes:**
