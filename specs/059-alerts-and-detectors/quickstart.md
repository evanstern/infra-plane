# Quickstart: alerts and detectors (demo stack, `IP_ALERTS=fake`)

1. Start the demo (`IP_ALERTS=fake`): the fake notifier, one `generic` sender `demo` (token
   `demo-token`), a default route to the fake notifier, and one detector of each kind on demo
   entities.
2. `POST /api/alerts/intake/demo` a firing critical alert on a demo VM three times: one Inbox item
   "Cannot wait", one fake push, count 3.
3. Post a second alert on the same VM: the same item lists two alerts; no new push.
4. Post both resolved: the item disappears; with `sendResolved` one resolved push.
5. Let the demo heartbeat detector lapse (demo control: advance its last ping): the Health report
   shows `detectors:<name>` down; an Inbox item and a push follow.
6. Settings → Notifications lists the fake notifier, route, sender and three detectors; "Send a
   test" records a test push.
7. Timeline filtered to `alert.fired` shows the alerts.
