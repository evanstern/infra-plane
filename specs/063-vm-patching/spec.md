# Feature Specification: Patch a VM through a gated plan

**Feature Branch**: `claude/project-thread-moenit` (task TASK-104)

**Created**: 2026-12-12

**Status**: Draft

**Input**: TASK-104. It builds on:

- TASK-42 (spec 048, ADR-0029): the host-facts port, the SSH adapter and the hygiene report;
- TASK-64 (spec 050, ADR-0041): the risky-action guard;
- ADR-0009: gated writes.

It is lane A of wave 3 (spec block 063 to 067, ADR block 0042 to 0049).

## Operator answers

Asked once by decision cards. Evan answered both on 2026-12-12 at 03:13Z.

- **Patch account:** a separate account and key, held in Vaultwarden and supplied through
  deployment config. sudo lets it run one fixed patch script and nothing else. The hygiene
  account stays read-only. Evan: "the answer for US should be separate patch account", and
  which account applies patches must be configurable in the app as well as through config or
  env vars. This card ships the config route (D3); TASK-125 adds editing host access in the app.
- **Patch windows:** none. A patch plan applies when the operator approves and applies it.

- **Already decided:** patching is a change to disk state, so under Evan's TASK-64 answer it is
  a risky action. The guard takes a safety snapshot of the VM first.

## Decisions this spec makes

- **D1. A separate port, `HostActionsPort`.** ADR-0029 says the host-facts port can never run
  anything but its fixed read-only collector, so writes get a port of their own.
  - `capabilities()` names the actions the adapter supports. The first is `patch`, with scope
    `all` or `security`.
  - `targets()` lists the hosts it can act on, each placed on an inventory entity.
  - `patch(target, {scope}, deadline)` runs the patch and returns its outcome, the packages
    changed (name, from version, to version), whether a reboot is now required, and the output
    lines (bounded and redacted).
  - The port has no other operation.
- **D2. Adapters.**
  - `host-fake` grows a `HostActionsPort`. Its fixtures cover a VM that patches cleanly, one
    that then needs a reboot, one whose package manager fails, and one that is unreachable.
  - `host-ssh` gains a patch adapter. It logs in as the patch account and runs only
    `sudo -n /usr/local/libexec/infra-plane-patch <all|security>`. The fixed script ships in
    the package and is documented. It runs `apt-get` (with unattended-upgrade-style security
    selection) or `dnf upgrade` (`--security` for security) non-interactively, and prints a
    parseable result. The adapter cannot run any other command, and a test proves it.
  - Host keys are strict, as in ADR-0029.
- **D3. Config.**
  - Each target entry in the hygiene hosts file (`IP_HYGIENE_HOSTS_FILE`) may add
    `patch: {user, identityEnv}`, naming the patch account and the environment variable that
    holds its key. The key itself is never in the file.
  - A target without `patch` cannot be patched. The UI says so and links to the docs.
  - `IP_HYGIENE=fake` also gives fake patching.
- **D4. Plan kind `host.patch`**, in a new host action family, following the spec 044 pattern.
  - **Target:** a host entity (`vm:<vmid>` or `node:<name>`) with patch config. Params:
    `scope` (`all` or `security`).
  - **Plan time:** a fresh read-only collection through the host-facts port. The plan lists
    the pending packages in scope, with names and versions, and is refused when there are
    none.
  - **Fingerprint:** a hash of the pending set in scope. At apply time a fresh collection
    compares it, and a different set is drift.
  - **Risky:** yes, in `RISKY_ACTIONS`. On a VM, the guard adds the safety snapshot step
    first. A node has no hypervisor snapshot, so the guard refuses a node patch until the
    guard can protect a node another way. Nodes are therefore out of scope for applying: the
    UI shows "patch the node by hand" for nodes.
  - **destructive:** false. The safety snapshot is the undo.
  - **Steps:** the safety snapshot, `host.patch`, then `hygiene.recollect`, a read-only
    collection that refreshes the host's facts.
- **D5. Reboot stays separate.** When the patch result or the fresh facts say a reboot is
  required, the plan's outcome says so and the plan page offers "Plan a reboot". That is the
  existing `vm.reboot` plan through the hypervisor, so the operator approves it separately.
- **D6. Where it shows.**
  - The hygiene section on the VM's Health tab gets "Plan security updates" and "Plan all
    updates". With no patch config, it says patching is not set up instead.
  - The `hygiene.attention` inbox item gains a second action, "Plan security updates", on VMs
    with patch config.
  - The plan card shows the package list in scope (count, plus up to 200 names with from and
    to versions) and the scope.
  - The Timeline needs nothing new; it shows plan events through the existing plan source.
- **D7. Operations.** `plan_change` names `host.patch` (`{scope}`). An agent can propose a
  patch plan, but only an operator approves one on the plan page. The MCP goldens change only
  in `plan_change`.
- **D8. ADR.** A new ADR records the host-actions port, the separate patch account, and the
  fixed patch script. It takes 0042, the first number in lane A's wave-3 block.

## User Scenarios & Testing

### User Story 1: Patch security updates on a VM (P1)

The Health tab shows "security updates: 3". The operator picks "Plan security updates". The
plan lists a safety snapshot, then the three packages. The operator approves and applies it.
The packages update, the hygiene section shows "up to date", and the plan says no reboot is
needed.

### User Story 2: A patch that needs a reboot (P1)

The kernel updates. The plan finishes with "reboot required", and offers "Plan a reboot",
which opens a `vm.reboot` plan.

### User Story 3: Things change between plan and apply (P2)

A new security update lands after planning. The apply is refused as drift, and the operator
plans again.

### Edge cases

- The package manager fails partway through. The step fails with its output, the plan fails,
  and the safety snapshot stays for rollback. Nothing is retried.
- The patch account's key is missing at startup. Startup names the variable, as hygiene does.
- A host key mismatch refuses the patch, and the key is never auto-accepted.
- A node is shown but cannot be patched from infra-plane (D4).

## Requirements

- **FR-001** `HostActionsPort` (D1), with the fake and SSH adapters (D2). The SSH adapter runs
  only the fixed patch script, and a test proves it.
- **FR-002** Config (D3). Secrets are named by environment variables only.
- **FR-003** The `host.patch` plan kind (D4). It is risky, so the guard adds the safety
  snapshot. Drift is checked on the pending set, and the facts are re-collected afterwards.
- **FR-004** The reboot hand-off (D5).
- **FR-005** The UI and inbox actions (D6), and the plan card package list.
- **FR-006** The ADR (D8) and a patching section in `docs/host-hygiene.md`: the patch account,
  the sudoers line, the script, and what it runs on apt and dnf hosts.

## Success Criteria

- **SC-001** With `IP_HYGIENE=fake`, a demo VM goes from "security updates" to "up to date"
  through one patch plan, with a safety snapshot taken first.
- **SC-002** The SSH patch adapter's parser handles recorded outputs of apt and dnf runs:
  success, partial failure and reboot required.
- **SC-003** No code path runs a package command except the `host.patch` step, through the fixed
  script.

## Assumptions

- The live adapter is proven against fixtures only. A patch on a real VM needs Evan's go-ahead
  (W3-OC-3).
- Patch windows, auto-patching and patching nodes are later cards, if Evan wants them.
