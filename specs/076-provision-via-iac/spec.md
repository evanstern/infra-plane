# Feature Specification: Provision a VM through IaC, by pull request and plan

**Feature Branch**: `claude/project-thread-ke5s57` (wave-3 runbook, lane C)

**Created**: 2026-12-12

**Status**: Draft

**Input**: Backlog TASK-63. "A new VM is a form that produces an IaC change as a pull request,
shows the plan, and applies after approval." Scope: provision via IaC (C6); clone and template
management, cloud-init preview (C7). Builds on the write gate, the forge adapter (TASK-53, spec
072), the hypervisor port and the IaC runner (TASK-60, spec 073: `terraform` adapter, binary
`terraform` or `tofu`, so OpenTofu is driven unchanged). The apply question was put once on the
W3-OC-1/OC-2 card; the operator chose "Draft PR, then apply by plan" on 2026-12-12: the form writes
the IaC change as a draft pull request with the plan shown; after the operator merges it, an apply
plan through the gate runs it, approved by the operator. Writes are built against fakes; a first
real apply on the hypervisor needs the operator's go-ahead (project rule and W3-OC-3).

## Context

Sources: the operator's answer and standing rules (ADR-0026 runtime-neutral; 2026-12-12
flexibility rule: more configuration, more adapters, fewer assumptions, documented for AI-guided
setup; TASK-104 rule: choices configurable in the app and/or by config); ADR-0009 (plan, approve,
apply); ADR-0061 (IaC runner, read only, "applying is a later slice, TASK-63, behind the gate");
ADR-0051 and spec 072 (`ForgeChangePort`, draft PRs, confirm card); spec 070 (`ForgeHistoryPort`,
PR state); spec 055 (blast radius); `docs/design/product/SPEC.md` §3.4 ("every external change is
a plan").

Terms:

- **Provisioning profile**: a named entry in configuration that says how a new VM becomes IaC: the
  IaC workspace (spec 073 id), the forge repository and base branch, the path pattern of the new
  file (for example `vms/{name}.tf` under the workspace's repository path), a **template file** in
  the repository with `{{field}}` placeholders, and the **fields** (name, type `string`|`int`|
  `enum`|`bool`|`list`, bounds, default, `enum` source `static`|`hv:nodes`|`hv:templates`|
  `hv:storages`|`hv:bridges`, help text). Nothing about a provider or a module is assumed: the
  template is the operator's own (any provider, any module).
- **VM proposal**: the form's result. A rendered file (the template with validated values), a
  cloud-init preview when the profile declares one (`cloudInit` template rendered the same way,
  shown read-only; secrets only as references), and a **speculative plan**: the IaC tool's plan of
  the workspace with the rendered file overlaid, summarised as counts and resource addresses with
  actions (names only, as in spec 073). Opening it creates a draft pull request (spec 072 pattern)
  and a `vm-proposal` record.
- **Apply plan**: a gate plan of action `iac.apply` on a workspace at a repository revision (the
  merge commit of the proposal's pull request). Its preview is a fresh saved plan of the workspace
  at that revision (counts, addresses, actions); its fingerprint is the saved plan's hash plus the
  revision. Apply runs the saved plan exactly. A plan that destroys or replaces anything is marked
  risky and needs a typed reason.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Fill the New VM form (Priority: P1)

From the estate (a node page or the tree's "New VM" action) the operator picks a profile and fills
its fields. Pickers list nodes, templates (C7: the hypervisor's VM templates with the VMs cloned
from them), storages and bridges from the hypervisor. A name already used by a VM or a proposal is
refused before anything is rendered.

**Acceptance**: (1) Fields are validated against the profile (types, bounds, enum); errors name
the field. (2) "Preview" renders the file and the cloud-init preview and runs the speculative plan.
(3) The template list shows each template's VMs (clone lineage when the hypervisor reports it).

### User Story 2 - Open the proposal as a draft PR (Priority: P1)

The confirm card shows the file diff (new file), the cloud-init preview, and the speculative plan
(for example "1 to add"). On confirm, a draft PR opens with the plan summary in its body.

**Acceptance**: (1) Operator-only; agents may call the preview but not open. (2) A speculative
plan that would change or destroy anything outside the new file's resources is shown in amber with
the addresses, and opening needs a typed reason. (3) A failed speculative plan blocks opening and
names the tool's error word. (4) The Inbox shows one `vm.proposal` item per open proposal whose
next action is "Review pull request".

### User Story 3 - Apply after merge (Priority: P1)

When the proposal's PR merges (read through the forge history port), its item's next action
becomes "Plan apply". The apply plan shows the fresh plan at the merge revision; the operator
approves and applies; the VM appears in the inventory.

**Acceptance**: (1) The workspace checkout must be at or after the merge revision; otherwise the
plan is refused `iac.behind` naming both revisions and the doc section that says how to keep the
checkout current. (2) Live state that changed since the plan refuses apply (fingerprint).
(3) Apply streams the tool's progress as names and counts; the outcome and the applied resource
addresses are a Timeline event and an `iac-apply` record. (4) After apply, the next hypervisor
read shows the VM; the proposal is closed as provisioned. (5) A closed (unmerged) PR closes the
proposal.

### User Story 4 - Configure and verify (Priority: P1)

`docs/provisioning.md` gives every key of a profile, a copy-paste example (a placeholder template
for a generic module), and how to verify (preview only, then one apply with the operator's
go-ahead). Profiles live in the IaC file (`IP_IAC_FILE`, new `profiles[]`); `IP_IAC=fake` gets a
demo profile. A bad profile refuses start-up naming the key and the page.

### Edge Cases

- The template file is missing on the base branch: the profile is shown unavailable with the path.
- A field value would break the file (quotes, newlines): values are escaped for the template's
  declared `format` (`hcl` default, `json`, `yaml`); a value that cannot be escaped is refused.
- Two proposals for the same name: the second is refused `vm.name_taken`.
- The PR was edited after opening: the apply plan uses the merge revision, so the shown plan is
  what the merged code says; the proposal's rendered file is only history.
- The workspace's state is locked by someone else: plan and apply fail `locked`; nothing retries.
- The tool asks for input: never; runs are non-interactive (`-input=false`).

## Requirements _(mandatory)_

- **FR-001**: The IaC runner port gains optional, capability-flagged methods (ADR-0064):
  `speculativePlan(workspace, overlay files, deadline)` (temp copy, never touches the checkout or
  state lock), `plan(workspace, deadline)` → a saved-plan handle with summary and hash, `apply(
  handle, deadline, onProgress)`, and `revision(workspace)`. `describe()` says which a runner
  supports. Contract suite extended; `terraform` and `fake` adapters implement them.
- **FR-002**: Provisioning profiles in the IaC file with a strict schema; field rendering with
  escaping per format; cloud-init preview rendering; errors name the profile, the field and
  `docs/provisioning.md`.
- **FR-003**: Operations `vm_preview` (read; renders and runs the speculative plan) and
  `vm_propose` (record, operator-only, confirm card, draft PR through `ForgeChangePort`,
  `vm-proposal` record), following `forge_open_runbook_change`.
- **FR-004**: Gate family `iac` with action `iac.apply` (target: workspace + revision + proposal
  id optional); preview = saved plan summary; fingerprint = plan hash + revision; risky when
  anything is destroyed or replaced; operator-only apply; blast radius from spec 055 for the VMs
  and stacks on changed resources when known.
- **FR-005**: Records `vm-proposal` (state `open`|`merged`|`closed`|`provisioned`|`failed`, PR,
  rendered file hash, plan summary) and `iac-apply` (outcome, addresses, counts, duration); Timeline
  events `vm.proposed`, `iac.applied`, `iac.apply-failed`.
- **FR-006**: Inbox kind `vm.proposal` (one item per open or merged proposal; an apply plan for it
  absorbs it, SPEC §3.2); a proposal job kind `vm-proposals.read` (effect `read`) refreshes PR
  states.
- **FR-007**: Hypervisor port: `listTemplates()` (capability-flagged; templates with node, name,
  and VMs cloned from them when known), `listStorages` and `listBridges` if absent; fake and
  Proxmox adapters implement them (read only).
- **FR-008**: Web: "New VM" (profile picker, form, preview with file, cloud-init and plan, confirm
  card), templates list on the node page, proposal evidence body, apply plan preview on the plan
  page.
- **FR-009**: No credential in rendered files, records, logs, API, UI (cloud-init secrets only as
  references; redaction test).
- **FR-010**: Docs: `docs/provisioning.md` (keys, example, verify), updates to
  `docs/iac-runners.md` (apply capability, keeping the checkout current).

## Success Criteria _(mandatory)_

- **SC-001**: In the demo, filling the form and confirming opens a draft PR on the fake forge with
  "1 to add" shown, and the Inbox shows the proposal.
- **SC-002**: Marking the fake PR merged, planning and applying adds the VM to the fake hypervisor's
  inventory and closes the proposal as provisioned.
- **SC-003**: The redaction test finds no planted credential anywhere.
- **SC-004**: A new profile is configured from the docs with one file and one verify step.

## Assumptions

- Merging the PR is the operator's act on the forge; infra-plane never merges.
- Keeping the workspace checkout current (a pull timer or git sync) is the deployment's job;
  infra-plane checks the revision and refuses when behind.
