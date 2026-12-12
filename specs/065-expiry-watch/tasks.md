# Tasks: Expiry watch

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-41, spec 065.
Commit as `TASK-41 T0xx: <summary>`. Tests first.

## Phase 1: Port, adapters, readings, inbox, detector

- [x] T001 Tests: port contract over the fake; `tls` adapter against a local TLS server (valid, expiring intermediate, connect error, timeout); `rdap` against fixtures (expiration event, 404, bootstrap lookup, override); `tailscale` against fixtures (expires, keyExpiryDisabled, lastSeen, 401); config schema and errors naming `docs/expiry.md`; `expiry.collect` job and records (stale on failure, 30 kept); states and windows; Inbox kinds moving with time; `expiry` detector pushes once per threshold and clears on renewal; window record layered over the file, operator-only, audited
- [x] T002 Build: port, four adapter packages, config and wiring, job kind, records, states, Inbox kinds, detector kind, operations (`list_expiry`, `expiry.windows.set`), goldens, ADR-0044, `docs/expiry.md`, `docs/deploy.md` rows, demo compose

## Phase 2: Web

- [x] T003 Web tests, then build: Expiry report, Health tab Expiry section, matrix column, Settings → Expiry windows, Reports nav link, state pills
- [x] T004 e2e: report order, Inbox groups after advancing the fake clock via the control port, windows edit
- [x] T005 Screenshots into `specs/065-expiry-watch/screens/` (report light and dark, Settings section)
- [x] T006 `pnpm check` and record totals: `pnpm check --continue` green, 252 turbo tasks successful, 60 test packages, 5942 tests passed (web 897, server 716, contracts 374, core 2034 passed and 5 skipped); `node scripts/check-tokens.mjs` PASS (92 state entries); e2e full suite on a fresh stack 174 passed (4 in e2e/expiry.spec.ts)
