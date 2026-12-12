# Infrastructure drift: the IaC runners file

infra-plane can ask your infrastructure-as-code tool, on a schedule, whether the real world still
matches what the tool recorded: a **refresh-only plan** in each workspace you configure. Resources
whose real state differs are listed in the Drift report's **Infrastructure** section and raise one
`iac.drifted` Inbox item per workspace. The design is `specs/073-scheduled-drift/` and
[ADR-0061](adr/0061-iac-runner-port.md).

**It reads; it never applies.** The runner is called with `plan` only. There is no apply method
anywhere in infra-plane for IaC, and a drift check never changes infrastructure, the tool's state
or a lock. What to do about IaC drift is the operator's. How a check is scheduled, and the opt-in
reconcile of stacks, are in [`drift-checks.md`](drift-checks.md).

This page is written to be followed step by step, by a person or by an AI setup flow. Each adapter
has the same four parts: what it runs, every config key, a copy-paste example, and how to verify.
Every path, name and token below is a placeholder (`example.internal`, `PROVIDER_TOKEN`): replace
them with your own, and keep real names and values out of any public repository.

## Concepts

- A **workspace** is one directory the tool plans in, with an id you choose. Several can be
  configured, of different adapters.
- An **adapter** is the way infra-plane talks to a tool. Adapters: `terraform` (the `terraform` or
  `tofu` command-line tool, selected by `binary`) and `fake` (the demo and setup trials).
- A **finding** names a resource address (`example_vm.web`), an action (`update`, `delete`, ...)
  and the **names** of the attributes that differ. No attribute value is ever read into a record,
  shown, logged or sent to an agent; an attribute the tool marks sensitive is named `(sensitive)`.
- A workspace in a check is **in sync**, **drifted** or **failed**. A failure carries one error word:
  `timeout` (the workspace's `timeoutSec` or the check's deadline passed), `not-installed` (the
  binary was not found), `exit-error` (the tool exited with an error, for example a provider
  credential problem), `unparseable` (its output was not the JSON it should print) or `unreachable`
  (the workspace directory is missing or the runner could not be reached). One failing workspace
  never stops the others.

## Turn it on

Set one of these in the deployment's environment:

| Variable      | Meaning                                                                                                                                                |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `IP_IAC_FILE` | Path of the IaC file described below. Start-up is refused, naming the key and this page, when the file is not valid.                                   |
| `IP_IAC`      | `fake`. Demo only: one workspace in sync and one drifted, with placeholder resources. Refused when `NODE_ENV=production` or when `IP_IAC_FILE` is set. |

With neither set, and no desired-state source, there is no drift check: the **Drift check** job
kind is not offered in the schedule form. A binary that is missing does not stop start-up; that
workspace is reported `failed: not-installed` when a check runs.

## The IaC file

`IP_IAC_FILE` names a JSON file of this shape. A key that is not listed here is an error, so a
misspelling is caught at start-up and not ignored. No key holds a secret: the credentials the tool
needs are named by `env` and come from the deployment's environment (filled from your password
manager), never written in the file.

```json
{
  "workspaces": [
    {
      "id": "network",
      "adapter": "terraform",
      "root": "/srv/iac/network",
      "binary": "tofu",
      "env": ["PROVIDER_TOKEN"]
    }
  ],
  "reconcile": ["docker-example-01/shop"]
}
```

