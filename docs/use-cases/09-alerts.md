# I. Alerts

Alerts from the monitors already running come in, are grouped per entity, land in the Inbox and
are pushed to a phone. Detectors watch for what goes quiet.

## UC-I01 Receive an alert from a monitor

Actors: Monitor (sender); Owner; Notifier
Scenes:

- **S1 Firing alert (main).** The monitor posts to `/api/alerts/intake/<sender>` with its bearer
  token: a critical alert on `vm:9001`. It is accepted (202), grouped on the VM, an Inbox item
  appears, the notifier pushes it.
- **S2 Repeat.** The same alert id again updates the group; no second item, no second push.
- **S3 Resolved.** `status: resolved` closes the group; the item clears; the default route pushes
  "resolved".
- **S4 Bad token (failure).** 401; nothing recorded except the refusal.
- **S5 Too big or too fast (failure).** Over 256 KB is 413; over 60 a minute is 429.
- **S6 Suggest an incident.** A critical group lasting past the suggest time offers "Declare
  incident" (UC-B06 S2).

Grounding: `docs/alerts.md`, ADR-0030; e2e `alerts.spec.ts`.

## UC-I02 Notice what went quiet

Actors: Detectors; Owner
Scenes:

- **S1 Heartbeat lapses (main).** A job that should check in every period stops; the detector goes
  down; an Inbox item and a push say which and since when.
- **S2 Heartbeat returns.** A ping clears it.
- **S3 Learned baseline drops.** `vm:9002`'s last hours drop below its usual shape for that hour of
  the week; an Inbox item appears (no push); restoring clears it.
- **S4 Idle workload.** A workload is up but doing nothing; the detector flags it.

Grounding: `docs/alerts.md`, `docs/metrics-history.md`; e2e `alerts.spec.ts`,
`learned-baselines.spec.ts`.

## UC-I03 Check notifications are set up

Actors: Owner; Notifier
Scenes:

- **S1 See routes and test (main).** Settings > Alerts and audit > Notifications lists notifiers,
  routes, senders and detectors, one line each; "Send a test" pushes a test; "Details" shows what
  each can do or match.
- **S2 Notifier down (failure).** The test fails and says why.

Grounding: `docs/help/settings.md`; e2e `alerts.spec.ts`.
