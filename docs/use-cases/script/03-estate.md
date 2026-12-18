# Script: C. Estate

Use cases UC-C01 to UC-C12 ([../03-estate.md](../03-estate.md)). This file expects a fresh demo
seed, signed in as the demo Owner (`operator@example.internal`), with no other test run since the
start-up. Tests run top to bottom. Some tests change the demo and cannot be undone from the app
(C02-S3, C06-S1, C10-S2, C10-S4, C12-S2 add a package, a service, a catalog entry, a changed device
and a VM): their Reset says so. Restart the demo (`docker compose -f deploy/compose.demo.yaml down
-v`, then `up -d --build --wait`) before a second full run. Names used below come from the demo world in
[../actors.md](../actors.md): VMs 9001 `demo-web`, 9002 `demo-db`, 9003 `demo-ci`, 9004 `demo-off`;
nodes `node-a` and `node-b`; stacks `shop`, `proxy` and `scratch-tool` on `docker-example-01`, stack
`metrics` on `docker-example-02`; services `shop` ("The shop"), `proxy` ("Edge proxy"), `dns`
("Local DNS") and `scratch` ("Scratch tool"). Gaps are listed in [gaps/lane-2.md](gaps/lane-2.md).

---

### C01-S1 Estate page

| Use case  | Actor | Help note | e2e today        | Automate |
| --------- | ----- | --------- | ---------------- | -------- |
| UC-C01 S1 | Owner | estate    | coverage.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · window at least 1440 px wide · at `/estate`
**Setup:** none

| #   | Do                                               | Expect                                                                                                                                                                                        |
| --- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Read the page head                               | Heading "Estate"; a "Reports" row of links: "Backups report", "Health report", "Storage report", "Drift report", "Logs report", "Expiry report"; there is no "Hygiene report" link (GAP-L2-1) |
| 2   | Read the "Services" section                      | A table named "Service coverage" with the rows "The shop", "Edge proxy", "Local DNS", "Scratch tool"                                                                                          |
| 3   | Read the column headings                         | "Needs you", "Monitored", "Backed up", "Restore-tested", "Expiry", "Documented", "Image-pinned", "Log-capped" (only the columns the configured sources can speak to show)                     |
| 4   | Read the "Scratch tool" row under "Image-pinned" | A gap pill (hover text starts "Image-pinned: Unpinned")                                                                                                                                       |
| 5   | Read the "Edge proxy" row under "Backed up"      | Not applicable (hover text starts "Backed up: Not applicable (Stateless")                                                                                                                     |
| 6   | Read the line under the table                    | "Read from ..." followed by the names of the sources the matrix used                                                                                                                          |
| 7   | Scroll to "Nodes and VMs"                        | Heading "Nodes and VMs" with a "Dependency map" link beside it, then a card for `node-a` and one for `node-b`, each with its VMs                                                              |
| 8   | Narrow the window to 390 px                      | The table is replaced by a list named "Coverage gaps": each service with only its gaps as labelled pills, or "covered"                                                                        |

**Reset:** widen the window again
**Notes:**

---

### C01-S2 Open a cell

| Use case  | Actor | Help note | e2e today        | Automate |
| --------- | ----- | --------- | ---------------- | -------- |
| UC-C01 S2 | Owner | estate    | coverage.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate` · window at least 1440 px wide
**Setup:** none

| #   | Do                                                            | Expect                                                                                   |
| --- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 1   | Choose the gap in the "Scratch tool" row under "Image-pinned" | The Image-pinned gap opens at the cell's address (the link in the cell names its target) |
| 2   | Go back, then choose the "Monitored" column heading           | The Health report opens at `/estate/reports/health`                                      |
| 3   | Go back, then choose the "Backed up" column heading           | The Backups report opens at `/estate/reports/backups`                                    |
| 4   | Go back, then choose the "Expiry" column heading              | The Expiry report opens at `/estate/reports/expiry`                                      |
| 5   | Go back, then choose "The shop" in the first column           | The page of service `shop` opens at `/estate/services/shop`                              |

**Reset:** none
**Notes:** The use case names "the service's Backups tab" as the target of a Backed-up gap. The
cell's own link decides the target; write down where each gap cell lands.

---

### C01-S3 Empty catalogue

| Use case  | Actor | Help note     | e2e today | Automate |
| --------- | ----- | ------------- | --------- | -------- |
| UC-C01 S3 | Owner | add-a-service | none      | no       |

**Start:** a deployment with no catalogue entry (the demo always has four services) · signed in as Owner · at `/estate`
**Setup:** GAP-L2-2: the demo cannot be emptied from the app or a control port. Run this test on a deployment started without `IP_CATALOG`, or skip it.

| #   | Do                          | Expect                                                                                                         |
| --- | --------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 1   | Read the "Services" section | "No services are catalogued yet. A catalogued service has a page and a row in the coverage matrix." (GAP-L2-2) |
| 2   | Choose "Add a service"      | `/estate/services/new` opens with the heading "Add a service"                                                  |

**Reset:** none
**Notes:**

---

### C02-S1 Node page

| Use case  | Actor | Help note | e2e today                 | Automate |
| --------- | ----- | --------- | ------------------------- | -------- |
| UC-C02 S1 | Owner | estate    | host-housekeeping.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate`
**Setup:** none

| #   | Do                                          | Expect                                                                                           |
| --- | ------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 1   | Choose `node-a` in the "Nodes and VMs" card | `/estate/nodes/node-a` opens; heading `node-a` with an "Online" state pill and a "New VM" button |
| 2   | Read the sentence under the heading         | "Online. N VMs are listed on it, M running." with the facts "VMs", "Running", "Not running"      |
| 3   | Read the "VMs on node-a" card               | One row per VM on the node                                                                       |
| 4   | Read the "Housekeeping" region              | Heading "Housekeeping" and a "Refresh update list" button                                        |
| 5   | Read "Pending updates"                      | "Pending updates (3, 1 security)"; a cell "libssl3" in the table                                 |
| 6   | Read "Disks"                                | Two disks: `/dev/sda` healthy, `/dev/sdb` "85% used" and marked degraded                         |
| 7   | Read "Firewall"                             | "Node" reads "off"                                                                               |

**Reset:** none
**Notes:**

---

### C02-S2 Tabs

