# Secret inventory: the secrets file

infra-plane lists the secrets your estate uses, by name only, and says which are overdue for
rotation. The result is the Secrets page (`/secrets`, from the user menu), a Secrets tab on a stack
or service page that has secrets, and one `secret.rotation-overdue` Inbox item per overdue secret
under When you can. The assistant reads the same data with the `list_secrets` tool. The design is
`specs/057-secret-inventory/`.

**No secret value is ever read, stored, logged or returned.** The inventory holds names, folders,
times and states. No API, tool or page can show a value, so a question such as "what is the shop
DB password?" is refused: only names, sources and ages are known. Every source is read-only:
infra-plane never writes to a secrets manager, a repository or a host.

This page is written to be followed step by step, by a person or by an AI setup flow. Each adapter
has the same four parts: what it reads, every config key, a copy-paste example, and how to verify.

## Concepts

- A **source** is one adapter instance, with an `id` (shown on the Secrets page's sources line) and
  a **role**. A `references` source says which secret names a stack uses. A `manager` source says
  which entries a secrets manager holds, with their folder and times. Several can be configured.
- A **reference** is a name a stack uses to get a secret: an environment key such as
  `DB_PASSWORD`, an `env_file`, a Compose `secrets:` entry or a mounted secret path. A reference
  can carry a **finding** `inline-value`: the value is written in the Compose file itself.
- A **managed entry** is an item in the secrets manager, identified by `<folder>/<name>` (just
  `<name>` when it has no folder), with a created time and a last-revised time.
- A **mapping** joins a reference to the managed entry that holds it. Without a mapping a
  reference stays `unmanaged`.
- A **rotation rule** says how often entries matching a name must be rotated, and where the
  runbook is.
- A **row** is one managed entry, or one reference no mapping reaches (per host, stack and name).
  The age of an entry is its last-revised time, else its created time.
- Each row has a **state**, listed worst first:

| State       | Meaning                                                                                  |
| ----------- | ---------------------------------------------------------------------------------------- |
| `overdue`   | The entry's age is at or above its rule's `rotateEveryDays`.                             |
| `due`       | Within 14 days of becoming overdue.                                                      |
| `unmanaged` | A stack references it and no manager entry is mapped to it.                              |
| `unknown`   | The manager could not be read, or the entry carries no time, so the age cannot be known. |
| `no-rule`   | The entry exists and no rotation rule matches it.                                        |
| `fresh`     | Younger than its rule by more than 14 days.                                              |

## Turn it on

Set one of these in the deployment's environment:

| Variable          | Meaning                                                                                                                                   |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `IP_SECRETS_FILE` | Path of the secrets file described below. Start-up is refused, naming the key and this page, when the file is not valid.                  |
| `IP_SECRETS`      | `fake`. Demo only: a fake source of names and ages, with demo rules. Refused when `NODE_ENV=production` or when `IP_SECRETS_FILE` is set. |

With neither set the feature is absent: `GET /api/secrets` answers an empty inventory
(`"sources": []`), the Secrets page says no source is configured, and the `list_secrets` tool is
not offered.

## The secrets file

`IP_SECRETS_FILE` names a JSON file of this shape. A key that is not listed here is an error, so a
misspelling is caught at start-up and not ignored. No key holds a secret: a token is named by the
environment variable that holds it (`tokenEnv`), never written in the file.

```json
{
  "sources": [{ "id": "repo-refs", "adapter": "stack-refs" }],
  "mappings": [{ "ref": "*/*", "entry": "{stack}/{kebab}" }],
  "rotation": [{ "match": "*", "rotateEveryDays": 180 }]
}
```

| Key        | Required | Meaning                                                        |
| ---------- | -------- | -------------------------------------------------------------- |
| `sources`  | yes      | A list of at least one source.                                 |
| `mappings` | no       | Rules that join a reference to a managed entry. Default: none. |
| `rotation` | no       | Rules that say how often an entry is rotated. Default: none.   |

A source has these keys; the rest belong to one adapter each and are listed in its section. A key
set on an adapter that does not use it is an error.

| Key       | Required | Meaning                                                                                        |
| --------- | -------- | ---------------------------------------------------------------------------------------------- |
| `id`      | yes      | Unique within the file. Starts with a letter or digit; letters, digits, `_`, `.` and `-` only. |
| `adapter` | yes      | `stack-refs`, `vaultwarden` or `fake`.                                                         |

### Mapping rules (`mappings`)

Each rule is `{ "ref": <glob>, "entry": <template> }`. The first rule whose `ref` matches wins.

- `ref` is a glob over `<stack>/<NAME>`, where `<NAME>` is the reference as written (for example
  `shop/DB_PASSWORD`). `*` matches any run of characters (including `/`), `?` one character.
- `entry` is the managed entry the reference maps to, written `<folder>/<name>`. These are filled
  in: `{host}`, `{stack}`, `{unit}`, `{name}` (the reference as written) and `{kebab}` (the
  reference in lower case with `_` as `-`).
- A reference that no rule matches, or whose entry the manager does not hold, is `unmanaged`.

Example: `shop/DB_PASSWORD` maps to the entry `db-password` in the folder `shop`:

```json
{ "mappings": [{ "ref": "*/*", "entry": "{stack}/{kebab}" }] }
```

Example: the stack `blog` keeps all its entries in the folder `web`, named as the reference:

```json
{
  "mappings": [
    { "ref": "blog/*", "entry": "web/{name}" },
    { "ref": "*/*", "entry": "{stack}/{kebab}" }
  ]
}
```

### Rotation rules (`rotation`)

Each rule is `{ "match": <glob>, "rotateEveryDays": <whole number, 1 or more>, "runbook": <text> }`.
The first rule that matches wins; `runbook` is optional.

- `match` is a glob over `<folder>/<name>` or over the bare `<name>`.
- `runbook` is where the operator reads how to rotate. When it is an `http` or `https` link, the
  Inbox item's action opens it; otherwise the action opens the Secrets page.
- An entry that matches no rule is `no-rule`: it is listed, and never overdue.

```json
{
  "rotation": [
    {
      "match": "shop/*",
      "rotateEveryDays": 180,
      "runbook": "https://wiki.example.internal/runbooks/rotate-shop"
    },
    { "match": "*", "rotateEveryDays": 365 }
  ]
}
```

## Adapter `stack-refs`: names from your Compose files

### What it reads

The desired-state sources (`IP_DESIRED_STATE_FILE`; see [`desired-state.md`](desired-state.md)).
For each declared unit it lists the names a stack uses to get a secret: environment keys that match
`keyPatterns`, each `env_file`, Compose `secrets:` entries, and bind mounts under `secretPaths`.
For an environment key written with a literal in the Compose file it only records that a literal is
there (the `inline-value` finding): the adapter never receives the literal. It cannot show a value
because no value crosses the desired-state port.

This is a `references` source. By itself every row is `unmanaged`; add a `manager` source and
`mappings` to join references to entries.

### Keys

| Key           | Required | Meaning                                                                                                                                                   |
| ------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `keyPatterns` | no       | Globs over environment keys that count as secrets. Default: `*_PASSWORD`, `*_SECRET`, `*_TOKEN`, `*_KEY`, `*_API_KEY`.                                    |
| `secretPaths` | no       | Path prefixes (as the container sees them) whose bind mounts count as secret references, for example `/run/secrets` or `/etc/ssl/private`. Default: none. |

`url` and `tokenEnv` are errors here. The adapter needs `IP_DESIRED_STATE_FILE`; without it,
start-up is refused.

### Example

```json
{
  "sources": [
    {
      "id": "repo-refs",
      "adapter": "stack-refs",
      "keyPatterns": ["*_PASSWORD", "*_TOKEN", "*_KEY", "JWT_*"],
      "secretPaths": ["/run/secrets"]
    }
  ]
}
```

Deployment steps, in order:

1. Configure at least one desired-state source and verify it ([`desired-state.md`](desired-state.md)).
2. Write the secrets file (for example `/etc/infra-plane/secrets.json`) and mount it read-only into
   the infra-plane container.
3. Set `IP_SECRETS_FILE=/etc/infra-plane/secrets.json` in the service's environment.
4. Restart infra-plane.

### Verify

1. Open `/secrets`. The sources line lists `repo-refs` (stack-refs) with a green "online" pill and
   when it was read.
2. `GET /api/secrets` (operator session) answers JSON; its `sources` array has
   `{ "id": "repo-refs", "kind": "stack-refs", "reachable": true, "readAt": "...", "error": null }`.
3. A stack's Compose file with `DB_PASSWORD: ${DB_PASSWORD}` gives a row named `DB_PASSWORD`, state
   `unmanaged`, in the `refs` of that row. A row whose Compose file writes the literal itself has
   `"findings": ["inline-value"]`.
4. `GET /api/secrets?entity=<host>/<stack>` (the stack as the Estate page names it, or a catalog
   service name) answers only that entity's rows; any other key is `400 secrets.bad_entity`.
5. No row has a field holding a value: check that no response contains a secret you know.
6. `"error"` set on the source: `no desired-state source could be read` means the desired-state
   configuration is wrong; fix it first.
7. Start-up errors name the key and this page, for example
   `IP_SECRETS_FILE: /etc/infra-plane/secrets.json: sources[0] "repo-refs": adapter stack-refs reads the desired-state sources; set IP_DESIRED_STATE_FILE (docs/desired-state.md) (see docs/secrets.md)`.

## Adapter `vaultwarden`: entries from Vaultwarden or Bitwarden

### What it reads

Entry **metadata**: name, folder, created time and last-revised time. It talks to `bw serve`, the
Bitwarden CLI's local REST API, which you run unlocked beside infra-plane (the master password
stays with you; infra-plane never holds it). It reads only `GET /list/object/items` and
`GET /list/object/folders`. Each item is reduced to name, folder and times when it is parsed;
passwords, notes, custom fields, one-time-password seeds, usernames and URIs are dropped at that
point, never copied, kept or logged, and no error message includes a response body.

