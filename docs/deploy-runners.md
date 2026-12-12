# Deploy a stack: the deploy runners file

infra-plane deploys a stack through the same gate as every other change: a plan, an approval by an
operator, an apply. The plan shows what will change (a compose diff, the runner's own check-mode or
dry-run preview, the exact command, the blast radius); apply streams the runner's events into the
plan page as they happen; every deploy is recorded and the stack's Changes tab lists them, with
"Roll back to this" on an earlier one. The design is `specs/058-deploy-stack/` and
[ADR-0060](adr/0060-deploy-runner-port.md).

**Nothing deploys without an operator.** An agent or the assistant can plan a deploy or a rollback
(`plan_change` with `stack.deploy` or `stack.rollback`); only an operator approves and applies it.
infra-plane runs the command you configure here and nothing else. It does not write your playbook,
your Compose files or your repository.

This page is written to be followed step by step, by a person or by an AI setup flow. Each runner
has the same four parts: what it runs, every config key, a copy-paste example, and how to verify.
Every host name, path and image below is a placeholder (`docker-example-01`, `example.internal`):
replace them with your own, and keep real names out of any public repository.

## Concepts

- A **runner** is one configured way to deploy a stack. Kinds: `ansible` (runs a playbook),
  `compose` (runs a Compose command for the stack's directory on its host), `script` (runs a
  command of yours) and `fake` (the demo). Several runners can be configured.
- A runner serves the stacks its `stacks` globs match, written over `<host>/<stack>` (for example
  `docker-example-01/*`, `*/shop`, `*/*`). The first runner in the file whose glob matches a stack
  serves it. A stack no runner serves has no Deploy action; its page says which key would turn it
  on.
- A **revision** is what is deployed: a git commit id when the desired-state source is a git
  checkout, else a content hash of the stack's files. The **declared revision** is the one the
  source holds now. The **deployed revision** is the last one a successful deploy recorded.