| Use case  | Actor | Help note | e2e today              | Automate |
| --------- | ----- | --------- | ---------------------- | -------- |
| UC-C02 S2 | Owner | estate    | node-resources.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/nodes/node-a`
**Setup:** none

| #   | Do                                 | Expect                                                                                                                         |
| --- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Read the tab row under the heading | Tabs "Overview", "Health", "Resources", "Changes", "Logs" (a tab with nothing to show is absent)                               |
| 2   | Choose "Health"                    | `/estate/nodes/node-a/health` opens with checks and the host's CPU, memory and disk                                            |
| 3   | Choose "Resources"                 | `/estate/nodes/node-a/resources` opens with a heading "Allocation"                                                             |
| 4   | Choose the button "Last week"      | It reads pressed; headings "CPU use", "Memory use", "Network throughput" show in under 2 seconds; no "Disk throughput" heading |
| 5   | Choose "Changes"                   | `/estate/nodes/node-a/changes` opens with the Timeline filtered to the node                                                    |
| 6   | Choose "Logs"                      | `/estate/nodes/node-a/logs` opens                                                                                              |

**Reset:** none
**Notes:**

---

### C02-S3 Refresh the package lists

| Use case  | Actor | Help note | e2e today                 | Automate |
| --------- | ----- | --------- | ------------------------- | -------- |
| UC-C02 S3 | Owner | estate    | host-housekeeping.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/nodes/node-a`
**Setup:** none

| #   | Do                                             | Expect                                                            |
| --- | ---------------------------------------------- | ----------------------------------------------------------------- |
| 1   | Choose "Refresh update list" in "Housekeeping" | A plan page opens (`/plans/<id>`) with status "pending"           |
| 2   | Read the plan                                  | It says "nothing is installed"                                    |
| 3   | Choose "Approve and run"                       | Status reads "applied"; the Outcome card reads "succeeded"        |
| 4   | Go to `/estate/nodes/node-a`                   | "Pending updates (4, 1 security)" and a new cell "fake-refreshed" |

**Reset:** restart the demo (the package list stays at four)
**Notes:** Place this test last among the node tests if you rerun C02-S1, which expects three.

---

### C02-S4 Worn disk flagged

| Use case  | Actor | Help note | e2e today                 | Automate |
| --------- | ----- | --------- | ------------------------- | -------- |
| UC-C02 S4 | Owner | estate    | host-housekeeping.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/nodes/node-a`
**Setup:** none

| #   | Do                                 | Expect                                                                                                                      |
| --- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 1   | Read the `/dev/sdb` row in "Disks" | "85% used" and a degraded mark; a line says a disk at 80% or more of its rated life used is degraded                        |
| 2   | Read the tab row                   | A small dot on "Health" (GAP-L2-3: the node page sets no tab dots)                                                          |
| 3   | Choose "Health"                    | A check that needs attention reads "/dev/sdb has used 85% of its rated life" (it can take up to two minutes after start-up) |

**Reset:** none
**Notes:**

---

### C03-S1 Brief and Overview

| Use case  | Actor | Help note | e2e today       | Automate |
| --------- | ----- | --------- | --------------- | -------- |
| UC-C03 S1 | Owner | vm-page   | runtime.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate`
**Setup:** none

| #   | Do                                     | Expect                                                                                      |
| --- | -------------------------------------- | ------------------------------------------------------------------------------------------- |
| 1   | Choose `demo-web` in the `node-a` card | `/estate/vms/9001` opens; heading `demo-web` with a "running" pill                          |
| 2   | Read the sentence under the heading    | "Running on node-a for N ..." and "2 stacks run here."                                      |
| 3   | Read the facts                         | "CPU", "Memory" and "Disk", each with a bar                                                 |
| 4   | Choose "Details"                       | "VMID" 9001, "Node", "Uptime", "Lock" "none"                                                |
| 5   | Read "What runs here" on the Overview  | A line for `shop` and one for `proxy`, each a link, each saying "N of M containers running" |
| 6   | Read the "Disk" line                   | Like "38.0 GiB of 64.0 GiB used" (growth words only with enough history)                    |

**Reset:** none
**Notes:**

---

### C03-S2 Needs you

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-C03 S2 | Owner | vm-page   | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9002`
**Setup:** none

| #   | Do                               | Expect                                                                                       |
| --- | -------------------------------- | -------------------------------------------------------------------------------------------- |
| 1   | Read under the head of `demo-db` | A "Needs you" list with one link per open Inbox item (the failed backup verification is one) |
| 2   | Choose the first link            | The Inbox item opens at `/inbox/<id>`                                                        |
| 3   | Go to `/estate/vms/9004`         | There is no "Needs you" list if the VM has no open item (write down what you see)            |

**Reset:** none
**Notes:**

---

### C03-S3 Tabs and More

| Use case  | Actor | Help note | e2e today               | Automate |
| --------- | ----- | --------- | ----------------------- | -------- |
| UC-C03 S3 | Owner | vm-page   | entity-more.ts (helper) | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9002` · window at least 1440 px wide
**Setup:** none

| #   | Do                          | Expect                                                                                |
| --- | --------------------------- | ------------------------------------------------------------------------------------- |
| 1   | Read the tab row            | "Overview", "Backups", "Snapshots", "Changes", "Health" and a "More" button           |
| 2   | Read the "Backups" tab      | A small dot (the VM has a backup flag that needs attention)                           |
| 3   | Choose "More"               | A menu with "Resources", "Logs", "Docs" (an item shows only when it has content)      |
| 4   | Choose "Logs" in the menu   | `/estate/vms/9002/logs` opens; the button now reads "More: Logs" and is underlined    |
| 5   | Choose "Snapshots"          | Address is `/estate/vms/9002/snapshots`                                               |
| 6   | Reload the page             | The Snapshots tab is still selected (each tab has its own address)                    |
| 7   | Narrow the window to 390 px | The tab row becomes one "Section" menu with the same tabs, the More ones after a line |

**Reset:** widen the window again
**Notes:**

---

### C03-S4 Resources and right-sizing

| Use case  | Actor | Help note | e2e today            | Automate |
| --------- | ----- | --------- | -------------------- | -------- |
| UC-C03 S4 | Owner | vm-page   | vm-resources.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9003/resources`
**Setup:** none

| #   | Do                                 | Expect                                                                                  |
| --- | ---------------------------------- | --------------------------------------------------------------------------------------- |
| 1   | Read the page                      | Headings "Allocation", "CPU use", "Memory use", "Disk throughput", "Network throughput" |
| 2   | Choose the button "Last week"      | It reads pressed                                                                        |
| 3   | Read "Right-sizing hints"          | A hint "Memory is short: ..." with a line "Evidence: p95 memory ..."                    |
| 4   | Read "Passed-through devices"      | "GPU, passed through"                                                                   |
| 5   | Read "Transcodes"                  | Two rows: one "hardware", one "software (GPU not used)"                                 |
| 6   | Go to `/estate/vms/9002/resources` | A hint "CPU is over-allocated: ... vCPUs ..." with its evidence                         |

**Reset:** none
**Notes:**

---

### C03-S5 Stopped VM

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-C03 S5 | Owner | vm-page   | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9004`
**Setup:** none

