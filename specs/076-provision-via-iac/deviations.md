# Deviations and judgment calls: spec 076, phases 1 to 6 (T001 to T014)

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

## Phase 4 (T011)

- **D21. Where the terraform keys live.** `apply`, `planTtlSec` and `planDir` belong to the runner,
  not to one workspace (the adapter has one `apply` flag and one plan store), so they sit in a
  top-level `terraform` object of the IaC file: `{ "terraform": { "apply": true, "planTtlSec": 600,
  "planDir": "/var/lib/infra-plane/plans" } }`. `applyTimeoutSec` and `copyExclude` are workspace
  keys, as the adapter has them. `apply` defaults to false, so an existing file cannot start
  applying.
- **D22. Profile checks at start-up.** A profile is parsed on its own, so a problem names
  `profiles[i] "<id>"`, the field path and `docs/provisioning.md`. A profile must name a workspace
  of the same file and a repository listed in `IP_CHANGE_REPOS` (a pull request needs the write
  token). A missing template is not a start-up error (the forge is not read at start-up): the
  profile is listed as unavailable with the path, as the service already does.
- **D23. Merges are read with the change token.** The history side of `IP_HISTORY_REPOS` is not
  required: pull request state is read through `createGithubForge` with `IP_HISTORY_*` when set,
  else with the `IP_CHANGE_REPOS` token and API root, so one write token is enough for a profile.
- **D24. The web form's confirm card.** `POST /api/provisioning/propose` prepares the card through
  `createVmProposer` (core), a copy of spec 075's `createImageBumpProposer` for `vm_propose`: a
  one-turn conversation of the operator holds the pending confirmation; the existing confirm
  route settles it. `vm_propose` gained no new input.
- **D25. The demo has its own forge pair.** `IP_IAC=fake` builds a demo change forge
  (`createDemoForgeChange`, now also holding the demo VM and cloud-init templates) and an empty
  fake history forge, not the capture wiring's, so provisioning pull request numbers start at 1 and
  do not collide with the demo history's pull requests. Merging is `ProvisioningDemo.merge`: it
  records the pull request merged in the history fake with merge commit `demo-merge-<n>` and
  commits the file into the fake checkout. `IP_PROVISIONING_CONTROL_PORT` (demo compose: 9510)
  exposes `POST /pulls/<n>/merge` and `/close`; it is refused without `IP_IAC=fake`.
- **D26. Demo apply.** The fake runner's `onApply` reads `name`, `node`, `cores` and `memory` from
  the rendered demo file and calls `addVm` on the shared fake hypervisor. The demo profile lives in
  `apps/server/src/provisioning-wiring.ts`; its workspace is the demo runner's `compute`.
- **D27. Runners are shared.** The drift checks and provisioning use the same runner instances
  (`buildDriftChecks` takes `runners`), so a demo apply and a drift check see one checkout.
- **D28. API errors.** `audited` answers a `ProvisioningError` with its registry code (400 for
  `vm.field_invalid`, 409 for `vm.name_taken`, and so on) and `details.field`; without a profile
  the routes answer empty lists, and a preview or propose is 422 `unsupported`. The templates route
  is `GET /api/hypervisor/templates` answering `{ supported, templates }`.
- **D29. The vm-proposals.read schedule.** The job kind is offered with a profile; no schedule is
  created by default (as for every other job kind). An operator creates one on the Schedules page,
  and the quickstart and the e2e walk do the same, then "Run now".

## Phase 5 (T012)

- **D30. Routes.** The form is `/provision` (optional `?node=` preselects the node picker) and the
  proposal page is `/estate/vms/proposals/:id`, the address D18's Inbox link points at. The form is
  not a top bar section and has no tree column (like `/updates`), so it has no Tree button.
- **D31. "New VM" entry points.** A node page's header action (shown only when a profile exists)
  and a "New VM" link under the estate tree and in its drawer (one `GET /api/provisioning/profiles`
  read by the shell while the tree is shown). The top bar did not grow.
- **D32. Preview is explicit; any edit clears it.** The form never plans on typing (a plan costs
  an IaC run); changing a value, or the profile, drops the preview and any pending confirm card, so
  what is shown is always what "Open draft PR" would open. Required fields are checked before a
  round trip; every other refusal is the server's and names the field (`details.field`).
- **D33. Amber is drawn through the status badge.** The design-system token gate reserves amber for
  a fixed list of files, so "outside the new file" and "destroys or replaces" use the existing
  `Marker destructive` pill (status-badge.tsx), never a warn token in new files. The `iac-plan`
  preview in `packages/ui` now shows the counts line, a status line when the plan is risky, and a
  pill on each destroy or replace row.
- **D34. Templates on the node page.** The node layout loader reads `GET /api/hypervisor/templates`
  (failure leaves the section out); the Overview shows the section only when the hypervisor reports
  templates. Clone names come from the inventory; a clone the inventory does not list shows as
  `VM <id>`; lineage the hypervisor cannot report shows "unknown", never "none".
- **D35. "Plan apply".** The proposal page's button posts `iac.apply` with `{proposal}` to
  `/api/plans` and opens the plan page, where approve and apply are the operator's. The plan
  page itself needed no change beyond the preview table.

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
