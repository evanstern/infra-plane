# Short-lived credentials

By default infra-plane applies an approved plan with the long-lived token it is configured with.
With the credential broker (spec 115, ADR-0101) turned on, each apply instead uses a credential
that the target system itself creates for that one change, that expires within minutes, and that
is deleted when the change ends. A stolen credential is then worth little, and the standing token
only needs the right to create and delete credentials.

## The model

- A **broker** per target kind asks the target to mint a credential. Two kinds exist: `proxmox`
  (VM plans) and `github` (pull requests).
- A **root secret** is what the broker uses to ask. It is read only for the issue call and is never
  stored. Its source is the process environment or a Vaultwarden item.
- The gate asks for a credential after it claims an approved plan and before anything runs. The
  credential is passed to the write calls, and revoked before the plan is marked applied, also when
  the plan fails.
- The lifetime is the longest step deadline plus 60 seconds, at most 15 minutes. A credential with
  under 30 seconds left is replaced before the next write.
- A value is never shown. The API, plans, audit entries, previews and logs carry the credential
  id only. The audit entry of an apply records `credential: { id, kind, expiresAt }`.
- If a credential cannot be issued, the apply fails with `credentials.unavailable` (HTTP 503,
  retryable) and no change is made. If a revoke fails, an audit entry `credentials.revoke_failed`
  is written and a job retries every 5 minutes until the credential expires on its own.
- Reads and status polling still use the configured long-lived tokens.

Settings > Credentials shows the adapter in use for each kind, where its root secret comes from
(names only) and the last 20 credentials by id, time and state. Like the other Settings pages it is
for operators.

## Staying on static

Set nothing. `IP_BROKER_PROXMOX` and `IP_BROKER_GITHUB` default to `static`, which changes nothing:
the gate asks for no credential and the configured tokens are used exactly as before.

## Proxmox (`IP_BROKER_PROXMOX=mint`)

1. Create a user for the broker, for example `broker@pve`, and an API token for it with
   privilege separation off, so the token holds the user's rights. The user needs the right to
   create and delete API tokens (`User.Modify` on `/access`).
2. Create a role for the minted tokens, for example `InfraPlaneApply`, with only the privileges the
   plans need (`VM.PowerMgmt`, `VM.Snapshot`, `VM.Snapshot.Rollback`, `VM.Backup`,
   `VM.Config.Disk`, `Datastore.AllocateSpace`, and `VM.Audit` for the reads the adapter does in the
   same call). Set `IP_BROKER_PVE_ROLE` to its name.
3. Give the root token as `IP_PVE_TOKEN_ID` and `IP_PVE_TOKEN_SECRET`, or keep it in Vaultwarden
   (below) as `user@realm!name=secret`.
4. Set `IP_BROKER_PROXMOX=mint`.

For each apply the broker creates `<user>!ip-<12 hex>` with an expiry and privilege separation on,
grants the role on `/vms/<vmid>` (and `/storage/<id>` for backups), and deletes the token
afterwards. It only ever deletes tokens whose name has that `ip-` shape.

The privileges above are a starting point; check them against your Proxmox version before relying
on them.

## GitHub App (`IP_BROKER_GITHUB=app`)

1. Create a GitHub App owned by the account or organization. Repository permissions: Contents
   (read and write) and Pull requests (read and write). No webhook is needed.
2. Install it on the repositories listed in `IP_CHANGE_REPOS` / `IP_AGENT_PR_REPOS`.
3. Generate a private key and mount the file read-only. Set `IP_BROKER_GITHUB_APP_ID`,
   `IP_BROKER_GITHUB_APP_KEY_FILE` and, if you know it, `IP_BROKER_GITHUB_INSTALLATION_ID` (unset:
   looked up per repository).
4. Set `IP_BROKER_GITHUB=app`.

Each pull request signs a short JWT with the key (RS256), exchanges it for an installation token
limited to that one repository and those two permissions, and revokes it afterwards. GitHub fixes
an installation token's life at one hour whatever lifetime was asked for; after a restart a token
that was not revoked simply lapses.

## Vaultwarden (`bw serve`)

Root secrets can live in Vaultwarden instead of the environment. Run `bw serve` next to infra-plane
where only it can reach it (unlocked with its own credentials, kept out of this repository), and
set `IP_VAULTWARDEN_SERVE_URL` to its address. Then name the item with
`IP_BROKER_ROOT_PROXMOX=<item>/<field>` or `IP_BROKER_ROOT_GITHUB=<item>/<field>`. The item is an
id or an exact name; the field is `password` (the default), `username`, `notes` or a custom field.

## Troubleshooting

| Symptom                                           | Likely cause                                                                                                                       |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Apply fails `credentials.unavailable`             | The target refused to mint: wrong root token, root user lacks token rights, or a vault error. The reason is in the plan's outcome. |
| Apply fails with a permission error after minting | The role in `IP_BROKER_PVE_ROLE` lacks a privilege the step needs.                                                                 |
| Settings shows a credential `revoke_failed`       | The delete failed; the retry job tries every 5 minutes and the credential expires anyway.                                          |
| Startup error naming a `IP_BROKER_*` variable     | A mode-only variable is set without its mode, or a required one is missing.                                                        |
| `fake` refused                                    | `fake` is demo only and is refused when `NODE_ENV=production`.                                                                     |
