# Deviations and judgment calls: spec 076, phases 1 to 3 (T001 to T010)

Each entry is a call the spec set left open or a place the build departs from its wording.

- **D1. `workspacePath` on a profile.** A profile gained `workspacePath` (default empty). `path`
  stays relative to the workspace root; the file in the pull request is `workspacePath/path`, so a
  workspace that lives in a repository subdirectory still works.
- **D2. Escaping per format.** HCL templates receive string content only (the template supplies
  the quotes): `\`, `"`, `${` and `%{` are escaped and control characters are refused. JSON and YAML
  templates receive the full encoded value. Cloud-init always renders as YAML. `{{secret:NAME}}`
  placeholders are left verbatim and never resolved.
- **D3. `revision` returns `{head, containsSince}`.** The port method answers "is the checkout at
  or after the merge revision" in one call, instead of returning a bare string.
- **D4. Terraform apply is opt-in.** The terraform runner offers `apply` only when its config
  says `apply: true` (default false), so an existing read-only deployment cannot start applying.
- **D5. Opaque plan handles.** `IacPlanHandle` carries `id`, `workspace`, `hash`, `expiresAt` and
  no path or content. The plan file sits in a private (0700) temp directory, and is deleted after
  an apply (whatever its outcome), a discard or expiry. A crash can leave a file behind until the
  directory is cleaned.
- **D6. Two new error words.** `IAC_RUN_ERROR_WORDS` adds `locked` and `stale` to the drift words.
- **D7. `iac.apply` params.** `proposal`, or `workspace` plus `revision`; an optional typed
  `reason`. A plan that destroys or replaces anything is `destructive` (approved on the plan page
  only, ADR-0022 item 8) and refused at plan time without `params.reason`.
- **D8. Fingerprint.** `revision` is the checkout HEAD when the plan was saved, so a moved
  checkout drifts; `planHash` is the saved plan's hash, read back from the step's stored handle;
  the plan target's `revision` is the merge commit. The counter is `target-counter:iac:<workspace>`.
- **D9. "Outside the new file".** For the confirm card, an update, delete or replace is outside
  the new file; creates are not. This is why a proposal with only creates needs no reason.
- **D10. Speculative plans include pending checkout changes.** The plan runs on a copy of the
  checkout with the overlay applied, so changes already pending in the checkout show up too.
- **D11. `refresh` reads only open proposals.** A merged, closed, provisioned or failed proposal
  is not re-read.
- **D12. Names are reserved by open, merged and failed proposals** (and by hypervisor VMs); a
  closed or provisioned proposal frees its name.
- **D13. `vm_propose` and the web form.** `vm_propose` is a `record` operation, so it runs only
  from the operator's confirm card. For the web form to confirm, the surface must hold a
  conversation answer (as spec 075 does); that belongs to phase 4 and 5.
- **D14. No blast radius for `iac.apply`.** An address like `module.vm.proxmox_vm.web` does not map
  to a catalog entity reliably, so the plan carries no blast radius. The preview table is the
  evidence. Revisit once the proposal records the VM name against the inventory.
- **D15. Task log lines are names and counts** (`start <addr> (<action>)`, a summary), never
  tool output; at most 5000 lines, as for other steps.
- **D16. Stale applies.** An apply the tool calls stale is recorded with outcome `stale`, leaves
  its proposal as it was, and makes no Timeline event; the plan itself ends `failed`.
- **D17. Proxmox template lineage covers linked clones only** (from `base-<vmid>-disk-` volumes);
  a full clone has no lineage, so `clones` is `null` when unknown.
- **D18. Inbox kind placement.** `vm.proposal` is appended after `secret.rotation-overdue`, as
  asked; the spec 057 test that asserted its kind was last now asserts second to last. It sits
  in `this-week`. Absorption is by a pending `iac.apply` plan whose target names the proposal
  (the proposal's own `applyPlanId` is only set once an apply has run). The "Plan apply" link
  points at `/estate/vms/proposals/<id>`, a web route phase 5 must provide.
- **D19. Timeline events** `vm.proposed`, `iac.applied` and `iac.apply-failed` have actor `system`
  because the records do not store who acted; the plan page (linked from the apply events) has the
  approver.
- **D20. The redaction test runs the real terraform adapter** against the fake script from the
  iac-terraform fixtures (reached by a relative path from `apps/server/test`), with a git-initialised
  workspace in a temp dir.

## What phase 4 must wire

- **Server config:** `profiles[]` in the IaC file (zod-validated with `provisioningProfilesSchema`),
  a demo profile for `IP_IAC=fake`, startup validation that names the key and the docs page when a
  profile is bad (unknown workspace, missing repo, unreadable template).
- **Terraform:** the `apply: true` runner key, `applyTimeoutSec`, `planTtlSec`, `planDir` and
  `copyExclude` workspace keys; document them in `docs/iac-runners.md` (including the
  `#keeping-the-checkout-current` section the `iac.behind` message links to).
- **Fakes:** wire the iac-fake `onApply` hook to `hypervisorFake.addVm` so an apply in the demo
  adds the VM to the shared fake hypervisor; give the fake forge a way to merge a pull request and
  `iacFake.commit(workspace, revision, files)` the merged file into the checkout.
- **Services:** build `createProvisioningService` and pass it as `provisioning` in
  `OperationServices`, as `iac: { provisioning }` in the gate options and as `provisioning` in the
  Inbox service options; pass the forge change port, the forge history port and the IaC runners.
  Register `createProvisioningEventSource(provisioning)` with the Timeline and
  `createVmProposalsReadJob(provisioning)` with the scheduler job registry, with a schedule for
  `vm-proposals.read`.
- **API routes:** `GET /api/provisioning/profiles`, `POST /api/provisioning/preview`,
  `GET /api/vm-proposals` and `GET /api/vm-proposals/:id`, `GET /api/hypervisor/templates`; answer
  `vm_propose`'s confirm card through a conversation for the web form (D13).
- **Web (phase 5):** the proposals page behind the Inbox links (D18), the `iac-plan` preview and
  `iac` target rendering already exist in `packages/ui`.
