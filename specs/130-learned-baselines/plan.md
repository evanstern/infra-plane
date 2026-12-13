# Plan: spec 130 (TASK-103)

- **D1.** Port + contract suite: `packages/core/src/ports/metrics-history.ts` (shape of
  `ports/metrics-source.ts`).
- **D2.** Adapters: `hypervisor` and `rollup` in core (`app/history/`), `beszel` in
  `packages/metrics-beszel` (research.md: Beszel record types and retention, from its source),
  `fake` in a small package or an existing fake package (record the choice).
- **D3.** Detector kind `learned` in `app/detectors/kinds/learned.ts`; registry entry; contracts
  schema for the alerts file; `DetectorDeps.history`; hourly cache; source choice (R3).
- **D4.** Routing: a detector check with `push: false` makes an Inbox item and skips notifiers.
- **D5.** Server: `IP_HISTORY`, `IP_HISTORY_ROLLUP_DAYS`, wiring through buildDomainServices AND
  index.ts into createApp; realm manifest section if its coverage test asks; demo learned
  detector on the fake with a control call (next free port after the ones in use).
- **D6.** Operations `get_detector_baseline`; MCP goldens; tool counts.
- **D7.** Web: Settings detector row and Health report entry with a two-series chart and the
  serving source.
- **D8.** Docs (alerts.md, metrics-history.md, deploy.md); e2e.
