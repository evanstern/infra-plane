# Spec 130: Learned activity baselines (TASK-103)

**Status:** ready · **Task:** TASK-103 · **ADR:** ADR-0121 (Accepted)
**Operator picks (2026-12-13 06:11Z, all = recommended):** history read in place, with
infra-plane's own hourly rollups only where a source keeps none; an hour-of-week baseline over 4
weeks that flags after 2 hours under 25% of usual and judges only after 2 weeks; a drop is an
Inbox item only, with push opt-in per detector.

## Why

The declared detectors of spec 059 need the operator to know each subject's normal level (an
activity floor, a freshness window). Activity in a homelab follows daily and weekly rhythms:
nightly backups, evening media, weekday sync jobs. A learned baseline flags "this is much quieter
than it usually is at this hour" without a hand-tuned floor. Today detector samples are memory
only (ADR-0030; they restart empty), so learning needs history. Proxmox (RRD) and Beszel already
keep history; copying it adds little. Evan's rule: a port with adapters, chosen in config.

## User stories

1. **Declare a learned detector (P1).** In the alerts file, a detector of kind `learned` names a
   subject (`entity`, `host` or `container` as `activity` does) and a signal (`cpu` or `events`
   with a Timeline kind), with optional `weeks` (4), `dropPct` (25), `sustain` (2h),
   `minHistory` (14d), `floorPct` (0.5, below which a baseline hour is too quiet to judge) and
   `push` (false).
2. **Collecting until it can judge (P1).** With less than `minHistory` of history, the check is
   silent with "collecting: N of 14 days". It never reads as up before it can judge.
3. **Flag a drop (P1).** When each of the last `sustain` hours is below `dropPct`% of its
   hour-of-week baseline (the median of that hour across up to `weeks` past weeks), and those
   baselines are above `floorPct`, the check is down: "Activity 3% of usual for Tue 21:00-23:00
   (usual 40%, now 1.2%)". A stopped workload is not a drop (the runtime state says so, as for
   `activity`).
4. **Inbox only (P1).** A failing `learned` detector becomes an Inbox item (When you can) like any
   detector, but it is not pushed unless the detector sets `push: true`. Routes do not apply to it
   until then.
5. **See the baseline (P2).** The detector's row in Settings and its Health-report entry show the
   last 24 hours against the baseline (a small two-series chart using the design system's chart
   tokens), and where the history came from.
6. **Agents can read (P3).** `get_detector_baseline` (read, default tool set) returns a learned
   detector's baseline by hour-of-week, the recent hours and its state.

## Requirements

- **R1. Metrics-history port.** `packages/core/src/ports/metrics-history.ts`: one object per
  configured instance, kind `hypervisor` | `beszel` | `rollup` | `fake` | later others.
  `covers(subjectKey, signal)` says whether it can serve a series; `series(subjectKey, signal,
  from, to, deadline)` returns hourly points `{ hour: Date, value: number | null }` (value = mean
  CPU % for `cpu`, count for `events`). PortError codes as the other ports; no credential in a
  message. Contract suite.
- **R2. Adapters.**
  - `hypervisor` (in core, wrapping the hypervisor port): `vm:<id>` and `node:<name>` CPU from
    `vmMetrics` / `nodeMetrics` with the `month` timeframe (Proxmox RRD, ~30 min points), averaged
    to hours. Needs the `nodeMetrics` capability for nodes; VMs use `vmMetrics`.
  - `beszel` (in `packages/metrics-beszel`): host CPU from the `system_stats` collection and
    container CPU from `container_stats`, choosing the record type that covers the window (check
    Beszel's record types and retention against its source and record the finding in
    research.md), averaged to hours. Same credentials as the existing Beszel metrics source.
  - `rollup` (in core, over the record store, memory + postgres): infra-plane writes one hourly
    point per subject and signal for learned detectors whose subject no other instance covers,
    from the detector service's own samples (`cpu`) and from Timeline events (`events`, counted
    per hour; Timeline is already stored, so `events` can also be computed directly and the
    rollup only caches it). Retention `IP_HISTORY_ROLLUP_DAYS` (default 42). Records only for
    subjects of configured learned detectors.
  - `fake`: deterministic weekly-shaped series from the injected clock, with a control call that
    makes one subject drop (demo and e2e).
- **R3. Choosing a source.** For each learned detector, the first configured instance whose
  `covers` is true serves it, in the order `hypervisor`, `beszel`, `fake`, then `rollup` as the
  fallback. The detector records which one serves it (shown in Settings).
- **R4. Detector kind `learned`.** A new module in `packages/core/src/app/detectors/kinds/`,
  registered in the kind registry. `DetectorDeps` gains `history(subjectKey, signal, from, to)`.
  Baseline per hour-of-week = median over the available past weeks (at most `weeks`), in the
  configured time zone (`IP_TIMEZONE`). State rules per user stories 2 and 3; an unreadable history
  source is silent with the reason. Evaluation keeps the detector service's interval; series are
  cached per hour so a source is read at most once an hour per detector.
- **R5. Inbox only.** The detector check carries `push: false` unless the detector says otherwise;
  alert routing (spec 068) skips the notifier for a check whose detector has `push: false` and
  still makes the Inbox item. Document the rule in docs/alerts.md.
- **R6. Config.** The `learned` kind is read from the existing alerts file (no new `IP_*_FILE`),
  schema-checked like the other kinds. `IP_HISTORY` (JSON list of instances or a short form
  `hypervisor,beszel,rollup`; unset = `rollup` only when any learned detector exists) and
  `IP_HISTORY_ROLLUP_DAYS`. If the realm manifest (packages/contracts/src/realm.ts) lists config
  sections, add what its coverage test asks for. The demo adds one learned detector on the fake
  source that a control call can drop.
- **R7. Operations and web.** `get_detector_baseline`; MCP goldens and counts. Settings detector
  rows and the Health report show the chart and the serving source for `learned` detectors.
- **R8. Docs.** docs/alerts.md: the `learned` kind, its fields and defaults, how the baseline is
  computed, collecting, the Inbox-only rule and `push`. docs/metrics-history.md: one section per
  adapter (config, what it covers, retention, verify). docs/deploy.md rows. ADR-0121.

## Success criteria

- **SC1.** Kind tests with the injected clock: collecting before 14 days; a weekly pattern with a
  quiet Sunday night is not a drop; a 2-hour drop to under 25% is down; a quiet baseline hour
  under `floorPct` is not judged; a stopped workload is not a drop; a history read failure is
  silent.
- **SC2.** Adapter tests: Proxmox RRD month series averaged to hours (fixture); Beszel stats
  records (fixture server) to hours; rollup writes and expires points (memory and postgres
  contract); source choice order.
- **SC3.** Routing test: a failing `learned` detector makes an Inbox item and no notifier call;
  with `push: true` it notifies.
- **SC4.** e2e on the demo: Settings shows the learned detector with its source and chart; a
  control call drops the fake subject; the Inbox shows the item; the demo notifier received no
  push for it.
- **SC5.** No live run is needed (all reads); turning it on in prod is a settings change for Evan.

## Out of scope

Learning thresholds for other check kinds; anomaly detection on memory, disk or network; an
external time-series database adapter (a later adapter on the same port); auto-creating learned
detectors for every subject.