| #   | Do                                   | Expect                                                                                                       |
| --- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| 1   | Read the pill under the heading      | "stopped"; the sentence starts "Stopped on ..."                                                              |
| 2   | Open the "Actions for demo-off" menu | "Start" is offered; "Shut down" and "Reboot" are not                                                         |
| 3   | Read the "Console" button            | It is disabled, with the words "VM is stopped" beside it (the use case says it needs a running VM: GAP-L2-4) |

**Reset:** none
**Notes:**

---

### C03-S6 Docs tab

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-C03 S6 | Owner | vm-page   | none      | partly   |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9004`
**Setup:** none

| #   | Do                         | Expect                                                                                                                        |
| --- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "More", then "Docs" | `/estate/vms/9004/docs` opens (the tab shows only when a runbook exists; if "Docs" is missing, record that)                   |
| 2   | Read the page              | Heading "Runbooks" and a list of runbooks, each with a "Run" button; there is no list of documents cited by source (GAP-L2-5) |

**Reset:** none
**Notes:**

---

### C03-S7 Nothing runs here

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-C03 S7 | Owner | vm-page   | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9003`
**Setup:** none (no runtime host is placed on 9003 or 9004)

| #   | Do                                | Expect                                |
| --- | --------------------------------- | ------------------------------------- |
| 1   | Read the "What runs here" section | "Nothing is known to run on this VM." |

**Reset:** none
**Notes:**

---

### C04-S1 Open and close

| Use case  | Actor | Help note | e2e today            | Automate |
| --------- | ----- | --------- | -------------------- | -------- |
| UC-C04 S1 | Owner | vm-page   | vm-resources.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9003`
**Setup:** none

| #   | Do                               | Expect                                                                                       |
| --- | -------------------------------- | -------------------------------------------------------------------------------------------- |
| 1   | Choose "Console"                 | A dialog "Open a console on demo-ci?" saying the screen is never recorded                    |
| 2   | Choose "Open console on demo-ci" | `/estate/vms/9003/console` opens; heading "Console of demo-ci"; the status reads "Connected" |
| 3   | Read the page                    | A canvas shows the VM's screen                                                               |
| 4   | Choose "Close console"           | The status reads "Console closed"                                                            |
| 5   | Go to `/audit`                   | A `console.open` row and a `console.close` row at the top                                    |

**Reset:** none
**Notes:**

---

### C04-S2 Viewer cannot

| Use case  | Actor  | Help note | e2e today | Automate |
| --------- | ------ | --------- | --------- | -------- |
| UC-C04 S2 | Viewer | vm-page   | none      | partly   |

**Start:** demo seed · signed in as Viewer · at `/estate/vms/9003`
**Setup:** `DEMO_USER=viewer@example.internal docker compose -f deploy/compose.demo.yaml up -d fake-issuer`, then sign out and in.

| #   | Do                                 | Expect                                                                                                         |
| --- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 1   | Read the head of `demo-ci`         | There is no "Console" button (GAP-L2-6: the button shows for any role when the hypervisor has console support) |
| 2   | If it shows, choose it and confirm | The server refuses the console (write down the message)                                                        |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d fake-issuer`, then sign out and in as Owner
**Notes:**

---

### C05-S1 Brief and containers

| Use case  | Actor | Help note  | e2e today       | Automate |
| --------- | ----- | ---------- | --------------- | -------- |
| UC-C05 S1 | Owner | stack-page | runtime.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9001`
**Setup:** none

| #   | Do                                         | Expect                                                                                                                       |
| --- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| 1   | Choose the `shop` line in "What runs here" | `/estate/stacks/docker-example-01%2Fshop` opens; heading `shop`; the sentence says where it runs and how many containers run |
| 2   | Read the facts                             | "Running", "Host" `docker-example-01`, "Unhealthy"                                                                           |
| 3   | Read the list named "Containers"           | One line each for `shop-web-1`, `shop-worker-1`, `shop-cache-1`                                                              |
| 4   | Choose the `shop-web-1` line               | It opens in place to "Image", "Restarts", the volumes it mounts, and the buttons "Restart" and "Stop"                        |
| 5   | Choose "Restart" on that line              | A plan page opens with status "pending" (nothing has run)                                                                    |

**Reset:** choose "Reject" on the plan
**Notes:**

---

### C05-S2 Storage and networks

| Use case  | Actor | Help note  | e2e today       | Automate |
| --------- | ----- | ---------- | --------------- | -------- |
| UC-C05 S2 | Owner | stack-page | runtime.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/stacks/docker-example-01%2Fshop`
**Setup:** none

| #   | Do                    | Expect                                                                   |
| --- | --------------------- | ------------------------------------------------------------------------ |
| 1   | Read the storage line | One line like "n volumes, m networks"                                    |
| 2   | Open the line         | A table "Volumes" with `shop_db`; a table "Networks" with `shop_default` |

**Reset:** none
**Notes:**

---

### C05-S3 Needs you

| Use case  | Actor | Help note  | e2e today | Automate |
| --------- | ----- | ---------- | --------- | -------- |
| UC-C05 S3 | Owner | stack-page | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/stacks/docker-example-01%2Fproxy`
**Setup:** none

| #   | Do                                              | Expect                                                                                                                  |
| --- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| 1   | Read under the head                             | A "Needs you" list: the drift item "Stack proxy differs from what is declared" and any known image update for the stack |
| 2   | Choose the drift item                           | The Inbox item opens at `/inbox/<id>`                                                                                   |
| 3   | Go back and choose an image update line, if any | It links to where the update is acted on                                                                                |

**Reset:** none
**Notes:** The demo has one image update of each size; which stack each one names is not in the seed text. Write down which stacks show one.

---

### C05-S4 Drift dot

| Use case  | Actor | Help note  | e2e today     | Automate |
| --------- | ----- | ---------- | ------------- | -------- |
| UC-C05 S4 | Owner | stack-page | drift.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/stacks/docker-example-01%2Fproxy`
**Setup:** none

| #   | Do                       | Expect                                                                                                                            |
| --- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Read the tab row         | A small dot on "Changes"                                                                                                          |
| 2   | Choose "Changes"         | `.../changes` opens; a region "Declared vs running"                                                                               |
| 3   | Read the table "Units"   | The row `edge` shows `registry.example.internal/mirror/caddy:2.7` declared and `registry.example.internal/mirror/caddy:2` running |
| 4   | Read the list "Findings" | It contains "image-differs"                                                                                                       |

**Reset:** none
**Notes:**

---

### C05-S5 Reconcile switch

