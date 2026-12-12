# Desired vs actual: the desired-state sources file

infra-plane compares what your infrastructure repository declares with what is on each host and
what runs. The result is the Drift report (`/estate/reports/drift`), a "Declared vs running"
section on each stack's Changes tab, a "Disagrees with live state" section on a service's Docs
tab, and one `drift.detected` Inbox item per drifted stack. The assistant reads the same data with
the `get_drift` tool. The design is `specs/056-desired-vs-actual/`.

Every desired-state source is read-only: infra-plane never writes to a repository or a host.

This page is written to be followed step by step, by a person or by an AI setup flow. Each adapter
has the same four parts: what it reads, every config key, a copy-paste example, and how to verify.

## Concepts

- A **source** is one adapter instance, with an `id` (shown on the report and in the Inbox) and a
  **role**. `declared` means "what should run". `on-host` means "what is on the host's disk".
  Several sources can be configured at once.
- A **stack** is identified by a host and a stack name (`<host>/<stack>`). The host is the runtime
  host's name, the same name the Estate page shows.
- A **unit** is the runtime-neutral name of one workload's definition: a Compose service name.
  A unit has a declared image reference, compared as text with the image the workload runs.
- A **finding** is one disagreement: `undeclared`, `not-running`, `image-differs`, `unit-missing`,
  `unit-extra`, `host-differs`, `on-host-differs`, `conflicting-declarations` or
  `unresolved-variable`.
- Each stack gets a state per column: `in-sync`, `drifted`, `missing` or `unknown`. `unknown`
  means a source or file could not be read, which is not drift.

## Turn it on

Set one of these in the deployment's environment:

| Variable                | Meaning                                                                                                                                               |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `IP_DESIRED_STATE_FILE` | Path of the sources file described below. Start-up is refused, naming the key and this page, when the file is not valid.                              |
| `IP_DESIRED_STATE`      | `fake`. Demo only: one fake declared source for the demo runtime's stacks. Refused when `NODE_ENV=production` or when `IP_DESIRED_STATE_FILE` is set. |

With neither set the feature is absent: `GET /api/drift` answers an empty report, the Drift report
says no source is configured, and the `get_drift` tool is not offered.

Without a workload runtime (`IP_RUNTIME`) there is nothing running to compare: the Running column
is absent and the report lists declared stacks only.

## The sources file

`IP_DESIRED_STATE_FILE` names a JSON file of this shape. A key that is not listed here is an error,
so a misspelling is caught at start-up and not ignored.

```json
{ "sources": [{ "id": "repo", "adapter": "iac-dir", "role": "declared", "...": "..." }] }
```

| Key       | Required | Meaning                                                                                        |
| --------- | -------- | ---------------------------------------------------------------------------------------------- |
| `sources` | yes      | A list of at least one source.                                                                 |
| `id`      | yes      | Unique within the file. Starts with a letter or digit; letters, digits, `_`, `.` and `-` only. |
| `adapter` | yes      | `iac-dir`, `catalog` or `fake`.                                                                |
| `role`    | no       | `declared` (default) or `on-host`. `fake` is always `declared`.                                |

The remaining keys belong to one adapter each and are listed in its section. A key set on an adapter
that does not use it is an error.

## Adapter `iac-dir`: a directory of Compose files

### What it reads

A directory on the machine that runs infra-plane, usually a checkout of the infrastructure
repository that the deployment keeps fresh (a cron `git pull`, a sync job, a bind mount). It makes
no assumption about the repository's shape: a **layout manifest** of path patterns says where each
stack's Compose file is. For every file a pattern matches, the adapter reads the `services:` keys
as units and each service's `image:` as the declared image, exactly as written. It does not run
`docker compose`, so `include`, `extends` and `${VARIABLE}` interpolation are not resolved: an image
with an unresolved variable is compared by its literal text and the finding says "unresolved
variable". A service with no `image:` (it has `build:`) is a unit with no declared image.

It never writes, never runs a command and never follows a symbolic link out of the root. Files
larger than 1 MiB are reported, not read.

With `role: "on-host"` the same adapter reads a directory that holds a copy of what is on the host's
disk (for example a synced `/srv/stacks` tree), and the report adds an On host column.

### Keys

