# Gaps: lane 2 (areas C, I, L, M)

Where the app does not do what a use case says. Each entry: id, test, what the use case says, what
the code does, evidence. The walk-through decides each one: fix the app, change the use case, or
drop the scene.

### GAP-L2-1 Hygiene report has no link on the Estate page

- **Test:** C01-S1
- **Use case says:** the Estate page has links to the reports; the help note lists Storage, Expiry, Backups, Health, Drift, Hygiene and Logs.
- **Code does:** the "Reports" row links Backups, Health, Storage, Drift, Logs and (when a source exists) Expiry. There is no Hygiene link.
- **Evidence:** `apps/web/app/components/estate-reports-nav.tsx:10-30`; `docs/help/estate.md` ("Open a report").

### GAP-L2-2 The demo cannot show an empty catalogue

- **Test:** C01-S3
- **Use case says:** with no service catalogued the page says so and offers "Add a service".
- **Code does:** the empty text exists, but the demo always seeds four services and the app has no way to remove one, so the scene cannot be run on the demo. Also "Add a service" shows beside "Services" at all times, not only when empty.
- **Evidence:** `apps/web/app/routes/estate.tsx:~176-190` (empty text); `packages/catalog-file/src/demo.ts:7-60`.

### GAP-L2-3 No dot on the node's Health tab

- **Test:** C02-S4
- **Use case says:** the worn SSD shows as a check that needs attention, with a dot on Health.
- **Code does:** the node page passes no `flags` to the entity frame, so no tab shows a dot. (VM and stack pages do.)
- **Evidence:** `apps/web/app/routes/estate.nodes.$node.tsx:144-170` (no `flags`); compare `estate.stacks.$stack.tsx:106,190`.

### GAP-L2-4 Stopped VM console wording differs

- **Test:** C03-S5
- **Use case says:** Console says it needs a running VM.
- **Code does:** the Console button is disabled with the words "VM is stopped" beside it.
- **Evidence:** `apps/web/app/components/vm-console.tsx:34-38`.

### GAP-L2-5 The VM Docs tab lists runbooks, not documents cited by source

- **Test:** C03-S6
- **Use case says:** the Docs tab shows the documents that describe the VM, cited by source.
- **Code does:** the tab is "Runbooks": every runbook the sources hold, with a "Run" button. It shows only when a runbook exists. No document list or citation.
- **Evidence:** `apps/web/app/routes/estate.vms.$vmid.docs.tsx:11-13`; `apps/web/app/components/runbooks/entity-runbooks.tsx:36-48`; `estate.vms.$vmid.tsx:97`.

### GAP-L2-6 Console button is not role-aware

- **Test:** C04-S2
- **Use case says:** a viewer has no Console control.
- **Code does:** the button shows whenever the hypervisor adapter reports console support; no role check was found on the page or in the capability read. A refusal could come only after the confirm (not verified).
- **Evidence:** `apps/web/app/routes/estate.vms.$vmid.tsx:130`; `apps/web/app/components/vm-console.tsx:19`; `apps/api/src/api/vm-resources.ts:38`.

### GAP-L2-7 A 281-character note is truncated, not refused

- **Test:** C07-S4
- **Use case says:** 281 characters or a line break is refused.
- **Code does:** the note field has `maxLength` 280 and is a one-line input, so extra characters are dropped silently and a refusal never shows in the page. The server's refusal can be reached only through the API.
- **Evidence:** `apps/web/app/components/household/status-note-control.tsx:~99-105` (`maxLength={HOUSEHOLD_NOTE_MAX}`).

### GAP-L2-8 The demo model cannot set a note on request

- **Test:** C07-S5
- **Use case says:** the owner asks the assistant to set the note; it asks first, then sets it.
- **Code does:** the operation `set_status_note` exists (a record write the operator confirms), but the scripted demo model has no script that calls it, so the scene cannot run on the demo.
- **Evidence:** `packages/core/src/app/operations/household.ts:30-45`; no match for status notes in `packages/llm-fake/src` or `deploy/demo/llm.json`.

