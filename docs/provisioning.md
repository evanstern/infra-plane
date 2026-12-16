# Provision a VM through infrastructure as code

An operator fills a short form; infra-plane renders a new file from your template, shows what the
IaC tool would do, and opens a **draft pull request** that adds the file to your infrastructure
repository. People review and merge it on the forge. After the merge, infra-plane plans the change
at the merge revision, and an operator approves and applies that saved plan. The VM exists because
your IaC tool created it, from a file you reviewed: infra-plane never edits a repository's default
branch, never merges, and never runs an apply that was not planned, approved and fingerprinted.
The design is `specs/076-provision-via-iac/`.

This page is written to be followed step by step, by a person or by an AI setup flow. Every path,
repository and name below is a placeholder (`example.internal`, `example/infra`): replace them with
your own, and keep real names, addresses and values out of any public repository.

## What you need first

- An IaC workspace configured as in [`iac-runners.md`](iac-runners.md), with `terraform.apply` set
  to `true` (see [Apply](iac-runners.md#apply-the-saved-plan)).
- Change-request access to the repository that holds the workspace: `IP_CHANGE_REPOS` lists it and
  the forge credentials are configured as for the other change proposals (see
  [`deploy.md`](deploy.md)). The repository must be listed there, or the profile is refused.
- A **checkout of that repository at the workspace `root`** that is kept current (see
  [Keeping the checkout current](iac-runners.md#keeping-the-checkout-current)). The plan after a
  merge runs in that checkout and is refused when the checkout does not contain the merge.
- A hypervisor connection (`IP_HYPERVISOR`), if a field takes its options from it (nodes,
  templates, storages, bridges).
- A **template file** in the repository: the text of the new file, with `{{field}}` placeholders.

## The profile

Profiles live in the IaC file (`IP_IAC_FILE`), in a `profiles` list next to `workspaces`. A profile
is one kind of VM a person may ask for. A key that is not listed is an error, and a problem in one
profile names that profile and does not stop the others: it is shown as unavailable on the form.

| Key             | Required | Meaning                                                                                                                                    |
| --------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`            | yes      | Unique. Lower-case letters, digits and dashes.                                                                                             |
| `label`         | yes      | The name on the form.                                                                                                                      |
| `workspace`     | yes      | The `id` of a workspace in the same file.                                                                                                  |
| `repo`          | yes      | The forge repository, `owner/name`. Must be in `IP_CHANGE_REPOS`.                                                                          |
| `base`          | no       | The branch the pull request targets. Default `main`.                                                                                       |
| `workspacePath` | no       | Where the workspace `root` sits inside the repository. Default `""` (the repository root). The new file lands at `<workspacePath>/<path>`. |
| `path`          | yes      | The new file's path relative to the workspace root; must contain `{name}`, for example `vms/{name}.tf`. Relative, no `..`.                 |
| `template`      | yes      | The template file's path in the repository (relative to the repository root), with `{{field}}` placeholders.                               |
| `format`        | no       | `hcl` (default), `json` or `yaml`. The rendered file is parsed in this format and refused if it is not valid.                              |
| `cloudInit`     | no       | A cloud-init template path in the repository, rendered the same way and shown read only in the preview.                                    |
| `fields`        | yes      | The form's fields (below). At least one; one must be a `string` field named `name`: the VM's name (a DNS label).                           |

A field has these keys:

| Key         | Required | Meaning                                                                                                                                                                |
| ----------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`      | yes      | A lower-case word with digits and `_`. It is the placeholder name in the template: `{{name}}`.                                                                         |
| `type`      | yes      | `string`, `int`, `enum`, `bool` or `list` (a list of strings).                                                                                                         |
| `label`     | no       | The label on the form. Default the name.                                                                                                                               |
| `help`      | no       | One line of help under the field.                                                                                                                                      |
| `required`  | no       | Default `true`.                                                                                                                                                        |
| `default`   | no       | The value the form starts with.                                                                                                                                        |
| `min`/`max` | no       | `int`: smallest and largest value. `string`: shortest and longest length. `list`: fewest and most items.                                                               |
| `pattern`   | no       | `string` only: a regular expression the whole value must match.                                                                                                        |
| `enum`      | for enum | `{ "source": ..., "values": [...] }`. `source` is `static` (you list `values`), or `hv:nodes`, `hv:templates`, `hv:storages`, `hv:bridges` (read from the hypervisor). |

Values are checked on the server, not only in the form: a name that already exists on the
hypervisor or in an open proposal is refused (`vm.name_taken`), and a value outside its field's
rules names the field (`vm.field_invalid`). No field holds a secret.

### Secrets in a template

A template may need a secret (an SSH public key is not secret; a password hash is). **Do not make it
a field and do not write it in the template.** Put a reference where your own tooling resolves it,
for example a variable your IaC file reads from its environment, or a value a cloud-init step reads
from your secret store. infra-plane renders `{{field}}` placeholders only; any other braces are left
as written, so `{{secret:ops_public_key}}` stays a reference in the file, the pull request and the
preview. Names and counts are all infra-plane stores about a proposal.

## A copy-paste example

The template, in your repository at `templates/vm.tf.tmpl`. It is a placeholder for **a generic
module**: replace the module `source` and its inputs with the ones your own module takes.

```hcl
module "vm_{{name}}" {
  source = "example.internal/modules/vm"

  name      = "{{name}}"
  node      = "{{node}}"
  template  = "{{template}}"
  cores     = {{cores}}
  memory_mb = {{memory}}
  user_data = file("${path.module}/cloud-init/{{name}}.yaml")
}
```

The cloud-init template at `templates/cloud-init.yaml.tmpl`:

```yaml
#cloud-config
hostname: { { name } }
ssh_authorized_keys:
  - "{{secret:ops_public_key}}"
```

The profile, in the IaC file next to the workspace it plans in:

```json
{
  "workspaces": [
    {
      "id": "compute",
      "adapter": "terraform",
      "root": "/srv/iac/infra/compute",
      "binary": "tofu",
      "env": ["PROVIDER_TOKEN"]
    }
  ],
  "terraform": { "apply": true },
  "profiles": [
    {
      "id": "standard-vm",
      "label": "Standard VM",
      "workspace": "compute",
      "repo": "example/infra",
      "base": "main",
      "workspacePath": "compute",
      "path": "vms/{name}.tf",
      "template": "templates/vm.tf.tmpl",
      "format": "hcl",
      "cloudInit": "templates/cloud-init.yaml.tmpl",
      "fields": [
        { "name": "name", "type": "string", "label": "Name", "pattern": "[a-z0-9-]+", "max": 40 },
        { "name": "node", "type": "enum", "label": "Node", "enum": { "source": "hv:nodes" } },
        {
          "name": "template",
          "type": "enum",
          "label": "Template",
          "enum": { "source": "hv:templates" }
        },
        { "name": "cores", "type": "int", "label": "Cores", "min": 1, "max": 8, "default": 2 },
        {
          "name": "memory",
          "type": "int",
          "label": "Memory (MiB)",
          "min": 512,
          "max": 16384,
          "default": 2048
        }
      ]
    }
  ]
}
```

## Verify, in this order

1. **Start-up.** infra-plane starts. A problem is named by file, profile and key, for example
   `IP_IAC_FILE: /etc/infra-plane/iac.json: profiles[0] "standard-vm": workspace: no workspace "compute" in this file (see docs/provisioning.md)`.
2. **The profile is offered.** `GET /api/provisioning/profiles` (operator session) lists it with
   `available: true`. A profile that cannot be used says why in `unavailableReason`. The **New VM**
   link appears on a node page and in the estate tree.
3. **Preview only first.** Open the form, fill it, press **Preview**. Nothing is written anywhere:
   the preview shows the rendered file, the cloud-init, and the plan from a speculative copy of the
   checkout (`1 to add`). Resources outside the new file that the plan would change are flagged as
   outside changes (marked _destructive_): stop and read them before going on. **Open draft PR** is
   offered only when the plan succeeded. Fix the template or the checkout until
   the plan is exactly one add per resource your template declares.
4. **Open the draft PR.** Press **Open draft PR** and confirm the card. Nothing is written until you
   confirm. A draft pull request appears on the forge, and in the Inbox as a proposal with a
   **Review pull request** link. Review and merge it on the forge: that is yours, never
   infra-plane's.
5. **One apply, with the operator's go-ahead.** After the merge and the checkout is current,
   the proposals read (scheduler job **vm-proposals.read**, add it on **Automation**) marks the proposal
   merged and the Inbox item offers **Plan apply**. Press it, read the saved plan, then approve and
   apply it. **A real apply creates a real VM; do it once, and only with the operator's explicit
   go-ahead.** An AI-guided setup stops before this step and asks.
6. **After the apply.** The proposal shows provisioned, the Timeline holds `vm.proposed` and
   `iac.applied`, and the hypervisor lists the new VM.

If **Plan apply** answers `iac.behind`, the checkout does not contain the merge: see
[Keeping the checkout current](iac-runners.md#keeping-the-checkout-current). If the plan changed
between the preview and the apply, the apply is refused as stale and a new plan is made: nothing
runs that was not shown.

## Try it without a hypervisor or a forge

`IP_IAC=fake` (demo only) adds a profile `demo-vm` over the demo workspace `compute`, with the
fake forge, the fake hypervisor and a fake IaC runner. `IP_PROVISIONING_CONTROL_PORT` (demo only,
refused without `IP_IAC=fake`) opens a local port whose `POST /pulls/<n>/merge` and
`POST /pulls/<n>/close` stand in for the forge's merge and close buttons. The walk is
`specs/076-provision-via-iac/quickstart.md` and `e2e/provisioning.spec.ts`.