| Key        | Required                 | Meaning                                                                                                                                                               |
| ---------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `root`     | yes                      | The directory the patterns are relative to. An absolute path as the container or process sees it. A missing or unreadable root makes the source `unknown`, not empty. |
| `patterns` | yes                      | A list of at least one relative path pattern. Segments are separated by `/`.                                                                                          |
| `hosts`    | no                       | Repository host name to runtime host name, for a repository whose names differ from the runtime's. A name not listed passes through unchanged.                        |
| `host`     | when no `{host}` is used | The runtime host name of every stack the patterns match, for a repository that keeps one host's stacks in one directory.                                              |

Pattern rules:

- `{stack}` is required, exactly once. It captures one path segment: the stack name.
- `{host}` captures one path segment: the repository's host name. Use it at most once. Without it,
  the source's `host` key is required.
- `*` matches any run of characters inside one segment. Nothing else is special.
- A pattern is relative: no leading `/`, no `.` or `..` segment, no empty segment.
- `{host}`, `{stack}` and `*` never match a name that starts with a dot (so `.git` is skipped).
- A stack declared by two files of one source is kept once and the second file is reported.

### Example

A repository laid out as `services/<host>/<stack>/compose.yaml`, checked out at `/srv/iac`, where
the repository calls the host `docker-a` and the runtime calls it `docker-example-01`:

```json
{
  "sources": [
    {
      "id": "repo",
      "adapter": "iac-dir",
      "role": "declared",
      "root": "/srv/iac",
      "patterns": ["services/{host}/{stack}/compose.yaml"],
      "hosts": { "docker-a": "docker-example-01" }
    }
  ]
}
```

A repository with one directory of stacks per host and no host in the path (this source is for the
host `docker-example-01`), with a second pattern for files named `docker-compose.yml`:

```json
{
  "sources": [
    {
      "id": "repo-a",
      "adapter": "iac-dir",
      "root": "/srv/iac/host-a",
      "host": "docker-example-01",
      "patterns": ["{stack}/compose.yaml", "{stack}/docker-compose.yml"]
    }
  ]
}
```

A second source for what is on the host's disk (an on-host copy), next to the repository:

```json
{
  "sources": [
    {
      "id": "repo",
      "adapter": "iac-dir",
      "root": "/srv/iac",
      "patterns": ["services/{host}/{stack}/compose.yaml"]
    },
    {
      "id": "host-disk",
      "adapter": "iac-dir",
      "role": "on-host",
      "root": "/srv/host-copies",
      "patterns": ["{host}/{stack}/compose.yaml"]
    }
  ]
}
```

Deployment steps, in order:

1. Make the checkout reachable from the infra-plane container, read-only: add a bind mount such as
   `/srv/iac:/srv/iac:ro` to the service in `deploy/compose.yaml`.
2. Write the sources file (for example `/etc/infra-plane/desired-state.json`) and mount it the same
   way.
3. Set `IP_DESIRED_STATE_FILE=/etc/infra-plane/desired-state.json` in the service's environment.
4. Restart infra-plane.

### Verify

1. The report's **sources line** (top of `/estate/reports/drift`) lists the source: its id, adapter,
   role, a green "online" pill and when it was last read. A source that cannot be read shows an
   "offline" pill and the reason under it.
2. `GET /api/drift` (operator session) answers JSON; its `sources` array has one entry per source:
   `{ "id": "repo", "adapter": "iac-dir", "role": "declared", "ok": true, "error": null, "readAt": "..." }`.
   `ok: false` with an `error` names the file and line that did not parse, or the root that cannot
   be read.
3. `"error": "no file under the root matches ..."` means no pattern matched anything: check `root`,
   the `{host}` and `{stack}` segments and the file name.
4. A stack the repository declares appears in the report with a Declared pill of `in-sync`. A stack
   that only runs appears as `missing` under Declared with an `undeclared` finding.
5. Start-up errors name the key and this page, for example
   `IP_DESIRED_STATE_FILE: /etc/infra-plane/desired-state.json: sources[0] "repo": root is required (see docs/desired-state.md)`.

## Adapter `catalog`: placement from the service catalog

### What it reads

