# Research: provisioning through IaC

- **R1 OpenTofu unchanged.** OpenTofu keeps Terraform's CLI and machine-readable JSON UI
  (`-json` log lines, `show -json` plan representation), so the spec 073 adapter drives `tofu` by
  setting `binary`; no separate adapter. The JSON message types used: `planned_change`,
  `change_summary` (add/change/remove/import counts), `apply_start`, `apply_complete`,
  `apply_errored`, `diagnostic`. Field shapes are kept in one parsing module with fixtures.
- **R2 Speculative plan.** A plan in a temp copy with the overlay never writes state (plan does not
  persist refreshes) and runs with `-lock=false`; backend credentials come from the allowlisted env
  as in spec 073. A provider cache can be shared by `TF_PLUGIN_CACHE_DIR` when the operator sets
  it. Cost: one plan per preview; previews are debounced on the form (explicit "Preview" button).
- **R3 Saved plan apply.** `plan -out` then `apply <planfile>` applies exactly what was planned; the
  tool itself refuses a stale plan when state changed ("Saved plan is stale"), which maps to
  `iac.plan_stale`. The fingerprint (plan file sha-256 + revision) is also checked by the gate
  before running. Plan files hold sensitive values: kept in a private temp dir (mode 0700), deleted
  after apply or expiry, never stored in a record.
- **R4 Rendering.** `{{field}}` placeholders only (no logic); values escaped by format: HCL string
  escaping (`"`, `\`, `${` → `$${`, `%{` → `%%{`, newlines refused), JSON via `JSON.stringify`,
  YAML via the `yaml` package's scalar quoting. Numbers and bools are inserted bare after
  validation. Unknown placeholders fail profile validation at start-up (the template is read
  through `ForgeChangePort.readFile` at preview time and cached per base revision).
- **R5 Templates and lineage.** Proxmox marks templates with `template: 1` on `qemu` entries; a
  linked clone's disk references the base volume (`base-<vmid>-disk-N/...`), which gives lineage
  for linked clones only; full clones have none (shown as "unknown").
- **R6 One item per decision.** The proposal is one Inbox item from open to provisioned; once an
  `iac.apply` plan for its revision exists, the plan's item absorbs it.
