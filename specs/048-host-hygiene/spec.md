# Feature Specification: Host hygiene

**Feature Branch**: `claude/project-thread-moenit` (task TASK-42)

**Created**: 2026-12-12

**Status**: Draft

**Input**: TASK-42, scoped by:
- `docs/design/product/SPEC.md`: §6.2 (inbox item under When you can), §7.2 (hygiene section
  of the Health tab on VM and node pages) and §7.3 (the host section of the Hygiene report);
- the additions proposal, §5 (this card proposes its own state family);
- ADR-0005 (ports and adapters), ADR-0009 (gated writes) and ADR-0026/0027 (the patterns for
  runtime and health source ports).

It builds on TASK-38, the scheduler. It is in lane A of wave 2.

## Operator answers (2026-12-11, decision cards)

- **Collection is agentless over SSH.** A host-access port, with an SSH adapter that logs in
  as a read-only account. The key lives in Vaultwarden and reaches infra-plane through
  deployment config.
- **Report only.** This card shows patches, reboot flags, accounts and keys. Patching becomes
  a later card, as a gated plan.

## Context

Each VM should show:
- its pending updates, and how many of them are security updates;
- whether it needs a reboot;
- which login accounts and SSH keys it holds.

The keys are audited across VMs, so a key present on many hosts stands out.

## Decisions this spec makes

