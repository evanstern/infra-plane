# Metrics history: where learned detectors read their baseline

A `learned` detector (`docs/alerts.md`) compares the last hours of a subject with what it usually
does at that hour of the week. That needs hourly history. infra-plane reads it where it already
lives and keeps its own copy only where nothing else does. The decision is
[ADR-0121](adr/0121-learned-baselines-and-metrics-history.md); the design is
`specs/130-learned-baselines/`.

The history port is read-only. Every adapter reads hourly points (`cpu`: mean CPU percent;
`events`: a count) and never writes to the source.

## Choosing sources: `IP_HISTORY`

`IP_HISTORY` lists the instances. It is a comma list of kinds (`hypervisor,beszel,rollup`; each
word is a kind and its name) or a JSON list when you need names or two of a kind:

```
IP_HISTORY=hypervisor,beszel,rollup
IP_HISTORY=[{"name":"pve","kind":"hypervisor"},{"name":"bz","kind":"beszel","source":"beszel-example"},{"name":"own","kind":"rollup"}]
```

For each learned detector the first instance that covers its subject serves it, in this order:
`hypervisor`, `beszel`, then others, `fake` (demo), and `rollup` last as the fallback. Settings,
Notifications shows which instance serves each detector. With `IP_HISTORY` unset, a deployment
with a learned detector gets the `rollup` alone. In the manifest, put it under `settings`
(`docs/adopting.md`); a list there is joined with commas.

`IP_HISTORY_ROLLUP_DAYS` (default `42`) is how long the rollup keeps its points.

## `hypervisor`

- **Config:** `hypervisor` in `IP_HISTORY`. It reads through the hypervisor already configured
  (`IP_HYPERVISOR`); no new credential.
- **Covers:** `vm:<id>` and `node:<name>` for `signal: cpu`. Nodes need the hypervisor's
  node-metrics capability.
- **Retention:** Proxmox keeps about a year in its RRD. infra-plane reads the `month` timeframe:
  about 30 minutes a point for 30 days, averaged to hours. A Proxmox release that still uses the
  older RRD layout serves 12-hour points for a month, which leave hours without a reading, and the
  detector stays silent for them; use `rollup` there.
- **Verify:** Settings, Notifications shows the detector's state and `History from <name>`. A
  detector that says `Collecting: N of 14 days` has less history than `minHistory`.

## `beszel`

- **Config:** `beszel` in `IP_HISTORY`. It reuses the credentials of the Beszel source in
  `IP_HEALTH_SOURCES_FILE` (`docs/health-sources.md`); with several, set `source`. Start-up refuses
  it when there is none.
- **Covers:** `host:<name>` (the host's CPU from the `system_stats` collection) and
  `container:<host>/<name>` (from `container_stats`) for `signal: cpu`.
- **Retention:** Beszel keeps stats records at several resolutions and expires each by age: `1m`
  for 1 hour, `10m` for 12 hours, `20m` for 1 day, `120m` for 7 days and `480m` for 30 days.
  infra-plane reads every type that overlaps the window and takes, for each hour, the finest type
  that covers at least half of it. The oldest week therefore comes from 8-hour records, and a
  baseline over more than 30 days has nothing older to read.
- **Verify:** as for `hypervisor`. A host that Beszel does not know reads as `NotFound` and the
  detector is silent with that reason.

## `rollup`

- **Config:** `rollup` in `IP_HISTORY` (or by default). Keep `IP_HISTORY_ROLLUP_DAYS` at least as
  long as `weeks` (a baseline over 4 weeks needs 28 days; the default is 42).
- **Covers:** every subject, so it is the fallback. It records only the subjects of learned
  detectors that no other instance covers.
- **What it writes:** one point per subject, signal and hour in the record store (`history-point`
  records, a ring of `IP_HISTORY_ROLLUP_DAYS * 24` slots per subject: a new hour replaces the hour a
  retention ago, so the table never grows past the ring). `cpu` points are the mean of the readings
  the metrics sources gave inside the hour (taken every health poll). `events:<kind>` points are
  counted from the Timeline the first time they are asked for and then kept.
- **Retention:** the ring; points older than the retention are not read.
- **Verify:** a new learned detector on the rollup shows `Collecting: N of 14 days` and counts up
  one day a day. Events detectors have history at once, as far back as the Timeline reaches.

## `fake` (demo)

`fake` generates a deterministic weekly-shaped series for the demo's `vm:9002` from the clock, with
21 days of history at start, and a control call (`IP_HISTORY_CONTROL_PORT`) that makes the subject
drop. Not allowed when `NODE_ENV=production`.

## Adding another source

A time-series database (Prometheus, VictoriaMetrics) joins as one more adapter on the same port
(`packages/core/src/ports/metrics-history.ts`): `covers(subject, signal)` and `series(subject,
signal, from, to, deadline)`, tested with the shared contract suite.
