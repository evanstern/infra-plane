# Quickstart: storage health (demo, `IP_STORAGE=fake`)

1. Start the demo with `IP_STORAGE=fake`: two fake instances (`nas-a`, `nas-b`), five shares, a
   fake mount probe with three client mounts on demo VMs, and 60 days of seeded samples (one share
   rising to fill in about 40 days).
2. The estate tree shows Shares grouped by `nas-a` and `nas-b`; Settings lists both instances.
3. The filling share's page shows the chart with the dashed forecast and the fill date; the Inbox
   has "… will fill around <date>" under This week.
4. Demo control: make one mount stale. Its share's Health tab and the VM's show the check down.
5. Choose Remount: a plan appears; approve it; the mount reads `ok`; the Timeline has
   `storage.remount`.
6. `/estate/reports/storage` lists every share, volume and VM disk with state and fill date.