| Use case  | Actor | Help note  | e2e today | Automate |
| --------- | ----- | ---------- | --------- | -------- |
| UC-C05 S5 | Owner | stack-page | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/stacks/docker-example-01%2Fproxy`
**Setup:** none

| #   | Do                 | Expect                                                                                                                                                                                            |
| --- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Read the Overview  | A line "Reconcile is off" (or "Reconcile is on: a deploy plan is proposed when a check finds drift")                                                                                              |
| 2   | Open the line      | A switch "Reconcile" with the words "Propose a deploy plan when a check finds this stack drifted"; a line saying the plan waits in the Inbox and nothing is applied until an operator approves it |
| 3   | Turn the switch on | The line reads "Reconcile is on: a deploy plan is proposed when a check finds drift"                                                                                                              |

**Reset:** turn the switch off again
**Notes:**

---

### C05-S6 More: Dependencies, Secrets

| Use case  | Actor | Help note  | e2e today            | Automate |
| --------- | ----- | ---------- | -------------------- | -------- |
| UC-C05 S6 | Owner | stack-page | dependencies.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/stacks/docker-example-01%2Fshop` · window at least 1440 px wide
**Setup:** none

| #   | Do                                 | Expect                                                                                                                                                                                  |
| --- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "More", then "Dependencies" | A table "Needs" with a row "Stack proxy" saying "mounts volume shared_assets" and "Discovered"; a table "Needed by"                                                                     |
| 2   | Choose "More", then "Secrets"      | A sentence "Names, sources and ages only. A secret's value is never read or shown here."; a table with the columns "Secret", "State", "Manager entry", "Age", "Rule"; no value anywhere |

**Reset:** none
**Notes:**

---

### C05-S7 Logs

| Use case  | Actor | Help note  | e2e today       | Automate |
| --------- | ----- | ---------- | --------------- | -------- |
| UC-C05 S7 | Owner | stack-page | runtime.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/estate/stacks/docker-example-01%2Fshop`
**Setup:** none

| #   | Do                                                                                                                                                    | Expect                                                                           |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| 1   | Choose "Logs"                                                                                                                                         | The tab opens on the log store, filtered to the stack                            |
| 2   | Tick "Live from the runtime"                                                                                                                          | A log area shows "listening on :8080" and "GET /cart 200"                        |
| 3   | Type "slow query" in "Search logs" and choose "Search"                                                                                                | Only "WARN slow query (812 ms)" shows; a line "Searched the last ... lines"      |
| 4   | Choose "Clear"                                                                                                                                        | "GET /cart 200" shows again                                                      |
| 5   | Choose "Follow"; in a shell run `curl -X POST localhost:9502/runtime/docker-example-01/workloads/demo-shop-web/emit -d '{"text":"manual test line"}'` | "manual test line" appears in the log within 30 seconds; the button reads "Stop" |
| 6   | Choose "Stop"                                                                                                                                         | The button reads "Follow" again                                                  |

**Reset:** none
**Notes:**

---

### C06-S1 Add

| Use case  | Actor | Help note     | e2e today        | Automate |
| --------- | ----- | ------------- | ---------------- | -------- |
| UC-C06 S1 | Owner | add-a-service | coverage.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate`
**Setup:** none

| #   | Do                                             | Expect                                                                                 |
| --- | ---------------------------------------------- | -------------------------------------------------------------------------------------- |
| 1   | Choose "Add a service" under "Services"        | `/estate/services/new` opens; heading "Add a service"; a form "Service facts"          |
| 2   | Fill "Name" with `manual-test`                 | No error shows                                                                         |
| 3   | Fill "Purpose" with `Made by the manual walk.` | No error shows                                                                         |
| 4   | Choose "Save"                                  | The page of `manual-test` opens (`/estate/services/manual-test`) with the purpose text |
| 5   | Go to `/estate`                                | The "Service coverage" table has a row for `manual-test`                               |

**Reset:** a service cannot be removed in the app; restart the demo before the next full run (later tests do not depend on it)
**Notes:**

---

### C06-S2 Invalid form

| Use case  | Actor | Help note     | e2e today | Automate |
| --------- | ----- | ------------- | --------- | -------- |
| UC-C06 S2 | Owner | add-a-service | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/services/new`
**Setup:** none

| #   | Do                                                                                                   | Expect                                                                                                                                                  |
| --- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Leave "Name" empty and choose "Save"                                                                 | The field is marked invalid with "Use lower-case letters, digits and hyphens, starting with a letter or digit (63 characters at most)."; the page stays |
| 2   | Fill "Name" with `Bad Name`, choose "Save"                                                           | The same message                                                                                                                                        |
| 3   | Fill "Name" with `manual-bad`; set "Placement" to "On a stack"; fill "Placement value" with `nohost` | Choose "Save": the field shows "Write the stack as <host>/<stack>."                                                                                     |
| 4   | Go to `/estate`                                                                                      | There is no row for `manual-bad`; nothing was saved                                                                                                     |

**Reset:** none
**Notes:**

---

### C06-S3 Read a service page

| Use case  | Actor | Help note     | e2e today        | Automate |
| --------- | ----- | ------------- | ---------------- | -------- |
| UC-C06 S3 | Owner | add-a-service | coverage.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/services/shop` · window at least 1440 px wide
**Setup:** none

| #   | Do                               | Expect                                                                                                                             |
| --- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Read the head                    | Heading `shop`; sentence "Runs as stack shop on docker-example-01."; facts "Runs on", "Backup", "Coverage"                         |
| 2   | Read the Overview                | Sections "Purpose", "Status note", "Where it runs", "Backups", "Checks", "Coverage", "Documents", "Recent changes"                 |
| 3   | Read the tab row                 | "Overview", "Backups", "Health", "Changes", and under "More" the tabs that have content: "Dependencies", "Secrets", "Logs", "Docs" |
| 4   | Go to `/estate/services/proxy`   | A "Routes" tab shows (a proxy instance is mapped to it)                                                                            |
| 5   | Go to `/estate/services/dns`     | A "DNS records" tab shows                                                                                                          |
| 6   | Go to `/estate/services/scratch` | The breadcrumb has a link "ungrouped"; there is no "Docs" tab                                                                      |

**Reset:** none
**Notes:**

---

### C06-S4 Docs disagree with live state

| Use case  | Actor | Help note     | e2e today     | Automate |
| --------- | ----- | ------------- | ------------- | -------- |
| UC-C06 S4 | Owner | add-a-service | drift.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/services/proxy/docs`
**Setup:** none

| #   | Do            | Expect                                                                                                    |
| --- | ------------- | --------------------------------------------------------------------------------------------------------- |
| 1   | Read the page | A region "Disagrees with live state" that mentions "Image" and `registry.example.internal/mirror/caddy:2` |

**Reset:** none
**Notes:**

---

### C07-S1 Set a note

| Use case  | Actor            | Help note                           | e2e today                | Automate |
| --------- | ---------------- | ----------------------------------- | ------------------------ | -------- |
| UC-C07 S1 | Owner; Household | none (see docs/household-status.md) | household-status.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/estate/services/dns`
**Setup:** none (a second browser profile signed in as the Household member is used in step 4)

