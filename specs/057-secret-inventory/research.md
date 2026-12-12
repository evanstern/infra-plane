# Research: spec 057

## R1. Which sources first (operator, 2026-12-12)

Stack references (no credential), Vaultwarden metadata (opt-in), fake. Vaultwarden encrypts item
names client side, so reading names needs an unlocked client. The adapter talks to `bw serve`
(Bitwarden CLI's local REST API, which the operator runs unlocked beside infra-plane) rather than
holding a master password: the unlock stays in the operator's hands and the adapter only reads
`GET /list/object/items` and `GET /list/object/folders`. The adapter maps each item to `{ name,
folder, createdAt: creationDate, revisedAt: revisionDate }` immediately and drops the rest.

## R2. References come from desired state

Spec 056's `iac-dir` adapter already parses compose files. It gains a names-only extraction:
environment keys (list and map forms), `env_file` paths, `secrets:` names, and volume targets
under configured secret paths. Values in `environment:` are never copied; an entry with a literal
non-interpolated value matching a secret pattern yields an `inline-value` finding by name.

## R3. Patterns and rules are config

Default key patterns (overridable): `*_PASSWORD`, `*_SECRET`, `*_TOKEN`, `*_KEY`, `*_API_KEY`.
Mapping rules: `{ ref: "<stack>/<NAME>" | glob, entry: "<folder>/<name>" | template }`. Rotation
rules: `{ match: glob, rotateEveryDays, runbook? }`; first match wins.

## R4. Relation to TASK-72

Separate. This card never holds values; the broker needs a different trust posture and port.
