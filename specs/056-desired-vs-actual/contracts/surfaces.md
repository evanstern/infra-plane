# Surfaces: spec 056

- `GET /api/drift` → `DriftReport`; `GET /api/drift/:host/:stack` → `StackDrift` (404
  `drift.not_found`). Operator session.
- `GET /api/services/:name/disagreements` → `FactDisagreement[]`.
- Operation `get_drift { host?, stack? }` — read, agent-visible when a desired-state source is
  configured.
- Inbox kind `drift.detected` (This week), evidence = findings.
- Web: `/estate/reports/drift`; stack Changes tab section; service Docs tab section; Drift family
  pills; assist profile `estate.drift`.
- Config: `IP_DESIRED_STATE_FILE` (JSON: `{ sources: [{ id, adapter: "iac-dir" | "catalog" |
  "fake", role?, root?, patterns?, hosts? }] }`), `IP_DESIRED_STATE=fake`.
