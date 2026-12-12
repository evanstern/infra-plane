# Surfaces: spec 057

- `GET /api/secrets` → `SecretInventory`; `GET /api/secrets?entity=<stack|service key>` → rows
  for that entity. Operator session.
- Operation `list_secrets { entity? }` — read; agent-visible when a secret source is configured.
- Inbox kind `secret.rotation-overdue` (When you can); action opens the runbook or the row.
- Web: `/secrets` (user menu); Secrets tab on stack and service; Secret family pills; assist
  profile `secrets`.
- Config: `IP_SECRETS_FILE` (JSON: `{ sources: [{ id, adapter: "stack-refs" | "vaultwarden" |
  "fake", url?, keyPatterns?, secretPaths? }], mappings: [...], rotation: [...] }`),
  `IP_SECRETS=fake`; Vaultwarden `bw serve` URL via the sources file, any token via an env var
  the file names (`tokenEnv`).
