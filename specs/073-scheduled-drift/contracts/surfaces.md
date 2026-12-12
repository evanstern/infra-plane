# Surfaces

- Job kind `drift.check` (effect `record`, input `{}`); offered when a desired-state source or an
  IaC workspace is configured.
- `GET /api/drift-checks?limit=` → latest checks (summary); `GET /api/drift-checks/:id` → one.
- `GET /api/drift` gains `lastCheck` {id, finishedAt, outcome} and `workspaces[]`.
- `PUT /api/stacks/:host/:stack/reconcile` {enabled} (operator only, CSRF) → setting + effective
  value and its source (`setting`|`config`|`off`).
- Operations: `get_drift` (extended), `list_drift_checks` (read). No reconcile or apply operation.
- Inbox: `drift.detected` evidence gains `evidence: ("stack"|"config")[]`; new `iac.drifted`
  (group this-week) per drifted workspace, linking to the Drift report Infrastructure section.
- Config: `IP_IAC_FILE` (JSON: `workspaces[]`, `reconcile[]`), `IP_IAC=fake`.
