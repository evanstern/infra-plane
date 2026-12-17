# Tasks: Sandbox port (spec 181)

## Phase 1: Port and adapters

- [x] T001 Contracts (sandbox record, evidence entry `sandbox-check`, preview kind, error codes `sandbox.*`, Inbox kind `sandbox.leftover`), core `SandboxPort`, contract suite (D1)
- [x] T002 `packages/sandbox-fake` (D2) and config `IP_SANDBOX*` zod-checked with doc-page errors (D4, SC5)
- [x] T003 `packages/sandbox-proxmox-lxc` against Proxmox API fakes only (clone from template, limits, no net device by default, tags, pct exec/push/pull over host access with argv) (D3, SC1)

## Phase 2: Service, policy, reaper

- [x] T004 Sandbox service: Cedar `sandbox.open` with limits as context (base policy: operators and `system` within defaults, agents denied), records, audit, guard screening of exec output, excerpt cap (D5, SC4); regenerate the generated Cedar schema
- [ ] T005 Reaper tick (idle and untracked leftovers, `sandbox.reaped` audit, `sandbox.leftover` Inbox item on error) (D6, SC3)

## Phase 3: Plans, UI, docs

- [ ] T006 Check recipes file and the `sandbox-check` preview in stack deploy, IaC and proxy-route plans; evidence on the plan (D7, D8, SC2)
- [ ] T007 Plan page and chat plan block show the check; Settings Sandbox row and Sandboxes list with Close; web tests (findBy for loaded content) (D8, D9)
- [ ] T008 Docs (D10), ADR-0136 README row, full gate
