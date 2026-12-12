# Tasks: Synology adapter for a non-admin account

## Phase 1: Adapter

- [x] T001 Fixture server: refuse `session`, add the non-admin mode and `list_share`
- [x] T002 Login and logout without a session name (D1, SC1)
- [x] T003 File Station mode (D2 to D8, SC2), admin mode unchanged (SC3)
- [x] T004 Service-level test for a File Station instance (SC4)

## Phase 2: Docs and gates

- [x] T005 `docs/storage.md` account section
- [x] T006 `pnpm check` and the deny-list check pass
- [ ] T007 The built adapter reads a real DSM, read-only
