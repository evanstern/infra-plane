# Feature Specification: Edit host access in the app

**Feature Branch**: `claude/project-thread-moenit` (task TASK-113)

**Created**: 2026-12-12

**Status**: Draft

**Input**: TASK-113. It was added to wave 3, lane A on Evan's word (2026-12-12, on TASK-104):
the account that applies patches "should be something that we ensure is configurable IN APP
and or via config options / env vars". It builds on:

- TASK-42 (spec 048, ADR-0029), the hosts file;
- TASK-104 (spec 063, ADR-0042), the patch account;
- the record store and audit.

## Operator answers

- **Keys are chosen by name** (decision card, 2026-12-12 03:45Z). The app stores only the name
  of the env var, or later of a secret-source entry, that holds each key. Keys stay in
  deployment config fed from Vaultwarden, and are never pasted into the app or stored by it.
- **Already decided:** for Evan's setup, the hygiene account is read-only and patches run as a
  separate patch account (TASK-104).

## Decisions this spec makes

- **D1. A `host-access` record per host.** Fields:
  - `entity` (`vm:<vmid>` or `node:<name>`), `address`, `port`;
  - `hygiene: {user, keyRef, sudo}`;
  - optional `patch: {user, keyRef}`;
  - `knownHosts`, the host's public key lines (public, so they may be stored);
  - `enabled`.

  `keyRef` is `{kind: "env", name}`. The `kind` is an open enum, so a secret-source adapter can
  add kinds later without a schema change.
- **D2. Layering.**
  - The hosts file (`IP_HYGIENE_HOSTS_FILE`) stays the baseline for config-as-code.
  - An app record for the same entity overrides the file's fields one at a time. An app record
    for a new entity adds a host.
  - The app can disable a file host but cannot delete it. Deleting an app record falls back to
    the file entry.
  - Every effective field carries its source, `file` or `app`, and the view shows it.
- **D3. Keys are resolved at use, not at start-up.**
  - For a file host, a missing key variable still stops start-up, as it does today.
  - For an app host, a missing variable puts that host in the state "key not available: <name>"
    and stops nothing else.
  - No view, log, error or audit entry ever holds a key value.
- **D4. SSH without a file.** `IP_HYGIENE=ssh` turns on SSH collection and patching with hosts
  defined only in the app. A hosts file also implies `ssh`. `IP_HYGIENE=fake` keeps the demo,
  and there the settings section is shown read-only with a note.
- **D5. Live changes.**
  - The SSH facts and actions adapters read their targets through a provider that returns the
    effective targets, so a change takes effect on the next collection or patch without a
    restart.
  - The known-hosts lines of an app host are used from the record. For a file host, the
    adapter keeps reading the known-hosts path.
- **D6. Operations.**
  - `host_access_list` (read) gives the effective hosts with each field's source and status.
    Agents are offered it.
  - `host_access_set`, `host_access_disable`, `host_access_enable` and `host_access_reset`
    (reset drops the app record) are record operations. Each declares a preview and an inverse
    and is operator-only, like the inbox writes (ADR-0022).
  - The MCP goldens gain exactly `host_access_list`.
- **D7. Settings → Host access** (web).
  - **Table:** one row per host, with:
    - the entity;
    - address and port;
    - the hygiene user and key name;
    - the patch user and key name, or "no patching";
    - a status: ok, key not available, host key unknown, or disabled;
    - source badges.
  - **Edit form (add or edit):** all D1 fields, with the key fields as a name input, never a
    secret input. The form explains where the key itself goes, linking to the docs.
  - **Row actions:** "Test connection" runs one read-only collection for that host and shows
    the result word. Disable, enable and reset sit beside it.
  - It uses existing components and states only.
- **D8. Docs and ADR.**
  - `docs/host-hygiene.md` gains "Set up hosts in the app". It covers the layering, the key
    names, the known-hosts lines, and a step-by-step that an AI-guided setup could follow.
  - A new ADR, 0043, records configuration layering (file baseline, app overlay, secrets by
    reference only) as the pattern for adapters that need per-target settings.

## User Scenarios & Testing

### User Story 1: Add a host in the app (P1)

The operator opens Settings → Host access and adds `vm:9005`:
- address `vm-5.example.internal`, port 22;
- hygiene user `ip-hygiene`, key `IP_KEY_HYGIENE`;
- patch user `ip-patch`, key `IP_KEY_PATCH`;
- one known-hosts line.

"Test connection" says ok, and the next scheduled collection includes the host.

### User Story 2: Override a file host (P1)

The file defines `vm:9001` with no patch account. In the app, the operator adds a patch
account. The row shows the address from the file and the patch account from the app, and
patching becomes available on the VM's Health tab.

### User Story 3: A missing key (P2)

An app host names `IP_KEY_PATCH`, which is unset. The row says "key not available:
IP_KEY_PATCH". Patching is refused for that host with the same words, and the rest keeps
working.

### Edge cases

- Disabling a file host stops its collection and patching. Re-enabling it restores both.
- Reset on a file host drops the overrides. Reset on an app-only host removes it, after a
  preview.
- An invalid known-hosts line is refused by the form and by the operation.
- Two writes race: the second is refused as a conflict, as catalog writes are.

## Requirements

- **FR-001** The record type and schema (D1). Writes are audited with preview and inverse
  (D6).
- **FR-002** The layering, with each field's source (D2).
- **FR-003** Keys by reference and per-host key status (D3). A test proves that no key value
  appears in any response, log or audit entry.
- **FR-004** `IP_HYGIENE=ssh`, plus the provider-based targets in the SSH adapters, so changes
  apply without a restart (D4, D5).
- **FR-005** The operations (D6) and the MCP golden.
- **FR-006** The Settings section (D7).
- **FR-007** Docs and ADR-0043 (D8).

## Success Criteria

- **SC-001** An operator configures a host from nothing in the app, and the next collection
  reads it, with no restart and no file.
- **SC-002** File-only deployments behave exactly as before. The existing hygiene and patching
  tests pass unchanged.
- **SC-003** A test proves that no response, log or audit entry holds a key value.

## Assumptions

- A secret-source port, for Vaultwarden item references, is a later adapter. The `keyRef.kind`
  enum leaves room for it.
- No live SSH happens in this card. Fixtures and fakes only.