The service catalog (`IP_CATALOG`, `IP_CATALOG_FILE`; see [`service-catalog.md`](service-catalog.md)).
Each entry whose placement names a stack (`placement.stack` = `<host>/<stack>`) declares that stack
on that host. It declares placement only: no units and no images. A stack is compared with what
runs by name and host only, so this source can say "declared, not running" and "running on another
host", never "image differs".

It is also what feeds the "Disagrees with live state" section on a service's Docs tab: the
catalog's placement against the runtime. Catalog entries that could not be parsed are reported as
issues naming the entry.

### Keys

None beyond `id`, `adapter` and `role`. Setting `root`, `patterns`, `hosts` or `host` is an error.
`role` must stay `declared`. The adapter needs a configured catalog; without one, start-up is
refused.

### Example

```json
{
  "sources": [{ "id": "catalog", "adapter": "catalog" }]
}
```

Combine it with `iac-dir` to get both: the repository declares units and images, the catalog
declares where each service is meant to live.

### Verify

1. The sources line lists `catalog` with the adapter `catalog`.
2. `GET /api/drift` has `{ "id": "catalog", "adapter": "catalog", "role": "declared", "ok": true }`
   in `sources`.
3. `GET /api/services/<name>/disagreements` (operator session) answers `[]` for a service whose
   placed stack runs on that host, and a `placement` item with `live: "not running"` (or
   `running on <host>`) for one whose stack does not.

## Adapter `fake`: the demo

### What it reads

A built-in set of declarations for the demo runtime's stacks (`IP_RUNTIME=fake`): the proxy's image
is declared at a newer tag than the one running, the shop declares no cache although one runs, and
the metrics stack is not declared at all. Everything else is in sync. For demos and tests only.

### Keys

None beyond `id` and `adapter`. `role` must be `declared`. Refused when `NODE_ENV=production`.
`IP_DESIRED_STATE=fake` is the shortcut for a file with one `fake` source named `demo-repo`.

### Example

```json
{
  "sources": [{ "id": "demo-repo", "adapter": "fake" }]
}
```

### Verify

1. Open `/estate/reports/drift`. The sources line shows `demo-repo` (fake, declared).
2. Three stacks are drifted: `proxy` (`image-differs`), `shop` (`unit-extra`) and `metrics`
   (`undeclared`). The rest are `in-sync`.
3. `GET /api/drift` has `sources: [{ "id": "demo-repo", "adapter": "fake", "ok": true, ... }]` and
   the same three stacks first in `stacks`.

## Several sources at once

- Declared sources are merged by stack. Two `declared` sources that declare the same stack with
  different contents are both shown, and the row gets a `conflicting-declarations` finding.
- An `on-host` source is compared with the declared sources: a unit or image that differs gives an
  `on-host-differs` finding and a state in the On host column.
- A source that cannot be read does not hide the rest. Stacks only that source covered are
  `unknown`, and the source is named on the sources line and in `GET /api/drift` `sources`.

## What the compare does and does not do

- Running workloads outside any Compose project (shown as `ungrouped`) are not listed as
  `undeclared`, or every hand-run container would be a finding. They are listed only when a source
  declares a stack of that name.
- The comparison is on demand: opening the report, the stack tab, the Inbox or asking the assistant
  reads the sources and the runtime. Scheduled drift detection and alerts are a later card.
- Reading a Compose file as text is not rendering it. Desired state from Ansible variables or
  templated Compose is a later adapter.

## Troubleshooting

| Symptom                                             | Likely cause and fix                                                                                                 |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| The report says no source is configured             | `IP_DESIRED_STATE_FILE` (or `IP_DESIRED_STATE=fake`) is unset in the running container's environment.                |
| Start-up refused: `... is not valid JSON`           | The sources file is not valid JSON. Comments and trailing commas are not allowed.                                    |
| Source offline: `root directory ... cannot be read` | The path is wrong or not mounted into the container. Check the bind mount and that the path is the container's path. |
| Source ok but `no file under the root matches`      | The patterns match nothing. Check the segment names and the file name (`compose.yaml` or `docker-compose.yml`).      |
| Every running stack is `undeclared`                 | The runtime's host names differ from the repository's. Add them to `hosts`, or set `host`.                           |
| A stack is `unknown`                                | The file for it did not parse (the sources line names it, with the line), or its host is not reachable.              |