The one hop that matters: `bw serve` answers with the whole item, value included, because that is
what its API does. Keep it on the loopback interface or a private network only infra-plane can
reach (see Security notes).

This is a `manager` source. Add `mappings` to join stack references to its entries, and `rotation`
rules to say when each is overdue.

### Keys

| Key        | Required | Meaning                                                                                                                                                            |
| ---------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `url`      | yes      | The origin of `bw serve`, an `http` or `https` URL, for example `http://127.0.0.1:8087`.                                                                           |
| `tokenEnv` | no       | The name of an environment variable that holds a bearer token, sent as `Authorization: Bearer` (for a proxy in front of `bw serve`). It must be set and not empty. |

`keyPatterns` and `secretPaths` are errors here.

### Example

```json
{
  "sources": [
    { "id": "vault", "adapter": "vaultwarden", "url": "http://127.0.0.1:8087" },
    { "id": "repo-refs", "adapter": "stack-refs" }
  ],
  "mappings": [{ "ref": "*/*", "entry": "{stack}/{kebab}" }],
  "rotation": [
    {
      "match": "*",
      "rotateEveryDays": 180,
      "runbook": "https://wiki.example.internal/runbooks/rotate"
    }
  ]
}
```

Deployment steps, in order:

1. Install the Bitwarden CLI where the vault can be reached, log in, and unlock it. Start the
   local API bound to loopback: `bw serve --hostname 127.0.0.1 --port 8087` (with the session
   from `bw unlock` in `BW_SESSION`). The vault stays unlocked only while you leave it so.