| #   | Do                                                                                            | Expect                                                                                                     |
| --- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 1   | Read the "Status note" region                                                                 | "No note. The household page shows no reason for this service."                                            |
| 2   | Fill "Note" with `Back by tonight`                                                            | A counter reads "16 of 280 characters."                                                                    |
| 3   | Choose "Set note"                                                                             | "Shown to the household until you clear it."; a line "Set ... by ..."; the button now reads "Replace note" |
| 4   | In the second profile, sign in as `household@example.internal` (see Notes) and open `/status` | The row "Network names" shows the reason "Back by tonight"                                                 |

**Reset:** continue to C07-S2, which clears the note
**Notes:** To be the household member, run `DEMO_USER=household@example.internal docker compose -f deploy/compose.demo.yaml up -d fake-issuer` and sign in in the second profile; the first profile keeps its session. Restore the Owner as the sign-in default at the end of C07.

---

### C07-S2 Clear it

| Use case  | Actor            | Help note                           | e2e today                | Automate |
| --------- | ---------------- | ----------------------------------- | ------------------------ | -------- |
| UC-C07 S2 | Owner; Household | none (see docs/household-status.md) | household-status.spec.ts | partly   |

**Start:** the note from C07-S1 is set · signed in as Owner · at `/estate/services/dns`
**Setup:** none

| #   | Do                                         | Expect                                                          |
| --- | ------------------------------------------ | --------------------------------------------------------------- |
| 1   | Choose "Clear note"                        | "No note. The household page shows no reason for this service." |
| 2   | In the household profile, reload `/status` | The row "Network names" has no reason line                      |

**Reset:** none
**Notes:**

---

### C07-S3 Note expires

| Use case  | Actor            | Help note                           | e2e today | Automate |
| --------- | ---------------- | ----------------------------------- | --------- | -------- |
| UC-C07 S3 | Owner; Household | none (see docs/household-status.md) | none      | partly   |

**Start:** demo seed · signed in as Owner · at `/estate/services/dns`
**Setup:** none

| #   | Do                                                                                                            | Expect                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| 1   | Fill "Note" with `Short note`; set "Stop showing it at (optional)" to two minutes from now; choose "Set note" | "Shown to the household until it expires."; "expires ..." in the line below                             |
| 2   | In the household profile, open `/status`                                                                      | "Network names" shows "Short note"                                                                      |
| 3   | Wait three minutes; reload `/status` in the household profile                                                 | "Network names" has no reason line                                                                      |
| 4   | Reload `/estate/services/dns` as Owner                                                                        | "This note has expired and is no longer shown to the household."; the button still reads "Replace note" |

**Reset:** choose "Clear note"
**Notes:**

---

### C07-S4 Too long

| Use case  | Actor | Help note                           | e2e today | Automate |
| --------- | ----- | ----------------------------------- | --------- | -------- |
| UC-C07 S4 | Owner | none (see docs/household-status.md) | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/services/dns`
**Setup:** prepare a text of 281 characters, for example `printf 'a%.0s' $(seq 1 281)`

| #   | Do                                   | Expect                                                                                                                               |
| --- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Paste the 281 characters into "Note" | The use case says the save is refused. The field holds only 280 characters and the counter reads "280 of 280 characters." (GAP-L2-7) |
| 2   | Choose "Set note"                    | The note saved with 280 characters; no refusal shows (GAP-L2-7)                                                                      |
| 3   | Try to type a line break in "Note"   | The field is one line; Enter submits the form                                                                                        |

**Reset:** choose "Clear note"
**Notes:**

---

### C07-S5 By asking

| Use case  | Actor            | Help note                           | e2e today | Automate |
| --------- | ---------------- | ----------------------------------- | --------- | -------- |
| UC-C07 S5 | Owner; Assistant | none (see docs/household-status.md) | none      | no       |

**Start:** demo seed · signed in as Owner · at `/ask`
**Setup:** none. The scripted demo model has no script for `set_status_note` (GAP-L2-8); run this test on a deployment with a real model, or skip it.

| #   | Do                                                                                      | Expect                                                                   |
| --- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| 1   | Type "Set the status note on dns to: Back by tonight" in "Ask a question"; choose "Ask" | The assistant asks you to confirm the write first (GAP-L2-8 on the demo) |
| 2   | Confirm                                                                                 | The note is set; `/estate/services/dns` shows it                         |

**Reset:** on `/estate/services/dns` choose "Clear note"
**Notes:**

---

### C08-S1 Dependency map

| Use case  | Actor | Help note | e2e today            | Automate |
| --------- | ----- | --------- | -------------------- | -------- |
| UC-C08 S1 | Owner | estate    | dependencies.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate` · window at least 1440 px wide
**Setup:** none

| #   | Do                                             | Expect                                                                                                                  |
| --- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "Dependency map" beside "Nodes and VMs" | `/estate/map` opens; heading "Dependency map"; a group "Map mode" with "Dependencies" pressed                           |
| 2   | Choose the entity `vm:9001` on the map         | A heading like "Blast radius: N"; the node `stack:docker-example-01/shop` is marked affected; other entities are dimmed |
| 3   | Narrow the window to 390 px                    | The map is replaced by a "Needs" table for the selected entity                                                          |

**Reset:** widen the window again
**Notes:**

---

### C08-S2 Documents mode

| Use case  | Actor | Help note | e2e today               | Automate |
| --------- | ----- | --------- | ----------------------- | -------- |
| UC-C08 S2 | Owner | estate    | knowledge-graph.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/vms/9001` · window at least 1440 px wide
**Setup:** none

| #   | Do                                  | Expect                                                                                                                       |
| --- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "Open in map" in the head    | `/estate/map?focus=vm%3A9001` opens; "Documents" is pressed                                                                  |
| 2   | Read the map                        | The focus `vm:9001`, a neighbour `vm:9002`, the document `docs:vm-9001-notes` drawn solid and `docs:rack-notes` drawn dashed |
| 3   | Untick "Show guesses"               | The dashed document goes; the solid one stays; the address has `guesses=off`                                                 |
| 4   | Choose the entity `vm:9002`         | The address becomes `focus=vm%3A9002` and that entity is pressed                                                             |
| 5   | Choose "Dependencies" in "Map mode" | The dependency view opens again                                                                                              |

**Reset:** none
**Notes:**

---

### C08-S3 Blast radius on a plan

| Use case  | Actor | Help note | e2e today            | Automate |
| --------- | ----- | --------- | -------------------- | -------- |
| UC-C08 S3 | Owner | estate    | dependencies.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate` · window at least 1440 px wide
**Setup:** none