- A **preview** is what a plan shows before approval. `compose-diff`: the declared compose files at
  the target revision against the last deployed revision (made by infra-plane from the desired-state
  source; secret-looking values are replaced by `***`). `check-diff`: the runner's own check mode
  (ansible's `--check --diff`). `dry-run`: the runner's own dry run (a script's `dryRunArgs`). Each
  runner offers the previews it can make. A preview that fails is shown as the failure in its place
  and the plan can still be approved: the operator decides.
- A **deploy** is one recorded run: stack, revision, previous revision, runner, outcome, who
  approved it, times and the last events. A **rollback** is a deploy plan whose target is an earlier
  revision that deployed successfully; it needs a source that can serve old revisions (a git
  checkout), and is shown disabled with the reason otherwise.
- A **runner event** is one line of the runner's output, classified as `task-start`, `ok`,
  `changed`, `failed`, `skipped` or plain `line`. The exit code, not the event kinds, decides the
  outcome, except that a last result of `failed` ends a run with exit code 0 as failed.

## Turn it on

Set one of these in the deployment's environment:

| Variable         | Meaning                                                                                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `IP_DEPLOY_FILE` | Path of the deploy file described below. Start-up is refused, naming the key and this page, when the file is not valid. Needs `IP_DESIRED_STATE_FILE`.       |
| `IP_DEPLOY`      | `fake`. Demo only: two fake runners for the demo's shop and proxy stacks. Refused when `NODE_ENV=production` or when `IP_DEPLOY_FILE` is set.                 |

A deploy reads the declared files and revisions from the desired-state sources, so set up
[`desired-state.md`](desired-state.md) first and keep the Compose files of the stacks you want to
deploy in a repository the `iac-dir` adapter reads (a git checkout, so that rollback works).

With neither variable set the feature is absent: `GET /api/deploys` answers an empty history with
no runner, no stack page offers Deploy, stack plans are refused as unsupported, and the
`list_deploys` tool is not offered.

## The deploy file

`IP_DEPLOY_FILE` names a JSON file of this shape. A key that is not listed here is an error, so a
misspelling is caught at start-up and not ignored. No key holds a secret: a token or an SSH key is
named by the environment variable (`tokenEnv`) or the file (`keyFile`) that holds it, never written
in the file.

```json
{
  "runners": [
    {
      "id": "playbook",
      "kind": "ansible",
      "stacks": ["docker-example-01/*"],
      "playbook": "/srv/iac/deploy-stack.yml",
      "inventory": "/srv/iac/inventory.ini",
      "extraVars": "stack={stack} host={host} revision={revision}"
    }
  ]
}
```

| Key       | Required | Meaning                                         |
| --------- | -------- | ----------------------------------------------- |
| `runners` | yes      | A list of at least one runner, in match order. |

A runner has these keys; the rest belong to one kind each and are listed in its section. A key set
on a kind that does not use it is an error.

| Key           | Required | Meaning                                                                                                                                                                                             |
| ------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`          | yes      | Unique within the file. Starts with a letter or digit; letters, digits, `_`, `.` and `-` only. Shown on plans and in the history.                                                                  |
| `kind`        | yes      | `ansible`, `compose`, `script` or `fake`.                                                                                                                                                           |
| `stacks`      | yes      | Globs over `<host>/<stack>`; `*` matches any run of characters. Each must contain a `/`. At least one.                                                                                              |
| `env`         | no       | Names of environment variables of the infra-plane process that the command may see (for example `ANSIBLE_CONFIG`). Their values are redacted from output. Nothing else is inherited except `PATH`. |
| `tokenEnv`    | no       | A variable name, or a list of them, holding tokens the command needs. Passed and redacted like `env`; each must be set at start-up, else start-up is refused.                                       |
| `redact`      | no       | A list of regular expressions; every match in the output, previews and stored events is replaced by `***`.                                                                                          |
| `deadlineSec` | no       | Longest a deploy may run, in seconds (1 to 86400). Default 900. The process group is killed when it passes and the deploy ends failed.                                                              |
| `keyFile`     | no       | Path of an SSH key or similar, as the infra-plane process sees it. Available to the templates as `{keyFile}`. Only the path is used; the key is never read by infra-plane.                          |
| `cwd`         | no       | The working directory of the command.                                                                                                                                                               |

`kind: "fake"` takes only `id`, `kind` and `stacks`.

### Templates

Wherever a key says "templated", `{host}`, `{stack}`, `{revision}` and `{keyFile}` are replaced
inside each argument, one argument at a time. Any other `{name}` is an error at start-up. A value
that could pass for an option (it starts with `-`) or holds an unusual character is refused when a
plan is made. `{keyFile}` needs `keyFile` to be set.

**Commands are argument vectors, never shell strings.** `"command": ["/srv/bin/deploy", "{stack}"]`
runs the program `/srv/bin/deploy` with the one argument `shop`. Pipes, `&&`, `$VAR` and quotes
inside an argument are not interpreted. If you need a shell, make a script and run that.

## Runner `ansible`: a playbook

### What it runs

```
<command> <playbook> [-i <inventory>] --extra-vars <extraVars> [args...]
```

`command` is `["ansible-playbook"]` unless set. The check-mode preview runs the same line with
`--check --diff` added before `args`. The playbook receives the stack through the extra vars; write
it so that it takes `stack`, `host` and `revision` as variables, deploys that stack and checks out
the revision (or ignores it when the host reads the repository itself).

Events come from ansible's default output lines (`TASK [...]`, `ok:`, `changed:`, `failed:`,
`fatal:`, `skipping:`) or, when `stdoutCallback` prints JSON event lines (ansible-runner style
`{"event": ..., "event_data": ..., "stdout": ...}`), from those. The process exit code decides the
outcome.

### Keys

| Key              | Required | Meaning                                                                                                                              |
| ---------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `playbook`       | yes      | Path of the playbook, templated.                                                                                                     |
| `command`        | no       | The program, as a list. Default `["ansible-playbook"]`. Use it for a wrapper or a virtualenv path.                                   |
| `inventory`      | no       | Path of the inventory, templated; passed as `-i`.                                                                                    |
| `extraVars`      | no       | One `--extra-vars` value, templated, for example `stack={stack} host={host} revision={revision}`.                                    |
| `args`           | no       | More arguments, templated, put last (for example `["--limit", "{host}"]`).                                                           |
| `stdoutCallback` | no       | Sets `ANSIBLE_STDOUT_CALLBACK` for the child (for example `json_lines`), so output arrives as structured events when the plugin does. |
| `previews`       | no       | `["check-diff"]` (the default) or `[]` to turn the check-mode preview off, for a playbook that does not support `--check`.           |

### Example

```json
{
  "runners": [
    {
      "id": "playbook",
      "kind": "ansible",
      "stacks": ["docker-example-01/*", "docker-example-02/*"],
      "playbook": "/srv/iac/deploy-stack.yml",
      "inventory": "/srv/iac/inventory.ini",
      "extraVars": "stack={stack} host={host} revision={revision}",
      "args": ["--limit", "{host}"],
      "env": ["ANSIBLE_CONFIG"],
      "tokenEnv": "VAULT_TOKEN_EXAMPLE",
      "redact": ["ghp_[A-Za-z0-9]+"],
      "deadlineSec": 1200
    }
  ]
}
```

A playbook it can run (placeholders; adapt to your layout):

```yaml
# /srv/iac/deploy-stack.yml
- hosts: "{{ host }}"
  tasks:
    - name: Update the repository checkout to the revision
      ansible.builtin.git:
        repo: https://git.example.internal/iac.git
        dest: /srv/iac
        version: "{{ revision }}"
    - name: Bring the stack up
      community.docker.docker_compose_v2:
        project_src: "/srv/iac/services/{{ stack }}"
        state: present
```

Deployment steps, in order:

1. Make the playbook run by hand once from the infra-plane container or machine, with
   `ansible-playbook /srv/iac/deploy-stack.yml -i /srv/iac/inventory.ini --extra-vars "stack=shop host=docker-example-01 revision=abc123" --check --diff`.
   Fix what it reports before involving infra-plane.
2. Make `ansible-playbook`, the playbook, the inventory and the SSH key readable by the user
   infra-plane runs as. Mount them read-only into the container if it runs in one.
3. Write the deploy file (for example `/etc/infra-plane/deploy.json`) and mount it read-only.
4. Set `IP_DEPLOY_FILE=/etc/infra-plane/deploy.json` in the service's environment (with
   `IP_DESIRED_STATE_FILE` already set) and restart infra-plane.

### Verify

1. Open the stack's page: a **Deploy** button with a "makes a plan" mark shows in the header. If it
   does not, the Overview says "No deploy runner serves this stack": check `stacks`.
2. `GET /api/deploys?stack=docker-example-01/shop` (operator session) answers
   `"runner": { "id": "playbook", "kind": "ansible", "previews": ["compose-diff", "check-diff"] }`
   and the `declaredRevision`.
3. Press Deploy. The plan page shows the revision pair, the **Compose diff**, the **Check-mode
   diff** (the playbook's own `--check --diff` output) and the exact command under "The raw
   change", with `{revision}` and `{stack}` filled in. A failing check mode shows its error in place
   of the diff. Nothing has run yet: reject the plan to stop here.
4. Approve and Apply on a stack you may deploy. Events appear under the plan as the playbook runs;
   the plan ends `applied` with outcome `succeeded` or `failed`, and the stack's **Changes** tab lists
   the deploy.
5. Start-up errors name the key and this page, for example
   `IP_DEPLOY_FILE: /etc/infra-plane/deploy.json: runners[0] "playbook": playbook is required (see docs/deploy-runners.md)`.

## Runner `compose`: a Compose command on the host

### What it runs

```
<transport...> <command...> --project-directory <directory> <deployArgs...>
```

`command` is `["docker", "compose"]`, `deployArgs` is `["up", "-d", "--remove-orphans"]` and
`transport` is empty unless set. An empty transport runs the command on the machine infra-plane
runs on (for example a host that has the Docker socket). A transport carries the command to the
stack's host, usually over SSH: `["ssh", "-i", "{keyFile}", "{host}"]` makes
`ssh -i <keyFile> docker-example-01 docker compose --project-directory /srv/stacks/shop up -d --remove-orphans`.
The remote side joins the arguments for its own shell, which is why each substituted value is
checked first. This runner offers only the compose diff (made by infra-plane); Compose has no check
mode. It pulls and runs whatever the host's own checkout of the stack holds, so the host must
already be at the revision (for example by a pull job, or a `deployArgs` that the stack's directory
makes sufficient); infra-plane records the revision it was asked to deploy.

### Keys

| Key          | Required | Meaning                                                                                                      |
| ------------ | -------- | ------------------------------------------------------------------------------------------------------------ |
| `directory`  | yes      | The stack's directory on the host, templated, for example `/srv/stacks/{stack}`.                             |
| `command`    | no       | The Compose program, as a list. Default `["docker", "compose"]`; `["docker-compose"]` for the old binary.    |
| `transport`  | no       | An argument prefix that carries the command to the host, templated. Default none (run here).                 |
| `deployArgs` | no       | Arguments after the project directory, templated. Default `["up", "-d", "--remove-orphans"]`.                |

### Example

```json
{
  "runners": [
    {
      "id": "compose-ssh",
      "kind": "compose",
      "stacks": ["docker-example-01/*"],
      "transport": ["ssh", "-i", "{keyFile}", "-o", "BatchMode=yes", "deploy@{host}"],
      "keyFile": "/run/secrets/deploy_ssh_key",
      "directory": "/srv/stacks/{stack}",
      "deployArgs": ["up", "-d", "--remove-orphans", "--pull", "always"],
      "deadlineSec": 600
    }
  ]
}
```

Deployment steps, in order:

1. From the infra-plane container or machine, run by hand:
   `ssh -i /run/secrets/deploy_ssh_key -o BatchMode=yes deploy@docker-example-01 docker compose --project-directory /srv/stacks/shop ps`.
   It must work without a prompt (host key accepted, key authorised, the user may run Docker).
2. Mount the key read-only at the `keyFile` path. Give the key only the rights the deploy user
   needs on that host.
3. Write the deploy file, mount it read-only, set `IP_DEPLOY_FILE`, and restart infra-plane.

### Verify

1. The stack page shows **Deploy** and `GET /api/deploys?stack=<host>/<stack>` names runner
   `compose-ssh` with `"previews": ["compose-diff"]`.
2. Press Deploy. The plan page shows the **Compose diff** and, under "The raw change", the command
   line. The `{keyFile}` placeholder is replaced by its path (a path, not the key).
3. Reject the plan if you only wanted to check. To run it for real, approve and apply on a stack
   you may deploy; the events are Compose's own lines (`Container shop-web-1 Started` shows as
   `changed`, `Running` and `Healthy` as `ok`, a line with `Error` as `failed`).

## Runner `script`: a command of your own

### What it runs

```
<command...> <args...>            (a deploy)
<command...> <args...> <dryRunArgs...>   (the dry-run preview)
```

Everything is templated. The script's standard output and standard error are read line by line.
A line that is a JSON object `{"kind": "ok", "text": "web is up"}` (kinds `task-start`, `ok`,
`changed`, `failed`, `skipped`, `line`) becomes that event; any other line is a plain `line` event.
The exit code decides the outcome: 0 is `succeeded`.

### Keys

| Key          | Required | Meaning                                                                                                                  |
| ------------ | -------- | ------------------------------------------------------------------------------------------------------------------------ |
| `command`    | yes      | The program and its leading arguments, as a list, templated. The first element is the program.                           |
| `args`       | no       | More arguments, templated.                                                                                               |
| `dryRunArgs` | no       | Appended after `args` for the dry-run preview. Setting it turns the **Dry run** preview on; unset, none is offered.      |

### Example

```json
{
  "runners": [
    {
      "id": "deploy-script",
      "kind": "script",
      "stacks": ["*/*"],
      "command": ["/srv/bin/deploy-stack"],
      "args": ["--host", "{host}", "--stack", "{stack}", "--revision", "{revision}"],
      "dryRunArgs": ["--dry-run"],
      "env": ["REGISTRY_URL"],
      "tokenEnv": ["REGISTRY_TOKEN"],
      "deadlineSec": 1800
    }
  ]
}
```

A script it can run, which prints structured events (placeholders):

```sh
#!/bin/sh
# /srv/bin/deploy-stack --host H --stack S --revision R [--dry-run]
set -eu
echo '{"kind":"task-start","text":"pull images"}'
# ... your commands ...
echo '{"kind":"ok","text":"stack is up"}'
```

### Verify

1. Run the script by hand with the arguments the plan would use, and with `--dry-run`. Both must
   exit 0 and print what you want to see.
2. Start infra-plane with the file. The stack page shows **Deploy**, and
   `GET /api/deploys?stack=...` lists `"previews": ["compose-diff", "dry-run"]`.
3. Press Deploy. The plan page shows the **Dry run** preview (the script's output with
   `--dry-run`) and the command. A dry run that exits non-zero is shown as a failed preview with its
   last lines; the plan can still be approved.
4. Make the script print a token you gave it in `tokenEnv` and apply on a throwaway stack: the
   output shows `***` in its place.

## Runner `fake`: the demo

### What it runs

Nothing. The fake runner streams a short scripted run, offers a compose diff and a check diff, and
touches no host. `IP_DEPLOY=fake` configures two: `demo-runner` serves `*/shop` and succeeds;
`demo-failing-runner` serves `*/proxy` and fails after its first event, so the failure path (the
`deploy.failed` Inbox item with the last events) can be seen. With the demo desired-state source
(`IP_DESIRED_STATE=fake`) the shop and the proxy each have two revisions, and the demo records one
earlier deploy of the first revision of each when it starts.

### Keys

In a deploy file, `{ "id": "demo", "kind": "fake", "stacks": ["*/shop"] }` makes one fake runner
with the default script. It takes no other key. `kind: "fake"` is refused when
`NODE_ENV=production`.

### Example

```json
{ "runners": [{ "id": "demo", "kind": "fake", "stacks": ["docker-example-01/*"] }] }
```

### Verify

1. Start the demo (`docker compose -f deploy/compose.demo.yaml up --build`), open the shop stack,
   press **Deploy**: the plan shows `shop-rev-1 → shop-rev-2`, a compose diff of the image bump and
   a check diff.
2. Approve and Apply: events stream (`TASK [pull images]`, `web is up`); the plan ends `succeeded`.
3. Open the stack's **Changes** tab: two deploys; the earlier offers **Roll back to this**.
4. Open the proxy stack and Deploy: apply ends `failed`, and the Inbox holds "Deploy of proxy
   failed" with the runner's events.

## Several runners at once

- Runners are tried in file order; the first whose `stacks` glob matches `<host>/<stack>` serves
  the stack. Put specific globs before general ones (`*/shop` before `*/*`).
- Each stack has one runner. Two runners cannot deploy the same stack, which keeps its history in one
  place.

## Security notes

- **Every deploy is a plan an operator approves.** An agent can propose one; the gate refuses an
  apply from anyone but an operator. The plan page shows the exact command before approval.
- **No shell.** Commands are argument vectors with `shell: false`. A value substituted into a
  template is checked (no leading `-`, a short list of allowed characters), so a stack name cannot
  inject an option.
- **Least environment.** The child gets `PATH` and only the variables named in `env` and
  `tokenEnv`. Credentials come from deployment configuration (`keyFile`, `tokenEnv`), never the file
  or the repository, and are not read by infra-plane itself.
- **Redaction.** Every value of an allowlisted variable, and every `redact` match, is replaced by
  `***` in events, previews, plans, deploy records, the Timeline, the Inbox and the model's context.
  Compose diffs also hide the value of secret-named assignments (`*_PASSWORD: ***`). Values shorter
  than four characters are not redacted, so do not use a one character secret.
- **Deadline.** A deploy that passes `deadlineSec` (default 15 minutes) has its whole process group
  killed and ends `failed`.
- **SSH.** Give the deploy key only the rights the deploy needs, pin the host key (do not disable
  host key checking), and prefer a dedicated user.
- **Public repositories.** Keep real host names, addresses and key paths in the deployment's own
  configuration, not in a repository.

## What it does and does not do

- It runs the command you configure, streams its output and records the result. It does not write
  playbooks or Compose files, change a repository, or manage hosts.
- A rollback deploys an earlier revision through the same runner; it does not undo data changes the
  deploy made (a migration, a volume). The plan says the services whose definition changed are
  recreated, so connections drop.
- Apply is refused when the stack changed after the plan was made (a new declared revision, or a
  running image differs): plan again.
- Two plans for one stack: the second's apply is refused after the first applies.
- The deploy record keeps the last 20 events; the plan's task log keeps the whole stream (up to the
  usual task log limit).

## Troubleshooting

| Symptom                                                | Likely cause and fix                                                                                                          |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| No Deploy button; the Overview names this page         | No runner's `stacks` glob matches `<host>/<stack>`, or `IP_DEPLOY_FILE` is unset in the running container's environment.      |
| Start-up refused: `... is not valid JSON`              | The file is not valid JSON. Comments and trailing commas are not allowed.                                                     |
| Start-up refused: `tokenEnv ... is not set`           | The variable named by `tokenEnv` is not in the container's environment.                                                       |
| Start-up refused: `set IP_DESIRED_STATE_FILE`          | Deploys read the declared files from the desired-state sources. Configure one ([`desired-state.md`](desired-state.md)).       |
| Deploy says "Up to date"                               | The declared revision is the one that last deployed successfully. Commit the change, or roll back to an earlier revision.     |
| Plan refused: `deploy.no_runner`                       | No runner serves that stack. Add a glob to a runner's `stacks`.                                                               |
| Plan refused: no desired-state source holds the files  | The stack is not declared by a source with files (the `catalog` adapter holds none). Use an `iac-dir` source.                 |
| Roll back to this is disabled                          | The declared source is not a git checkout, so it cannot serve an old revision. Point `iac-dir` `root` at a checkout.          |
| Compose diff says "No earlier deploy is recorded"      | The stack has no recorded successful deploy: every declared line is shown as added. It is a first deploy through infra-plane. |
| Check-mode diff shows a failure                        | The runner's check mode failed (the reason is shown). For ansible, a task that does not support `--check`; set `previews: []`. |
| Apply refused as stale                                 | The declared revision or a running image changed after the plan was made. Make a new plan.                                    |
| A deploy ends `failed` with "ran past its deadline"    | Raise `deadlineSec`, or fix the slow step.                                                                                    |
| A deploy ends `failed` with "could not start"          | The program in `command` is not on the infra-plane process's `PATH` or not executable. Use an absolute path.                  |
