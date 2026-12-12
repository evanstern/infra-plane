# Surfaces: provisioning

- **Ports**: `IacRunnerPort` optional `speculativePlan`, `plan`, `apply`, `revision`; `describe()`
  adds `capabilities: { plan, apply, revision }`. `HypervisorPort` optional `listTemplates`,
  `listStorages`, `listBridges` behind `capabilities().templates` etc.
- **API**: `GET /api/provisioning/profiles` (fields with resolved enum options), `POST
  /api/provisioning/preview` (render + speculative plan), `GET /api/vm-proposals`, `GET
  /api/vm-proposals/:id`, `GET /api/hypervisor/templates`.
- **Operations**: `vm_preview` (read, all actors), `vm_propose` (record, operator-only, confirm
  card), `list_vm_proposals` (read); `plan_change` gains `iac.apply`.
- **Gate family** `iac`: action `iac.apply`; previews counts and address table; risky on
  destroy/replace.
- **Inbox kind** `vm.proposal`; **job kind** `vm-proposals.read`.
- **Timeline**: `vm.proposed`, `iac.applied`, `iac.apply-failed`.
- **Errors**: `vm.name_taken`, `vm.field_invalid`, `vm.template_missing`, `iac.behind`,
  `iac.plan_stale`, `iac.plan_failed`, `iac.apply_unsupported`.
- **Web**: "New VM" on node pages and the tree; `/provision` form and preview; templates section on
  node pages; proposal evidence body; apply preview on the plan page.