### GAP-L2-9 Devices list has no open ports

- **Test:** C10-S1
- **Use case says:** the list shows unknown devices with address, how they were seen and open ports.
- **Code does:** the columns are Device, State, Address, Seen by, Last seen. Open ports show only on the device's own page.
- **Evidence:** `apps/web/app/routes/estate.devices.tsx:74-82`; `apps/web/app/components/discovery/device-facts.tsx:26`.

### GAP-L2-10 A failing discovery source is not shown on the Devices page

- **Test:** C10-S6
- **Use case says:** the page says which source cannot be read and when it last answered.
- **Code does:** the Devices page says nothing about sources. Settings > Source of truth shows each instance with "last read ..." and "failed: ...".
- **Evidence:** `apps/web/app/routes/estate.devices.tsx:60-100`; `apps/web/app/components/settings/discovery-section.tsx:88-97`.

### GAP-L2-11 The idle-workload detector cannot be triggered on the demo

- **Test:** I02-S4
- **Use case says:** a workload that is up but doing nothing is flagged by the detector.
- **Code does:** the detector `demo-idle-worker` exists (CPU floor 1%, window 2m) but the demo workload reads 3.2% CPU and no control port changes it. The health fake has a control, but the demo does not start it.
- **Evidence:** `apps/server/src/alerts-wiring.ts:85-92`; `packages/health-fake/src/demo.ts:76`; `packages/health-fake/src/control.ts:27-31`; `grep startHealthControl apps/server/src` finds nothing; `deploy/compose.demo.yaml` publishes no health control port.

### GAP-L2-12 The demo has no way to make the notifier fail

- **Test:** I03-S2
- **Use case says:** the test push fails and says why.
- **Code does:** the fake notifier can fail in code (`failWith`, `failNext`) but the alerts control port exposes only heartbeat lapse and ping and the notifier count. The Settings text for a failed test exists.
- **Evidence:** `packages/notifier-fake/src/index.ts:35-37`; `apps/server/src/alerts-control.ts:1-8`; `apps/web/app/components/settings/notifications-section.tsx:~58-60`.

### GAP-L2-13 The demo cannot take the shop's check down

- **Test:** L01-S2
- **Use case says:** a check on the shop's stack goes down and the row says "Not working" with "since ...".
- **Code does:** the rollup does this (`householdStateOf`), but the demo has no control over its checks (see GAP-L2-11 evidence). Seeded states: shop and proxy up, dns has no check.
- **Evidence:** `packages/core/src/app/household/status.ts:55-66`; `packages/health-fake/src/demo.ts:27-28`.

### GAP-L2-14 The demo cannot make the shop flap

- **Test:** L01-S3
- **Use case says:** a flapping check reads "Slow".
- **Code does:** the mapping exists, but the only flapping demo check (`demo_metrics`) is on the `metrics` stack, which no household service uses, and there is no control (GAP-L2-13).
- **Evidence:** `packages/health-fake/src/demo.ts:38-44`; `packages/catalog-file/src/demo.ts:19-48`.

### GAP-L2-15 The upgrade timer is outside this repository

- **Test:** M03-S1
- **Use case says:** within 15 minutes of a new `:main` image the timer dumps the database, upgrades and waits for healthy.
- **Code does:** nothing in this repository defines the timer; only the by-hand steps are in `docs/deploy.md`. Unit name and log text not found.
- **Evidence:** `docs/deploy.md` "Upgrade" and "Back up and restore"; use case Grounding names the deployment repository.

### GAP-L2-16 How the timer reports an unhealthy upgrade is not in this repository

- **Test:** M03-S2
- **Use case says:** the timer reports the failure and the previous image can be restored from the dump.
- **Code does:** the restore steps are in `docs/deploy.md`; the report is not found here (label not found).
- **Evidence:** same as GAP-L2-15.
