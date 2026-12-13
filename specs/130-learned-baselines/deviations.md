# Deviations: spec 130 (TASK-103)

Where the spec left a detail open (or the code made the literal reading impossible), what was
chosen and why. Numbered; the simplest option consistent with the existing patterns.

1. **`month` joins the hypervisor port's `MetricTimeframe`.** The port had `hour | day | week`; R2
   needs `month`. The port type gained it (the fake hypervisor serves 30 days of 30-minute points,
   the Proxmox adapter already passes the value through). The contracts' `METRIC_TIMEFRAMES`, and so
   the UI and the MCP tools, are unchanged: only the history adapter asks for `month`.
2. **A signal is `cpu` or `events:<kind>`.** The spec says "`cpu` or `events` with a Timeline
   kind". On the port the kind rides in the signal string so `series(subject, signal, ...)` keeps
   the five arguments the spec gives. In the alerts file it stays `signal: events` plus `event`.
3. **The rollup is a ring, not a table that is pruned.** The record store has no delete. Points are
   one `history-point` record per subject, signal and slot (`hour number mod retentionDays*24`),
   overwritten by compare-and-set; a read ignores a slot whose hour is older than the retention. The
   new record type needs `conditionalWrite` (startup check) and is routed to the built-in store
   (`record-types.ts`). No migration: the Postgres store keeps every type in one table.
4. **`covers` is synchronous and reads nothing.** It decides from the subject key and the
   instance's configuration (a hypervisor instance covers `vm:<id>` and `node:<name>` when the
   adapter declares the capability). A subject the source then does not know reads as `NotFound`
   and the detector is silent with that reason; it does not fall through to the rollup.
5. **The rollup counts events from the Timeline when first asked, then keeps them.** Hours not yet
   stored are counted in one paged Timeline read and written (zeros included). Because the Timeline
   is already stored, an `events` detector has the whole window at once and is never "collecting"
   beyond the Timeline's own reach. `cpu` points are the mean of the readings taken at each
   health poll; a partial hour is written at most every 10 minutes, so a restart loses at most that.
6. **A quiet baseline hour reads `up`, not silent.** "Not judged" (SC1) is a normal state of a
   quiet subject, so the reason says it ("too quiet to judge") and the check is up.
7. **A missing reading in the judged window is silent.** An hour without a value (or a baseline
   with no past week) is "No reading for ..." and silent, never up and never down.
8. **Reads are cached per hour; a failed read for five minutes.** The router keys on subject,
   signal and window, so a source sees one read an hour per detector. A failure is remembered for
   five minutes so a down source is not hit by every health poll.
9. **`DetectorDeps` gains `timeZone` and `history`.** `history(subjectKey, signal, from, to)`
   returns `{ ok, source, points } | { ok: false, source, reason }` rather than throwing, so the
   kind reports the reason and the serving source in one place.
10. **The API route is `GET /api/alerts/detectors/:name/baseline?entity=<the detector's entity>`.**
    The path cannot name the entity, so the caller passes it and the route refuses a mismatch
    (404 `alerts.unknown_detector`); `resourceOfPath` maps the query entity, so a person scoped to
    one entity reads only that entity's detectors. A new registry code `alerts.unknown_detector`
    (404) serves the operation and the route.
11. **The config key is `metricsHistory`.** `Config.history` already holds the forge history source
    (spec 070, `IP_HISTORY_REPOS`). The new variables are `IP_HISTORY` and `IP_HISTORY_ROLLUP_DAYS`.
    They are plain settings: the manifest's `settings` map carries them and `docs/deploy.md` has
    their rows; no realm section is added (the realm tests did not ask for one).
12. **Demo control port 9512, `IP_HISTORY_CONTROL_PORT`.** 9511 is taken by another open branch;
    9512 is not used in `e2e/`, `deploy/compose.demo.yaml` or any branch checked. The demo detector
    watches VM 9002; `IP_HISTORY=fake` is set in the demo compose file and is also the default when
    `IP_ALERTS=fake` leaves `IP_HISTORY` unset. The fake history lives in `packages/health-fake`
    (no new package).
13. **Inbox-only is decided per group.** The alert service skips the push for a group whose open
    members are all detector checks of detectors with `push: false` and that holds no firing alert.
    A group that also holds an alert or another check still pushes (for that member).
14. **The MCP goldens did not change.** The goldens are built without an alert service, and
    `get_detector_baseline` needs one, so it is not in them. They were regenerated twice and
    formatted; the diff was empty. The tool-count tests in `packages/core/test/tool-sets.test.ts`
    (82 default tools; 40 with alerts) are updated.
15. **The Health report finds learned detectors through `GET /api/alerts/detectors`.** The check
    view has no kind for a detector, so the report reads the detector list once per half minute and
    draws the chart under the checks whose names are learned detectors.
16. **`beszel` history reads through a client shared with the metrics source.** The PocketBase
    sign-in and paging moved from `packages/metrics-beszel/src/index.ts` to `client.ts`; the
    source's behaviour and its tests are unchanged.
17. **Verified here:** unit, contract (memory, Beszel fixture, Proxmox fixture, fake), API and web
    tests. Unrun here unless stated in the task's final report: the Postgres contract run (needs
    Docker) and the e2e walk (needs the demo stack).