| #   | Do                                            | Expect                                                                                                 |
| --- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 1   | Choose "Reboot demo-web" in the `node-a` card | A plan page opens (`/plans/<id>`)                                                                      |
| 2   | Choose the tab "What it touches"              | Heading "Blast radius: N" (N at least 1)                                                               |
| 3   | Read the list                                 | `docker-example-01`, `shop` and `proxy` are named; a line says how many other entities are not touched |

**Reset:** choose "Reject" on the plan
**Notes:**

---

### C09-S1 Shares list

| Use case  | Actor | Help note | e2e today       | Automate |
| --------- | ----- | --------- | --------------- | -------- |
| UC-C09 S1 | Owner | estate    | storage.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate`
**Setup:** none

| #   | Do                                       | Expect                                                                       |
| --- | ---------------------------------------- | ---------------------------------------------------------------------------- |
| 1   | Open the Estate tree and choose "Shares" | `/estate/shares` opens; heading "Shares"; the tree shows `nas-a` and `nas-b` |
| 2   | Read the group for `nas-a`               | Links `media` and `data`; text "Last scanned" and "Next scan"                |
| 3   | Read the group for `nas-b`               | Links `backups`, `photos` and `downloads`                                    |
| 4   | Read the `media` row                     | Its use and a forecast                                                       |

**Reset:** none
**Notes:** The forecast words come from the share's own row; write down what the list shows for each share.

---

### C09-S2 One share

| Use case  | Actor | Help note | e2e today       | Automate |
| --------- | ----- | --------- | --------------- | -------- |
| UC-C09 S2 | Owner | estate    | storage.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/shares/nas-a/media`
**Setup:** none

| #   | Do                             | Expect                                                                |
| --- | ------------------------------ | --------------------------------------------------------------------- |
| 1   | Read the head                  | Heading `nas-a/media`                                                 |
| 2   | Read the capacity chart        | A chart with a "filling" pill and the words "Fills around YYYY-MM-DD" |
| 3   | Read the table "Client mounts" | A row for `/mnt/media` on the client VM                               |
| 4   | Choose "Health"                | `/estate/shares/nas-a/media/health` opens with a region "Checks"      |
| 5   | Choose "Dependencies"          | `.../dependencies` opens                                              |
| 6   | Choose "Changes"               | `.../changes` opens                                                   |
| 7   | Go to `/inbox`                 | An item "nas-a/media will fill around YYYY-MM-DD"                     |

**Reset:** none
**Notes:**

---

### C09-S3 Stale mount, remount

| Use case  | Actor | Help note | e2e today       | Automate |
| --------- | ----- | --------- | --------------- | -------- |
| UC-C09 S3 | Owner | estate    | storage.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/estate/shares/nas-a/media`
**Setup:** `curl -X POST localhost:9505/mounts/demo-probe/hosts/web-01.example.internal/mounts/%2Fmnt%2Fmedia/state -d '{"state":"stale"}'` (the mount probe runs every 60 seconds)

| #   | Do                                                                                 | Expect                                                                     |
| --- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| 1   | Reload the page until the probe has run (up to 90 seconds)                         | In the table "Client mounts" the `/mnt/media` row shows a "down" pill      |
| 2   | Choose "Health"                                                                    | A check in the region "Checks" is down (it can take up to two minutes)     |
| 3   | Choose "Overview", then the button "Remount /mnt/media on web-01.example.internal" | A plan page opens; heading "Remount /mnt/media on web-01.example.internal" |
| 4   | Choose the tab "Exactly what will run"                                             | It names `storage.remount`                                                 |
| 5   | Choose "Approve and run"                                                           | Status "applied"; the Outcome card reads "succeeded"                       |
| 6   | Go to `/estate/shares/nas-a/media`                                                 | The mount shows an "up" pill; there is no "Remount" button                 |
| 7   | Go to `/estate/shares/nas-a/media/changes`                                         | A line "Remounted /mnt/media"                                              |

**Reset:** none needed (the mount is healed); if you stop before step 5, run the Setup command again with `"state":"ok"`
**Notes:**

---

### C09-S4 Remount fails

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-C09 S4 | Owner | estate    | none      | partly   |

**Start:** demo seed · signed in as Owner · at `/estate/shares/nas-a/media`
**Setup:** `curl -X POST localhost:9505/mounts/demo-probe/hosts/web-01.example.internal/mounts/%2Fmnt%2Fmedia/state -d '{"state":"stale"}'` then `curl -X POST localhost:9505/mounts/demo-probe/remount -d '{"outcome":"fails"}'`; wait until the mount reads "down" (up to 90 seconds)

| #   | Do                                                     | Expect                                                                             |
| --- | ------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| 1   | Choose "Remount /mnt/media on web-01.example.internal" | A plan page opens with status "pending"                                            |
| 2   | Choose "Approve and run"                               | The status does not read "applied"; the Outcome card reads "failed" with a message |
| 3   | Go to `/estate/shares/nas-a/media`                     | The mount is still "down"; the "Remount" button is still there                     |
| 4   | Go to `/inbox`                                         | The item for the stale mount is still listed                                       |

**Reset:** `curl -X POST localhost:9505/mounts/demo-probe/remount -d '{"outcome":"heals"}'`, then run C09-S3 steps 3 to 5 (or restart the demo)
**Notes:** Write down the exact words of the failed outcome and of the Inbox item.

---

### C09-S5 Re-scan

| Use case  | Actor | Help note | e2e today       | Automate |
| --------- | ----- | --------- | --------------- | -------- |
| UC-C09 S5 | Owner | estate    | storage.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/shares`
**Setup:** `curl -X POST localhost:9504/storage/nas-a/shares/data/use -d '{"usedBytes":700000000000}'`

| #   | Do                             | Expect                                                             |
| --- | ------------------------------ | ------------------------------------------------------------------ |
| 1   | Read the `data` row of `nas-a` | It still shows "600 GB"                                            |
| 2   | Choose "Re-scan nas-a"         | The row shows "700 GB"; the "Last scanned" text of `nas-a` changes |

**Reset:** `curl -X POST localhost:9504/storage/nas-a/shares/data/use -d '{"usedBytes":600000000000}'`, then choose "Re-scan all"
**Notes:**

---

### C10-S1 Devices list

