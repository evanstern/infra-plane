# Research: scheduled drift detection

- **R1 Refresh-only plan.** `terraform plan -refresh-only -detailed-exitcode -json -input=false
  -no-color -lock=false` exits 0 (no changes), 2 (drift) or 1 (error). With `-json`, drifted
  resources arrive as `{"type":"resource_drift","change":{"resource":{"addr":...},"action":...}}`
  lines. OpenTofu keeps the same flags and message types. Decision: parse `resource_drift` lines;
  keep `addr`, `action`, and changed attribute names when present; never keep `before`/`after`
  values. Exit 2 with no parsed drift lines is reported as drift with "details unavailable".
  `-lock=false` because a read must not block an operator's apply; documented.
- **R2 Credentials.** Providers read credentials from env vars (e.g. a Proxmox API token). The
  workspace names env vars in `env` (allowlist); values come from the deployment environment, which
  is filled from Vaultwarden. Values are redacted from output by the exec core.
- **R3 Config drift source.** spec 058 runners already make `check-diff`; the check calls
  `preview(req, "check-diff")` with the stack's last successful deploy revision. No new runner code.
- **R4 Reconcile target.** The declared revision is the desired-state source's current revision
  (spec 058 D4). If it equals the last deployed revision and the stack still drifts, the plan
  redeploys the same revision (restores on-host state).
- **R5 Overlap.** A stack with a deploy in progress (open apply) is skipped as `deploying`.
- **R6 In-app setting.** Operator rule 2026-12-12: settings configurable in app and/or config. A
  `reconcile-setting` record per stack wins over the config list; absence means config decides.