| Key          | Required | Meaning                                                                                                                                                                                                              |
| ------------ | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `workspaces` | no       | A list of workspaces (below). Default none.                                                                                                                                                                          |
| `reconcile`  | no       | A list of `host/stack` keys, such as `docker-example-01/shop`, that opt in to reconcile by configuration. Default none. Needs deploy runners (`IP_DEPLOY_FILE`). See [`drift-checks.md`](drift-checks.md#reconcile). |

At least one workspace or one `reconcile` key must be listed. A workspace has these keys; the rest
belong to one adapter each and are listed in its section. A key set on an adapter that does not use
it is an error.

| Key       | Required | Meaning                                                                                                                       |
| --------- | -------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `id`      | yes      | Unique within the file. Starts with a letter or digit; letters, digits, `_`, `.` and `-` only. Shown on the report and Inbox. |
| `adapter` | yes      | `terraform` or `fake`.                                                                                                        |

## Adapter `terraform`: Terraform or OpenTofu

### What it runs

In the workspace's directory, as an argument vector with no shell:

```
<binary> plan -input=false -no-color -lock=false -refresh-only -detailed-exitcode -json [-var-file=<file> ...]
```

- `-refresh-only` asks the tool to compare real infrastructure with its state, changing nothing.
- `-detailed-exitcode` makes the exit code the answer: `0` in sync, `2` drift, anything else
  (usually `1`) a failure.
- `-json` makes the output machine readable. infra-plane reads the `resource_drift` lines, keeps the
  resource address, the action and the attribute names, and drops everything else (every value,
  every other line, all of standard error).
- **`-lock=false`**: a check only reads, so it must not hold the state lock and block an operator's
  own plan or apply. The cost is that a check running at the same moment as an apply may read a
  state that is changing; the next check corrects it.
- The process gets only `PATH` and the variables named in `env`. Their values are redacted from
  anything infra-plane keeps. The process group is killed when `timeoutSec` or the check's
  deadline passes.
- Exit `2` with no `resource_drift` line (older tools, or output the adapter cannot read) is shown
  as drifted with "the plan found drift but gave no details".

### Keys

| Key          | Required | Meaning                                                                                                                                                                                 |
| ------------ | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `root`       | yes      | The directory the plan runs in (where the `.tf` files and the backend configuration are), as the infra-plane process sees it.                                                           |
| `binary`     | no       | `terraform` (default), `tofu`, or a path to either, for example `/usr/local/bin/tofu`. Letters, digits and `. / _ + @ -` only; it may not start with `-`.                               |
| `varFiles`   | no       | A list of variable files, each passed as `-var-file=<file>` (relative to `root` or absolute). They may name secrets; the file's content is never read.                                  |
| `env`        | no       | Names of environment variables of the infra-plane process that the tool may see: provider credentials (for example `PROVIDER_TOKEN`), `TF_VAR_*`, a backend token. Values are redacted. |
| `timeoutSec` | no       | Longest one check may run, in seconds (1 to 86400). Default 300.                                                                                                                        |

### Example

```json
{
  "workspaces": [
    {
      "id": "network",
      "adapter": "terraform",
      "root": "/srv/iac/network",
      "binary": "tofu",
      "varFiles": ["prod.tfvars"],
      "env": ["PROVIDER_TOKEN", "TF_VAR_site"],
      "timeoutSec": 600
    },
    {
      "id": "compute",
      "adapter": "terraform",
      "root": "/srv/iac/compute",
      "env": ["PROVIDER_TOKEN"]
    }
  ]
}
```

Deployment steps, in order:

1. Make the check work by hand first, as the user infra-plane runs as, with the same environment:
   `cd /srv/iac/network && tofu plan -input=false -no-color -lock=false -refresh-only -detailed-exitcode`.
   Exit code 0 or 2 means it works; fix initialisation (`init`), the backend and credentials until
   it does. infra-plane never runs `init`.
2. Make the binary, the workspace directories, the var files and the backend's credentials
   available to the infra-plane process. In a container, install the tool in the image or mount it,
   and mount the directories read-only (a refresh-only plan does not write them, apart from the tool's
   own `.terraform` directory, which must exist already from your own `init`).
3. Put the credential values in the service's environment, filled from your password manager or
   secret store (for example `PROVIDER_TOKEN` from a Vaultwarden item through your deployment's
   secret injection), and name only the variables in `env`. The values never go in the IaC file.
4. Write the IaC file (for example `/etc/infra-plane/iac.json`) and mount it read-only.
5. Set `IP_IAC_FILE=/etc/infra-plane/iac.json` in the service's environment and restart
   infra-plane.

### Verify

1. Start-up succeeds. A problem names the key and this page, for example
   `IP_IAC_FILE: /etc/infra-plane/iac.json: workspaces[0] "network": root is required (the directory the plan runs in) (see docs/iac-runners.md)`.
2. On **Agents**, add a schedule of kind **Drift check** (see [`drift-checks.md`](drift-checks.md))
   and press **Run now**.
3. `GET /api/drift-checks?limit=1` (operator session) answers the run with `workspacesDrifted` and
   `workspacesFailed` counts. `GET /api/drift-checks/<id>` lists each workspace with its `state`
   and, when it failed, its `errorWord`.
4. Open the **Drift** report: the **Infrastructure** section lists the workspace, in sync or with
   the resources that differ. A `failed` workspace names its word: `not-installed` means the
   binary is not on the infra-plane process's `PATH`, `exit-error` means step 1 does not pass for
   that process (check credentials and `init`), `unreachable` means `root` does not exist there.
5. To see a drifted result, change one thing outside the tool (for example rename a tag in the
   provider's console) in a workspace you may disturb, and run the check again. An `iac.drifted`
   item appears in the Inbox under **This week**, naming the resource and the attribute names.

## Adapter `fake`: a workspace that is always in sync

Takes only `id` and `adapter`. Use it to try the schedule, the report and the Inbox before a real
tool is set up. It is refused when `NODE_ENV=production`. `IP_IAC=fake` is the demo's two-workspace
variant: `network` in sync and `compute` drifted (`example_vm.web`, attributes `memory` and `tags`).

```json
{ "workspaces": [{ "id": "trial", "adapter": "fake" }] }
```

### Verify

Run a check as above: the **Infrastructure** section lists `trial` as in sync.

## What is stored and shown

Each check is one `drift-check` record (the latest 60 are kept). A workspace holds its id, its
state, an error word when it failed, and the resources that differ as address, action and
attribute names. Nothing else the tool printed is kept. The same data answers
`GET /api/drift-checks/<id>`, the report, the `iac.drifted` Inbox items, and the `get_drift` and
`list_drift_checks` tools agents read; none of them can start a check or change anything.