| Use case  | Actor | Help note                    | e2e today                 | Automate |
| --------- | ----- | ---------------------------- | ------------------------- | -------- |
| UC-C10 S1 | Owner | none (see docs/discovery.md) | network-discovery.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/settings?open=source-of-truth`
**Setup:** none

| #   | Do                                  | Expect                                                                                                                                       |
| --- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "Refresh now" in "Instances" | The button is enabled again after the read                                                                                                   |
| 2   | Go to `/estate/devices`             | Heading "Discovered devices"; a table with the columns "Device", "State", "Address", "Seen by", "Last seen" (no open ports column: GAP-L2-9) |
| 3   | Read the rows                       | `label-printer-example`, `door-camera-example`, `garage-sensor-example`, state "unknown"                                                     |
| 4   | Read the Estate tree                | A group "Unadopted" with the three devices                                                                                                   |
| 5   | Choose `door-camera-example`        | The device page shows "MAC address", "IP address", "Open ports", "Seen by", "First seen", "Last seen"                                        |

**Reset:** none
**Notes:**

---

### C10-S2 Adopt

| Use case  | Actor | Help note                    | e2e today                 | Automate |
| --------- | ----- | ---------------------------- | ------------------------- | -------- |
| UC-C10 S2 | Owner | none (see docs/discovery.md) | network-discovery.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/inbox` after C10-S1
**Setup:** none

| #   | Do                                                                              | Expect                                                                                                    |
| --- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 1   | Choose the item "Unknown device found: label-printer-example"                   | The evidence opens                                                                                        |
| 2   | Choose "Adopt"                                                                  | A form "Adopt device"; "Catalog name" holds `label-printer-example`                                       |
| 3   | Fill "What it is for" with `Prints shipping labels`; choose "Plan the adoption" | A plan page opens; it says "Writes a catalog entry named label-printer-example for label-printer-example" |
| 4   | Choose "Approve and run"                                                        | Status "applied"; the Outcome card reads "succeeded"                                                      |
| 5   | Go to `/inbox`                                                                  | The item for the printer is gone                                                                          |
| 6   | Go to `/estate/devices` and choose the printer                                  | The page shows "Catalog entry" with a link `label-printer-example`                                        |

**Reset:** a catalog entry cannot be removed in the app; restart the demo before the next full run
**Notes:**

---

### C10-S3 Ignore

| Use case  | Actor | Help note                    | e2e today                 | Automate |
| --------- | ----- | ---------------------------- | ------------------------- | -------- |
| UC-C10 S3 | Owner | none (see docs/discovery.md) | network-discovery.spec.ts | yes      |

**Start:** the printer adopted (C10-S2) · signed in as Owner · at `/inbox`
**Setup:** none

| #   | Do                                                                                           | Expect                                                                       |
| --- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 1   | Choose the item "Unknown device found: door-camera-example"                                  | The evidence opens                                                           |
| 2   | Choose "Ignore"                                                                              | A form "Ignore device" with the field "Reason (optional)"                    |
| 3   | Fill "Reason (optional)" with `Belongs to the neighbouring office`; choose "Plan the ignore" | A plan page opens                                                            |
| 4   | Choose "Approve and run"                                                                     | Status "applied"                                                             |
| 5   | Go to `/inbox`                                                                               | The camera item is gone; the item for `garage-sensor-example` is still there |

**Reset:** continue to C10-S4 (the camera stays ignored there)
**Notes:**

---

### C10-S4 Ignored device returns

| Use case  | Actor | Help note                    | e2e today                 | Automate |
| --------- | ----- | ---------------------------- | ------------------------- | -------- |
| UC-C10 S4 | Owner | none (see docs/discovery.md) | network-discovery.spec.ts | partly   |

**Start:** the camera ignored (C10-S3) · signed in as Owner · at `/settings?open=source-of-truth`
**Setup:** `curl -X POST localhost:9511/devices/02:00:00:00:a0:02/ports -d '{"ports":[554]}'`

| #   | Do                                     | Expect                                                 |
| --- | -------------------------------------- | ------------------------------------------------------ |
| 1   | Choose "Refresh now" in "Instances"    | The button is enabled again after the read             |
| 2   | Go to `/inbox`                         | An item "Ignored device changed: door-camera-example"  |
| 3   | Choose the camera on `/estate/devices` | A row "Returned because" with a reason about its ports |

**Reset:** restart the demo (the camera is no longer ignored and its ports have changed)
**Notes:**

---

### C10-S5 NetBox knows it

| Use case  | Actor | Help note                          | e2e today                 | Automate |
| --------- | ----- | ---------------------------------- | ------------------------- | -------- |
| UC-C10 S5 | Owner | none (see docs/source-of-truth.md) | network-discovery.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/devices`
**Setup:** none

| #   | Do                                                          | Expect                                                                              |
| --- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| 1   | Read the table                                              | No row for `core-switch-example` (the device the fake NetBox lists)                 |
| 2   | Go to `/settings?open=source-of-truth`, choose "Import now" | The status reads "last import ..." and "1 devices"                                  |
| 3   | Go to `/inbox`                                              | No item names `core-switch-example`; no item "Unknown device found: 198.51.100.101" |

**Reset:** none
**Notes:**

---

### C10-S6 Source fails

| Use case  | Actor | Help note                    | e2e today | Automate |
| --------- | ----- | ---------------------------- | --------- | -------- |
| UC-C10 S6 | Owner | none (see docs/discovery.md) | none      | partly   |

**Start:** demo seed · signed in as Owner · at `/settings?open=source-of-truth`
**Setup:** `curl -X POST localhost:9511/unreachable`

| #   | Do                                  | Expect                                                                                                                     |
| --- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "Refresh now" in "Instances" | An instance line reads "failed: ..." and "last read ..." with the time of the last good read                               |
| 2   | Go to `/estate/devices`             | The page says which source failed and when it last answered (GAP-L2-10: the Devices page says nothing; only Settings does) |

**Reset:** `curl -X DELETE localhost:9511/unreachable`, then "Refresh now"
**Notes:**

---

### C11-S1 Engines list

| Use case  | Actor | Help note | e2e today       | Automate |
| --------- | ----- | --------- | --------------- | -------- |
| UC-C11 S1 | Owner | estate    | engines.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate` · window at least 1440 px wide
**Setup:** none

| #   | Do                                          | Expect                                                                                                                     |
| --- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "Context engines" in the Estate tree | `/estate/engines` opens; heading "Context engines"; the line "2 engines, 2 adapters. Every question searches all of them." |
| 2   | Read the table "Context engines"            | Columns "Engine", "Adapter", "State", "Last search latency", "Versions", "Citations, 7 days", "Needs you"                  |
| 3   | Read the rows                               | `docs` with adapter "akashic"; `notes` with adapter "source-mcp" and a "personal" tag                                      |
| 4   | Read the tree group                         | "Context engines" with `docs` and `notes, personal`                                                                        |

**Reset:** none
**Notes:** The use case also names wikis; the demo shows only the two engines above.

---

### C11-S2 One engine