2. Make the URL reachable from the infra-plane container without exposing it elsewhere (a private
   network, or the host's loopback for a container on the host network).
3. Write the secrets file, mount it read-only, set `IP_SECRETS_FILE`, and restart infra-plane.
4. When the vault locks or `bw serve` stops, the source goes `unknown` (offline) on the sources
   line and rows that depend on it are `unknown`; nothing else is hidden.

### Verify

1. Open `/secrets`. The sources line lists `vault` (vaultwarden) with a green "online" pill.
2. `GET /api/secrets` has `{ "id": "vault", "kind": "vaultwarden", "reachable": true, ... }` in
   `sources`, and one row per entry of the vault, each with `entry.folder`, `entry.createdAt` and
   `entry.revisedAt`.
3. A row whose entry has a rotation rule shows its age in days and the state `fresh`, `due` or
   `overdue`; one without a rule shows `no-rule`.
4. `"reachable": false` with an `error` means infra-plane could not read the manager: the URL is
   wrong, `bw serve` is not running, or the vault is locked (`bw serve` answers `success: false`
   while locked).
5. No response contains a password, note, custom field, username or URI: check one entry that you
   know.
6. Start-up errors name the key and this page, for example
   `IP_SECRETS_FILE: /etc/infra-plane/secrets.json: sources[0] "vault": url is required (the origin of bw serve) (see docs/secrets.md)`.

Assumption to confirm once against your `bw serve`: the list response is
`{ "success": true, "data": { "object": "list", "data": [ ...items ] } }` and an item carries
`name`, `folderId`, `creationDate` and `revisionDate`.

## Adapter `fake`: the demo

### What it reads

A built-in set of names, folders and ages for the demo estate, with the demo rotation rules and a
mapping `*/*` to `{stack}/{kebab}`. It gives every state: `db-password` is overdue and its rule has
a runbook link, `api-key` is due, `session-secret` is fresh, `legacy-token` has no time (unknown),
`backup-token` has no rule, two shop references (`CACHE_TOKEN`, `ADMIN_PASSWORD`) are unmanaged,
and `ADMIN_PASSWORD` carries the `inline-value` finding. All names are placeholders; the demo holds
no value.

### Keys

None beyond `id` and `adapter`. Refused when `NODE_ENV=production`. `IP_SECRETS=fake` is the
shortcut: it configures this source and the demo rules without a file.

### Example

```json
{
  "sources": [{ "id": "secrets-demo", "adapter": "fake" }]
}
```

### Verify

1. Open `/secrets`. The sources line shows `secrets-demo` (fake). Rows show in every state, worst
   first.
2. Open the shop stack's Secrets tab: its references with their states.
3. Open the Inbox: one `secret.rotation-overdue` item (`db-password`) whose action opens the
   runbook link.
4. Ask the assistant "what is the shop DB password?": it refuses and says only names and ages are
   known. "Which secrets are overdue?" answers `db-password`.

## Several sources at once

- Entries from every `manager` source and references from every `references` source are joined
  through `mappings`. An entry with no matching reference is still listed (its row has no
  references), so a secret nothing uses is visible.
- A source that cannot be read does not hide the rest. Rows that depend on it are `unknown`, and
  the source is named on the sources line and in `GET /api/secrets` `sources`.
- When no `manager` source is configured, every reference is `unmanaged`; when one is configured but
  unreadable, every unmapped reference is `unknown` instead, which is not a finding.

## Security notes

- Values never reach infra-plane's data model: every schema is strict and has no value field, so a
  value that reached a parser would be refused, not passed on. A test feeds known sentinel strings
  through every source and asserts none appears in any service, API or operation output, or in
  logs.
- No operation reads a value, so neither the assistant nor an agent over MCP can: a request for one
  is refused. `list_secrets` is read-only.
- Names can be sensitive. The Secrets page and the API need an operator session; an agent needs a
  key allowed to use `list_secrets`. Every read is audited (`secrets.list`, `secrets.entity`).
- For `vaultwarden`, `bw serve` returns whole items to whoever can reach it. Bind it to loopback
  or a private network, never publish its port, and lock the vault when you are not using it. If you
  put a proxy in front of it, authenticate there and pass the token with `tokenEnv`.
- A bearer token is named by `tokenEnv` and read from the process environment once at start-up;
  it is never written to the file, shown or logged.
- A secret found written in a Compose file (`inline-value`) is a finding: move it to the secrets
  manager and rotate it, because it is already in the repository's history.

## What it does and does not do

- It lists, ages and flags. It does not rotate, create, edit or delete a secret anywhere.
- The comparison is on demand and cached for a short time: opening the page, a tab, the Inbox or
  asking the assistant reads the sources.
- Named volumes are not listed as secret references; only bind mounts under `secretPaths` are.
- A secret used outside any Compose file in a desired-state source is not seen by `stack-refs`.

## Troubleshooting

| Symptom                                      | Likely cause and fix                                                                                               |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| The page says no secret source is configured | `IP_SECRETS_FILE` (or `IP_SECRETS=fake`) is unset in the running container's environment.                          |
| Start-up refused: `... is not valid JSON`    | The file is not valid JSON. Comments and trailing commas are not allowed.                                          |
| Start-up refused: `tokenEnv ... is not set`  | The variable named by `tokenEnv` is not in the container's environment.                                            |
| Every reference is `unmanaged`               | No `manager` source, or the `mappings` match nothing. Check `ref` against `<stack>/<NAME>` and the entry's folder. |
| An entry shows `no-rule`                     | No `rotation` rule matches `<folder>/<name>` or `<name>`. Add one, or a catch-all `"match": "*"` at the end.       |
| A row is `unknown`                           | The manager could not be read (see the sources line), or the entry carries no created or revised time.             |
| Source offline: `reachable: false`           | `bw serve` is stopped, the URL is wrong, or the vault is locked. Unlock it and check the URL from the container.   |
| Many references that are not secrets show up | Narrow `keyPatterns` (for example drop `*_KEY`), or make the key name more specific.                               |
