# Tasks: Sandbox container adapter with gVisor (spec 186)

- [ ] T001 Move `SandboxHostRunner` to core ports; local runner in the server; proxmox-lxc imports it (D1, SC3)
- [ ] T002 `packages/sandbox-container`: config keys, open/exec/putFile/getFile/close/listLeftovers for podman and docker (D2-D5)
- [ ] T003 Start-up runtime check and gVisor verify probe; Settings row (D6)
- [ ] T004 Contract suite + unit tests against a scripted fake runner (D7, SC1, SC2)
- [ ] T005 Docs (D8), full gate
