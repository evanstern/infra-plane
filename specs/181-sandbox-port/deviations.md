# Deviations from the spec (TASK-207)

1. **Evidence rides the preview.** There is no `planEvidenceSchema` in the repo. The `sandbox-check`
   evidence is a new preview kind (`DEPLOY_PREVIEW_KINDS`) and the preview gains an optional
   `sandbox` field holding the structured entry (`kind`, `recipe`, `passed`, `exitCode`, `excerpt`,
   `sandboxKind`, `ranAt`, `guard?`). The preview's `text` is the excerpt.
2. **Elevated opens are a second Cedar action.** Cedar's `forbid` always wins, so a base forbid
   could not be allowed "by a policy". Instead `sandbox.open` (in the `change` group, limits as
   context) is asked for every open, and `sandbox.open.elevated` (in no group, so no role grants it)
   is asked as well for an agent or for limits above the defaults. The owner role allows both; a
   deployment policy can allow the second for others. The check job (`system`) never uses Cedar: the
   service allows it within the defaults and refuses it above them. With `IP_AUTHZ=legacy` an agent
   or an above-defaults open is refused (no policy can allow it).
3. **`network` other than `none` counts as above the defaults.** An allow-list always needs the
   elevated action.
4. **Host runner interface.** The Proxmox LXC adapter talks to the node through its own
   `SandboxHostRunner` (argv list, optional text stdin, capped output) rather than `HostCommandPort`
   (a shell string, 4000 characters, no stdin, 50 KB of output). The server builds that runner on the
   same SSH exec the archive drill adapter uses, with the host's drill account. Files travel as
   base64 on stdin and stdout.
5. **Extra adapter keys.** `IP_SANDBOX_PROXMOX_HOST` (the host-access entity the node commands run
   on, required) and `IP_SANDBOX_PROXMOX_STORAGE` (optional clone storage) are added to the keys
   of D3. The template must lie outside the vmid range; the range holds at most 100 ids.
6. **Recipes with several steps.** A recipe carries `argv` plus an optional `then` list of further
   commands (each a list), so terraform's `init` and `validate` are one recipe of two execs; the first
   step that does not pass decides. `passExitCodes` applies to every step.
7. **The sandbox record holds the adapter's id as `ref`.** The record id is the app's; the list shows
   the record id. A leftover the reaper cannot close and has no record for gets a record
   (`purpose: "untracked leftover"`) so the Inbox item can name it.
8. **Files are redacted before they go in.** "No credentials enter a sandbox" is enforced for check
   files: secret-named assignments (`DB_PASSWORD: value`) lose their value (`redactSecretAssignments`)
   before `putFile`. An interpolation such as `${DB_PASSWORD}` is a reference and stays.
9. **The IaC family is wired but has no file source.** `IacGateOptions` takes `sandbox` and
   `sandboxFiles` (the workspace's files at the plan's revision); no port in the app yields a
   checkout's files, so the server wires none and an `iac` recipe adds no preview in a running app
   until one exists. The gate path is tested with a stand-in. Stack plans read the declared files
   from the desired-state source; proxy plans read the files the app rendered for the proxy
   (`SyncBasis.rendered`); a DNS plan has no check.
10. **Stack recipes see declared files as the rendered files.** The app does not render a stack's
    files, so `files: rendered` and `files: declared` both give the source's files for a stack.
11. **Plan id.** The check runs while the plan is being made, before it has an id, so the sandbox
    record and audit rows of a check carry the recipe and the subject in the purpose, not a plan id.
12. **Start-up.** `IP_SANDBOX=proxmox-lxc` needs `IP_HYPERVISOR=proxmox` and host access with a drill
    account on `IP_SANDBOX_PROXMOX_HOST`; start-up refuses otherwise, naming
    `docs/sandbox/proxmox-lxc.md`. The node's account must be allowed to run `pct`.
13. **Closing needs no policy beyond the operator route.** `POST /api/sandboxes/:id/close` is an
    ordinary `change` route (operator or owner); the service refuses agents.
14. The Settings Sandbox section sits in the Access tab (after Agent runtimes), not beside drills: drills have no Settings section of their own, and the sandbox needs host access, which is in Access. Registry count is now 22 sections.