| Use case  | Actor | Help note | e2e today       | Automate |
| --------- | ----- | --------- | --------------- | -------- |
| UC-C11 S2 | Owner | estate    | engines.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/engines/notes`
**Setup:** none

| #   | Do                                                 | Expect                                                                                                       |
| --- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 1   | Read the head                                      | Heading `notes`; a personal tag; breadcrumb "Estate", "Context engines"                                      |
| 2   | Read the Overview                                  | A card "Try a search" first, then the engine facts, then three capability rows "Search", "Fetch", "Versions" |
| 3   | Fill "Search notes" with `spare disk`, press Enter | A hit row shows with "on fetch"; a line says hits are fused with other engines' results in an answer         |
| 4   | Choose "Retrieval"                                 | `/estate/engines/notes/retrieval` opens with citation counts per day                                         |
| 5   | Choose "Health"                                    | A 24-hour strip with a text equivalent                                                                       |
| 6   | Choose "Changes"                                   | `.../changes` opens                                                                                          |

**Reset:** none
**Notes:** The use case names "Overview (corpus)"; the demo engine says "This engine does not report its corpus."

---

### C11-S3 Engine down

| Use case  | Actor | Help note | e2e today       | Automate |
| --------- | ----- | --------- | --------------- | -------- |
| UC-C11 S3 | Owner | estate    | engines.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/estate/engines/docs`
**Setup:** `curl -X POST localhost:9501/down`

| #   | Do                                                                                        | Expect                                                                                                          |
| --- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 1   | In "Search docs" search `restore 1`, then `restore 2`, then `restore 3` (Enter each time) | Each search shows an alert starting "Failed after"                                                              |
| 2   | Reload the page                                                                           | A banner says "3 searches in a row" failed, with "newest error code unreachable" and "Answers go on without it" |
| 3   | Read the tab row                                                                          | A small dot on "Overview"                                                                                       |
| 4   | Go to `/inbox/engine.unreachable%3Adocs`                                                  | "docs is not answering"; "Error code: unreachable"; "3 failed searches in a row"                                |
| 5   | Go to `/ask`, ask `Where is the restore runbook?`                                         | The answer's source line reads "Could not be reached: docs"                                                     |

**Reset:** `curl -X POST localhost:9501/up`, then on `/estate/engines/docs` choose "Test the connection" until it says "it answered"
**Notes:**

---

### C12-S1 Propose

| Use case  | Actor | Help note | e2e today            | Automate |
| --------- | ----- | --------- | -------------------- | -------- |
| UC-C12 S1 | Owner | estate    | provisioning.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate/nodes/node-b`
**Setup:** none

| #   | Do                                                       | Expect                                                                                                           |
| --- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| 1   | Choose "New VM" in the head                              | `/provision` opens; heading "New VM"; a form "New VM"                                                            |
| 2   | Fill "Name" with `manual-vm`                             | The help reads "Lower-case letters, digits and dashes."                                                          |
| 3   | Set "Node" to `node-b` and "Template" to `demo-template` | Both selected                                                                                                    |
| 4   | Set "Cores" to `2` and "Memory (MiB)" to `2048`          | Both filled                                                                                                      |
| 5   | Choose "Preview"                                         | A region "Preview" shows "1 to add", the rendered file with `manual-vm`, and the cloud-init; no "BEGIN" key text |
| 6   | Choose "Open draft PR"                                   | A card asks you to confirm                                                                                       |
| 7   | Choose "Confirm"                                         | The card settles; `/inbox` has an item for `manual-vm` with a "Review pull request" link                         |

**Reset:** continue to C12-S2
**Notes:** Write down the pull request number from the item's link; C12-S2 needs it.

---

### C12-S2 Merge, then plan

| Use case  | Actor | Help note | e2e today            | Automate |
| --------- | ----- | --------- | -------------------- | -------- |
| UC-C12 S2 | Owner | estate    | provisioning.spec.ts | partly   |

**Start:** C12-S1 done · signed in as Owner · at `/agents#schedules`
**Setup:** `curl -X POST localhost:9510/pulls/<number>/merge` (use the number from C12-S1)

| #   | Do                                                                                                                                  | Expect                                                                                      |
| --- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| 1   | Choose "New schedule"; fill "Title" `VM proposals`; "Job" `vm-proposals.read`; "Every" `1`; "Unit" `days`; choose "Create schedule" | The schedule is listed                                                                      |
| 2   | Choose "Run now" on the new schedule                                                                                                | The run starts                                                                              |
| 3   | Open the proposal from the Inbox (`/estate/vms/proposals/<id>`)                                                                     | The state word reads "Merged, not applied"; a button "Plan apply"                           |
| 4   | Choose "Plan apply"                                                                                                                 | A plan page opens                                                                           |
| 5   | Choose "Approve and run"                                                                                                            | Status "applied"                                                                            |
| 6   | Go back to the proposal                                                                                                             | The state word reads "Provisioned"; the VM `manual-vm` is in the `node-b` card on `/estate` |

**Reset:** a VM cannot be removed in the app; restart the demo before the next full run
**Notes:**

---

### C12-S3 Invalid input

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-C12 S3 | Owner | estate    | none      | yes      |

**Start:** demo seed · signed in as Owner · at `/provision`
**Setup:** none

| #   | Do                                                                   | Expect                                                                     |
| --- | -------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| 1   | Leave "Name" empty and choose "Preview"                              | The field shows "A value is required"; no preview                          |
| 2   | Fill "Name" with `Bad_Name`; choose "Preview"                        | The field is refused with a message from the server (write down the words) |
| 3   | Fill "Name" with `manual-bad`; set "Cores" to `99`; choose "Preview" | "Cores" is refused (the demo allows 1 to 8)                                |
| 4   | Go to `/inbox`                                                       | No item for `manual-bad`; no pull request opened                           |

**Reset:** none
**Notes:**

---

### C12-S4 Pull request closed unmerged

| Use case  | Actor | Help note | e2e today | Automate |
| --------- | ----- | --------- | --------- | -------- |
| UC-C12 S4 | Owner | estate    | none      | partly   |

**Start:** demo seed · signed in as Owner · at `/provision` · a proposal `manual-closed` open (do C12-S1 with that name, node `node-b`)
**Setup:** `curl -X POST localhost:9510/pulls/<number>/close` (the number from the proposal's pull request link)

| #   | Do                                                                  | Expect                                                                                             |
| --- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 1   | On `/agents#schedules` choose "Run now" on the schedule from C12-S2 | The run finishes                                                                                   |
| 2   | Open the proposal `/estate/vms/proposals/<id>`                      | The state word reads "Closed without merging"                                                      |
| 3   | Read under the head                                                 | "The pull request was closed without merging, so nothing will be applied."; no "Plan apply" button |

**Reset:** restart the demo
**Notes:** If the schedule from C12-S2 does not exist, create it as in C12-S2 step 1.
