# Feature Specification: Secrets broker with short-lived credentials

**Feature branch:** `task-72-local` · **Card:** TASK-72 · **Spec:** 115 · **ADR:** 0101
**Status:** Draft. Builds on the gate (ADR-0009), the Proxmox hypervisor adapter, the GitHub forge
adapters (specs 070, 072), and the secret-source port (spec 057, names only).

## Context

See ADR-0101. Operator pick (decision card 2026-12-12): credentials minted by each target system,
root secrets in Vaultwarden.

## Design decisions

- **D1. Ports.** `packages/core/src/ports/credential-broker.ts` (`issue`, `revoke`, `capabilities`)
  and `packages/core/src/ports/root-secret.ts` (`read(ref, deadline)`). `IssuedCredential` keeps its
  value in a closure behind `reveal()`; `toJSON()` and `inspect` return the id only, so a value
  cannot reach a log, an audit entry or an API response by accident (tested).
- **D2. Broker adapters.** `packages/broker-proxmox`: creates `<user>!ip-<shortid>` with
  `expire = now + ttl`, `privsep=1`, ACL from `IP_BROKER_PVE_ROLE` on the plan's path, deletes it on
  revoke. `packages/broker-github-app`: signs a JWT with the App private key and requests an
  installation token limited to the repository and the permissions of the action. `static` and
  `fake` in core. Selected per target kind: `IP_BROKER_PROXMOX` = `static` | `mint`,
  `IP_BROKER_GITHUB` = `static` | `app` (defaults `static`).
- **D3. Root sources.** `env` (existing variables) and `vaultwarden` (HTTP to a `bw serve`
  endpoint, `IP_VAULTWARDEN_SERVE_URL`, items named by `IP_BROKER_ROOT_<KIND>=item/field`). A root
  value is held only for the issue call.
- **D4. Apply path.** The gate's apply step asks the broker for the plan target's kind, passes the
  credential to the adapter's write call, and revokes in `finally`. Write adapters (Proxmox actions,
  forge-change, iac-runner's provider token where applicable) gain an optional per-call credential
  and use it instead of the configured one when present.
- **D5. TTL.** Action deadline + 60 s, capped at 900 s; Proxmox `expire` is whole seconds.
- **D6. Audit and Settings.** Apply audit entries gain `credential: { id, kind, expiresAt }`.
  Settings › Credentials shows the active adapter per kind, the root source per kind (names only),
  and the last 20 issued/revoked ids with times; owner-only (ADR-0100).
- **D7. Failures.** Issue failure: apply fails `credentials.unavailable` (new registry code, 503,
  retryable), nothing runs. Revoke failure: audited `credentials.revoke_failed`, retried by a job
  every minute until expiry.
- **D8. Never a value.** No API, MCP tool, chat display, plan, preview, audit entry or log line
  contains a value. A test greps serialized plans, audit entries and logs from a full apply in the
  fake for the fake value.
- **D9. Demo.** The demo uses the `fake` broker for Proxmox and GitHub so the apply walks show
  credential ids on the plan's audit and Settings › Credentials lists them.
- **D10. Live.** Switching prod to `mint`/`app` and creating the root user or GitHub App is done
  with Evan; a real Proxmox write needs his approval as always.
- **D11. Docs.** `docs/credentials.md`: model, each adapter's setup (Proxmox root user and role,
  GitHub App creation and permissions, bw serve), how to stay on static, troubleshooting; deploy.md
  rows.

## Success criteria

- **SC1** With defaults (`static`), behaviour and tests are unchanged.
- **SC2** With `mint`, an approved Proxmox plan applies with a freshly created token whose expire is
  within the TTL, and the token is deleted afterwards (fake PVE API in tests), also on failure.
- **SC3** With `app`, a forge change uses an installation token requested for that repository only.
- **SC4** An issue failure fails the apply with `credentials.unavailable` and calls no write.
- **SC5** A revoke failure is audited and retried until expiry.
- **SC6** No value appears in any serialized plan, audit entry, API response or log (D8 test).
- **SC7** Settings › Credentials lists adapters and recent ids for owners only.
- **SC8** Contract suites for broker and root-source adapters; e2e apply walk in the demo shows a
  credential id on the audit entry.
