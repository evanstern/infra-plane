---

number: 0121
title: Learned activity baselines read history in place; own hourly rollups only as a fallback
date: 2026-12-13
status: Accepted
tags: [architecture, alerts, detectors, metrics, ports]
---

# ADR-0121: Learned activity baselines read history in place; own hourly rollups only as a fallback

This ADR amends ADR-0030: detectors gain a `learned` kind, and infra-plane may now store hourly
rollups for the subjects of learned detectors whose source keeps no history.

## Context

Declared detectors (spec 059, ADR-0030) need a hand-set floor or window, and their samples live in
memory, so they restart empty. TASK-103 asks for baselines learned from history. Proxmox keeps
about a year of RRD history and Beszel keeps its own stats records, so most history already
exists. Homelab activity follows daily and weekly rhythms. Evan picked the recommended option on
all three cards on 2026-12-13 06:11Z: history in place with own rollups as a fallback, an
hour-of-week baseline over 4 weeks, and Inbox-only reports with push opt-in.

## Decision

1. **Metrics-history port.** Adapters: `hypervisor` (VM and node RRD), `beszel` (host and
   container stats), `rollup` (infra-plane's own hourly points in the record store) and `fake`.
   The first configured instance that covers a subject serves it; `rollup` is the fallback.
2. **Rollups only where needed.** infra-plane stores hourly points only for subjects of configured
   learned detectors that no other instance covers, with a retention (default 42 days).
3. **Detector kind `learned`.** The baseline for an hour of the week is the median of that hour
   over up to 4 past weeks, in the configured time zone. It flags when each of the last 2 hours is
   under 25% of baseline and the baseline is above a quiet floor. It judges only after 14 days of
   history and is silent until then. Every number is configurable per detector.
4. **Inbox only by default.** A failing learned detector makes an Inbox item but is not pushed
   unless the detector sets `push: true`.

## Consequences

- Most learned detectors work at once from existing Proxmox and Beszel history; others collect
  for two weeks first.
- infra-plane's database grows by at most one row per hour per fallback subject.
- A time-series database adapter (Prometheus, VictoriaMetrics) can join the same port later.
- Learned flags stay off the phone until the operator trusts a detector.
