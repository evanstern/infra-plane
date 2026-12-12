# Surfaces: spec 058

- `POST /api/plans` / `plan_change` accept `stack.deploy { host, stack, revision? }` and
  `stack.rollback { host, stack, revision }`; approve and apply as built; apply streams via the
  existing task-log stream.
- `GET /api/deploys?stack=<host>/<stack>` → `DeployRecord[]` newest first.
- Operation `list_deploys { host, stack }` — read.
- Inbox kind `deploy.failed` (Cannot wait).
- Timeline events: `deploy.started`, `deploy.succeeded`, `deploy.failed`.
- Web: Deploy action (stack header), plan previews, Changes tab deploy history with rollback.
- Config: `IP_DEPLOY_FILE` (JSON `{ runners: RunnerConfig[] }`), `IP_DEPLOY=fake`.
