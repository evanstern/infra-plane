# Tasks: Sandbox Firecracker microVM adapter (spec 187)

- [x] T001 `packages/sandbox-firecracker`: config keys, config JSON builder, start-up check (D1, D2, D5)
- [x] T002 Guest agent `guest/ip-agent.sh`, `guest/build-rootfs.sh`, host-side protocol encode/decode (D3)
- [x] T003 open/exec/putFile/getFile/close/listLeftovers over the runner; wiring and Settings row (D2-D5)
- [ ] T004 Contract suite + unit tests + agent shell test against a scripted fake runner (D6, SC1, SC2)
- [ ] T005 Docs (D7), full gate
