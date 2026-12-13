---

number: 0101
title: A credential broker that mints a short-lived credential per action from each target system
date: 2026-12-12
status: Accepted
tags: [architecture, security, secrets, ports]
---

# ADR-0101: A credential broker that mints a short-lived credential per action from each target system

## Context

Adapters today hold long-lived credentials from deployment configuration: a Proxmox API token
(`IP_PVE_TOKEN_*`), a GitHub token (`IP_GITHUB_TOKEN`), SSH keys named in host access. They live
for the life of the process and can do everything their scope allows, at any time. TASK-72 asks
that actions receive short-lived credentials at apply time, and that the UI and the LLM never see a
secret value. The secret-source port (spec 057) already guarantees names only, never values.

The operator chose, by decision card on 2026-12-12 (W4-OC-2): **credentials minted by each target
system**, with the long-lived root secret kept in Vaultwarden.

## Decision

1. **A broker port.** `CredentialBrokerPort.issue({ target, purpose, planId, ttlSeconds })` returns
   an opaque `IssuedCredential` (`id`, `kind`, `expiresAt`, and a value only the calling adapter
   can read through a typed accessor) and `revoke(id)`. One adapter per target kind. Adapters:
   `proxmox` (an API token created under the root user with `expire` set, privilege-separated, ACLs
   copied from a configured role, deleted after use), `github-app` (an installation access token
   for the repository, which GitHub expires after an hour, scoped to the permissions the action
   needs), `static` (today's behaviour: hands back the configured long-lived secret; the default,
   so nothing changes on upgrade) and `fake`. SSH certificates signed by a CA are a later adapter.
2. **Root secrets come from a root-secret source.** `RootSecretPort.read(ref)` is the only path
   that returns a root value, and only into the broker. Adapters: `env` (today's variables and
   `_FILE`s) and `vaultwarden` (reads an item field through a `bw serve` endpoint the operator
   runs; item and field are named in configuration). Values are never logged, audited, returned by
   an API, shown in the UI or passed to the LLM.
3. **Issued at apply, revoked after.** The gate asks the broker for a credential when it applies an
   approved plan, passes it to the adapter for that one apply, and revokes it when the apply ends,
   whatever the outcome. The default TTL is the plan action's deadline plus one minute, at most 15
   minutes. Reads keep their long-lived read-only credentials in this version.
4. **Audit by id.** The audit entry of an apply records the credential id, kind and expiry, never
   the value. Settings shows, per target kind, which broker adapter is active and the last issued
   and revoked ids.
5. **Fail closed.** If the broker cannot issue, the apply fails with `credentials.unavailable` and
   nothing runs. If revoke fails, the failure is audited and retried by a job until the credential
   has expired.

## Consequences

- A leaked apply credential is useful for minutes and for one target.
- The root Proxmox user needs the right to create tokens; that is a stronger root than today's token
  and lives only in Vaultwarden. The docs say how to set it up and how to keep the static adapter.
- Every write adapter learns to take a credential per call. That is the main refactor.
