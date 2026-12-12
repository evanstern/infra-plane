# Tasks: Secret inventory (spec 057, TASK-44)

**Input**: spec set in this directory. **Tests**: required, written first and run red.

## Dispatch rules (every phase)

- Work only in the named worktree. Read the spec set first; do not change it; record deviations in
  `deviations.md` (D1 onward).
- Commit per task as `TASK-44 T0NN: …`, a blank line, then the trailers you are given. Never push,
  rebase, stash, or run backlog commands.
- No e2e locally. Never contact a real manager or host. Placeholders only, never a real secret or
  anything shaped like one; no `vm-1NN` strings. Full check (`--continue`, only store-postgres may
  fail); revert the token-check report.

## Phase 1: Contracts and port

- [ ] T001 packages/contracts/src/secrets.ts (strict, no value fields) and error codes; tests
- [ ] T002 Port `secret-source` and its contract suite (strict no-value assertion on every object)

## Phase 2: Adapters

- [ ] T003 [P] packages/secrets-fake (demo per quickstart)
- [ ] T004 [P] packages/secrets-vaultwarden against a fake `bw serve` server (R1; items carry passwords, notes, fields, TOTP that must never pass the adapter)
- [ ] T005 iac-dir names-only secret refs (R2, R3) and the `stack-refs` adapter over desired-state sources

## Phase 3: Core, server, API

- [ ] T006 Inventory service (mapping, rotation, states, findings); tests
- [ ] T007 Operation `list_secrets`; Inbox kind `secret.rotation-overdue`; golden tool lists; value-request refusal holds; tests
- [ ] T008 Config `IP_SECRETS_FILE`, `IP_SECRETS=fake`; wiring; routes; demo compose; the FR-009 redaction test across service, API, operation and logs

## Phase 4: Web

- [ ] T009 Secret family pills; `/secrets` in the user menu with sources line; `handle.view`; assist profile `secrets`; tests
- [ ] T010 Secrets tab on stack and service; Inbox evidence body; tests

## Phase 5: E2E and docs

- [ ] T011 e2e/secrets.spec.ts (quickstart 1 to 3)
- [ ] T012 docs/secrets.md per FR-010; README; deploy.md