- **D1. A host-facts port, `HostFactsPort`**, runtime- and vendor-neutral (Evan's standing rule):
  - `targets()` lists the hosts it can reach, each placed on an inventory entity (a VM, or a
    node).
  - `collect(target, deadline)` returns `HostFacts`:
    - OS family and version;
    - the package manager;
    - pending updates, as a count with a security count, plus up to 200 names with versions;
    - reboot required, with the reason when the OS gives one;
    - login accounts (name, uid, shell, and whether a password is set, never the hash);
    - authorized SSH keys (fingerprint, type, comment, and the accounts holding them, never
      the key body);
    - the collection time, and any part that could not be read.
  - The port has no other operation. It can never run an arbitrary command.
- **D2. The SSH adapter** (new package `host-ssh`).
  - It uses a pure-JS SSH client, so the image needs no `ssh` binary, and strict host-key
    checking against a known-hosts file.
  - It runs one fixed, read-only collector script for each target and parses its output.
  - Supported package managers: `apt` (Debian, Ubuntu) and `dnf` (Fedora, RHEL family).
    Anything else reports updates as not readable.
  - Reboot required comes from `/var/run/reboot-required` on apt hosts and
    `needs-restarting -r` on dnf hosts.
  - Other accounts' `authorized_keys` and the shadow file need root. The adapter reads them
    only through one optional `sudo -n` rule, which `docs/host-hygiene.md` documents (a
    sudoers line allowing just the collector script). Without the rule, those parts read
    "not readable", and the rest still works.
- **D3. Config.** `IP_HYGIENE_HOSTS_FILE` points to a JSON file that lists targets, in the
  same pattern as `IP_RUNTIME_HOSTS_FILE`:
  - each target gives an entity (`vm:<vmid>` or `node:<name>`), an address, a port and a user;
  - each also gives `identityEnv`, the name of the environment variable holding the private
    key path or key, plus a known-hosts path.
  - The key never appears in the file. An unset variable stops startup and names the variable.
  - `IP_HYGIENE=fake` gives a demo with fake facts on the fake VMs. It is refused in
    production and together with the file.
  - Unset: the feature is absent, the hygiene section says it is not configured, and no job
    kind is offered.
- **D4. Collection runs as a scheduler job.** The job kind `hygiene.collect` (effect
  record) collects every target, with up to 4 in parallel and a deadline for each target. It
  stores one `host-facts` record per target per run, and keeps the latest 30 per target.
  - No schedule is created for the operator. The Health tab's empty state says "Add a
    schedule for Collect host hygiene on Agents", with a link.
  - A target that fails is recorded with the error word (unreachable, unauthorized, host key
    mismatch, timeout), and the run still collects the rest. The run fails only when every
    target fails.
- **D5. The Hygiene state family** (proposed here per additions proposal §5, checked by
  `check-tokens`):

  | State      | Label            | Icon              | Hue     | Rung  |
  | ---------- | ---------------- | ----------------- | ------- | ----- |
  | current    | up to date       | CircleCheck:ring  | ok      | mid   |
  | updates    | updates pending  | ArrowUpCircle     | info    | mid   |
  | security   | security updates | ShieldAlert       | action  | solid |
  | reboot     | reboot required  | RotateCcw         | action  | solid |
  | unknown    | not collected    | CircleHelp        | unknown | pale (dashed) |

  - There is no danger hue (rule 4). The two solid-rung states have different icons, so rule 5
    holds in the Inbox view set.
  - A host shows its worst state: security, then reboot, then updates, then current. With no
    facts, or facts older than 3 days, it shows unknown.
  - Add Hygiene to the Inbox `viewSets` entry.
- **D6. Where it shows.**
  - **Health tab, hygiene section**, on VM and node pages, extending the tab that TASK-66
    built. It holds:
    - the state pill and when the facts were collected;
    - pending updates, as a count, a security count, and an expandable table of names and
      versions;
    - reboot required with its reason;
    - accounts and SSH keys, as two tables;
    - "not readable" notes for the parts the adapter could not read.
  - **Hygiene report**, host section: one row per target with the state pill, updates,
    security count, reboot flag, account count, key count and last collected time.
    - Under it is a key table across hosts: fingerprint, type, comment, and the hosts and
      accounts holding it, sorted by host count.
    - If TASK-46 has built the Hygiene report when this lands, add the host section to it.
      Otherwise create the report through the reports registry with the host section only,
      and TASK-46 adds its service section.
  - **Inbox kind `hygiene.attention`**, under When you can: "<host>: security updates
    pending" or "<host>: reboot required". The evidence shows the facts, and the action is
    "Open the Health tab". The item clears when a later collection no longer shows it.
- **D7. Operations** (registry): `get_host_hygiene` (read, one entity) and
  `list_host_hygiene` (read, the report rows and the key table). Both are offered to agents.
  There are no writes.
- **D8. ADR.** A new ADR records the host-facts port, the fixed collector and the sudo rule.
  It takes the next free number on main at merge time.

## User Scenarios & Testing

### User Story 1: See a VM's hygiene (P1)

The operator opens a VM's Health tab and sees "security updates" with "12 pending, 3
security", "reboot required: new kernel", 4 accounts and 2 SSH keys, collected 20 minutes ago.

### User Story 2: Find hosts that need attention (P1)

The Inbox shows "demo-db: security updates pending" under When you can. The Hygiene report lists
every host with its state, and the key table shows one key present on 4 hosts.

### User Story 3: Collection is scheduled and safe (P2)

The operator adds a schedule for "Collect host hygiene" every 6 hours. One host is down: the
run succeeds with that host recorded as unreachable, and the host shows "not collected" once
its facts are older than 3 days.

### Edge cases

- A host key mismatch stops collection for that host, records "host key mismatch", and is
  never auto-accepted.
- No sudo rule: accounts come from `/etc/passwd`, while keys for other accounts and password
  flags read "not readable".
- An unsupported package manager reports updates as "not readable", and the state is unknown
  unless reboot is known.
- A target whose entity is not in the inventory is ignored, and the run summary names it.

## Requirements

- **FR-001** `HostFactsPort` as D1, with a fake adapter (`host-fake`) and the SSH adapter (D2).
- **FR-002** Config as D3. Secrets are named by environment variables only, never written in a
  file or the repo.
- **FR-003** Job kind `hygiene.collect` with the D4 behaviour, and `host-facts` records with
  retention.
- **FR-004** The Hygiene family as D5. `check-tokens` passes, and the viewSets are updated.
- **FR-005** The Health-tab hygiene section, the Hygiene report host section and the key table
  (D6).
- **FR-006** Inbox kind `hygiene.attention` (D6).
- **FR-007** Two read operations (D7). The MCP golden gains exactly these two.
- **FR-008** The ADR (D8) and `docs/host-hygiene.md`, covering setup: the read-only account,
  the optional sudoers line, the known-hosts file and the config file format.
- **FR-009** No code path writes to a host. The SSH adapter runs only the collector script.
  A test asserts that the script text is read-only (no package install, no write commands).

## Success Criteria

- **SC-001** With `IP_HYGIENE=fake`, every demo VM shows a hygiene section within one scheduled
  run.
- **SC-002** The SSH adapter's parser handles the recorded outputs of apt and dnf hosts
  (fixtures), with and without sudo, and maps every failure to one error word.
- **SC-003** A security-updates host produces exactly one inbox item, and a clean collection
  clears it.
- **SC-004** No secret value or key body appears in any record, log or API response (test).

## Assumptions

- The live SSH adapter is proven against fixtures in CI. A run against a real host needs Evan's
  go-ahead (wave-2 W2-OC-3), and is not part of this card.
- Patching is a later card (operator answer). This card creates it on the board with its
  dependencies (TASK-42, the gate).
