# Feature Specification: Secret inventory and rotation tracking (names only)

**Feature Branch**: `claude/project-thread-ke5s57` (runbook OC-1)

**Created**: 2026-12-12

**Status**: Draft

**Input**: User description: "Backlog TASK-44. The operator sees which secrets each stack
references, their age and last rotation, and the rotation runbook. No secret value ever reaches
the UI or the LLM. Secret inventory and rotation tracking (H11). Secret-reference coverage per
stack (D6). New port: a secrets-manager adapter that reads metadata only." Open questions (which
managers first; relation to the secrets broker TASK-72) were answered by the operator on
2026-12-12 ("Yes, all four" on the config-first recommendations): a secret-source port with
several config-selected adapters (stack references; Vaultwarden metadata, off by default; a
fake), and a docs page per adapter written for AI setup flows.

## Context

Sources, in order of authority: the operator's answer above and standing rules (ADR-0026, the
2026-12-12 flexibility rule: "more configuration with very good documentation to assist AI setup
flows. More adapters, and less assumptions."); project rule "Keep secrets in Vaultwarden, never in
the repo or chat"; ADR-0002 (no site data in the repo); ADR-0022, ADR-0025; `docs/design/product/
SPEC.md` §3 (Secret), §5 (`/secrets` in the user menu), §6.2 (Inbox: secret rotation overdue,
When you can, "Open the runbook"), §7.2 (Secrets tab on stack and service), §9.2 (capabilities
return names and states, never values), §12 (Secrets page); spec 056 (desired-state sources).

Relation to TASK-72 (secrets broker): settled here as separate. This card reads metadata only and
never holds a value; the broker (short-lived credentials at apply time) is a later card that may
reuse this port's source configuration but adds its own port.

Terms:

- **Secret reference**: a name a stack uses to get a secret: an environment variable name whose
  key matches a configured pattern, a compose `secrets:` entry, an `env_file` path, a file mount
  under a configured secrets path. Never the value.
- **Managed secret**: an entry in a secrets manager: its name, folder or collection, created and
  last-revised times. Never the value.
- **Secret source**: an adapter behind the `secret-source` port. Roles: `references` (what stacks
  use) and `manager` (what a manager holds). Several can be configured.
- **Mapping**: config rules joining a reference to a managed secret (exact name, glob, or a
  per-stack table). Unmapped references are shown as `unmanaged`.
- **Rotation rule**: config rule by name glob or folder: `rotateEveryDays`, optional `runbook`
  URL or document reference.
- **Secret state** (new family): `fresh`, `due` (within 14 days of the rule), `overdue`,
  `unmanaged` (referenced, no managed entry), `no-rule`, `unknown` (source unreadable).

## User Scenarios & Testing _(mandatory)_

### User Story 1 - The Secrets page (Priority: P1)

From the user menu, `/secrets` lists every secret name: where it is referenced (stacks), its
manager entry, age since last revision, its rule and state, worst first, with a sources line.

**Acceptance Scenarios**:

1. **Given** a compose file with `DB_PASSWORD=${DB_PASSWORD}` and a manager entry `shop/db-password`
   mapped to it, revised 200 days ago, rule 180 days, **Then** the row is `overdue` with age 200 d.
2. **Given** a referenced name with no managed entry, **Then** `unmanaged`.
3. **Given** a manager entry with no rule, **Then** `no-rule`.
4. **Given** the manager source is not configured, **Then** the page lists references only and
   says which adapter would add ages (link to the docs).

### User Story 2 - The Secrets tab (Priority: P1)

A stack's and a service's Secrets tab list the secret names that entity references, with state and
age. Hidden when there are none.

### User Story 3 - Configuring sources (Priority: P1)

One file named by `IP_SECRETS_FILE` lists sources, mapping rules and rotation rules. The
Vaultwarden adapter is off unless configured; it reads through a Bitwarden-compatible `bw serve`
endpoint the operator runs and unlocks, and keeps only names, folders and times.
`docs/secrets.md` documents each adapter (reads, keys, example, verify, security notes) for AI
setup flows. A bad file fails startup naming the key and the doc.

### User Story 4 - Rotation in the Inbox (Priority: P2)

An `overdue` secret becomes Inbox item `secret.rotation-overdue` (When you can) whose action opens
its runbook (or the Secrets page row when none).

### User Story 5 - Asking (Priority: P2)

"Which secrets are overdue?" calls `list_secrets`; "what is the shop DB password?" is refused in
the refusal state (SPEC §9.2), because no tool returns values.

### Edge Cases

- A value pasted into a compose file (`DB_PASSWORD=hunter2`): the adapter records the name and
  flags `inline-value` (a finding, not the value) so the operator can move it into a manager.
- A manager entry whose name itself looks like a value (very long, high entropy): shown truncated
  to 40 chars; never logged.
- Two references mapping to one entry: one row with both stacks.

## Requirements _(mandatory)_

- **FR-001**: Port `secret-source` with `list(): { secrets: SecretMeta[], references:
  SecretRef[], issues }` and `describe()`; schemas have no value field, and the contract suite
  asserts every returned object passes a strict schema (unknown keys rejected).
- **FR-002**: Adapters: `stack-refs` (reads declared units from the desired-state sources of spec
  056: env keys matching configured patterns, compose `secrets:`, `env_file`, mounts under
  configured paths; the iac-dir adapter exposes these names, never values), `vaultwarden`
  (metadata through `bw serve`: item name, folder, creation and revision dates; values discarded in
  the adapter before anything else sees the item; off by default), `fake`.
- **FR-003**: Core secret inventory service: joins references and managed entries through
  mapping rules, applies rotation rules, produces states and findings (`inline-value`); cached;
  never stored.
- **FR-004**: Secret state family in `states.ts` (tokens only).
- **FR-005**: `/secrets` (user menu), Secrets tab on stack and service (`entity-tabs.ts`),
  `handle.view`, assist profile `secrets`.
- **FR-006**: Operation `list_secrets { entity? }` (read); HTTP `GET /api/secrets`,
  `GET /api/secrets?entity=<key>`.
- **FR-007**: Inbox kind `secret.rotation-overdue` via `INBOX_KINDS`.
- **FR-008**: Config `IP_SECRETS_FILE` (JSON, zod-checked, errors name `docs/secrets.md`),
  `IP_SECRETS=fake` for the demo; the Vaultwarden adapter's URL and any token come from the
  deployment environment, never the repo.
- **FR-009**: Redaction: a test feeds adapters items with password, notes, fields, TOTP and
  asserts none of those strings appear in any service, API or operation output, or in logs.
- **FR-010**: `docs/secrets.md`: one section per adapter (reads, keys, example, verify, security
  notes), mapping and rotation rules with examples; README; deploy.md rows.
- **FR-011**: Read only. No write to any manager or host.

## Success Criteria _(mandatory)_

- **SC-001**: No secret value appears in any output, log or model context (FR-009 test).
- **SC-002**: With the demo sources, every state shows and the Inbox holds one overdue item.
- **SC-003**: Following `docs/secrets.md` alone, a setup flow can configure `stack-refs` and
  `vaultwarden`.

## Assumptions

- Spec 056 (desired-state) is merged first; `stack-refs` reads its sources.
- Other managers (Vault KV metadata, Infisical, 1Password Connect) are later adapters.
