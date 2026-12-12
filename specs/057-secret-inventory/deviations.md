# Deviations: Secret inventory (spec 057)

## Phase 1 to 2 (T001 to T004)

- **D1. T001 order.** The contract schemas were written before the T001 test was run, so that test
  was never seen red; T002 and T003 and T004 tests were run red first (missing module).
- **D2. Error code.** One code added, `secrets.bad_entity` (400), appended last in the registry and
  added to `GateErrorCode`, for a bad `?entity=` key in T006 to T008. Nothing else was needed yet.
- **D3. State order.** `SECRET_STATES` is worst first: `overdue, due, unmanaged, unknown, no-rule,
  fresh`. The spec's list order (fresh first) is not the sort order. `SECRET_DUE_DAYS = 14` and the
  40-character display cap are exported constants.
- **D4. Port shape.** `list(deadline: Date)` takes the deadline as other source ports do (past
  deadline throws `Unreachable`). `SecretSourceIssue` is `{ code: unreadable | unsupported |
  partial, message }`. The contract harness takes `neverContains` strings that must not appear in
  any output. `SecretSourceStatus` is `{ id, kind, reachable, readAt, error }`.
- **D5. Fake source.** `kind: "fake"`, both roles. Manager entry names are bare (`db-password`)
  with the folder separate, as Vaultwarden gives them; mapping templates join `<folder>/<name>`.
  The demo source ages (200, 170, 10, 30 days) assume the demo rotation rules the wiring (T008)
  will set; the `due`, `no-rule` and `unknown` states come from rules and source status, not seed.
- **D6. Assumption A1 (bw serve shape).** `GET /list/object/items` answers `{ success, data: {
  object: "list", data: [items] } }`; items carry `name`, `folderId`, `creationDate`,
  `revisionDate`, and `login`, `notes`, `fields`; `GET /list/object/folders` has `id`, `name`. A
  locked vault answers `success: false` (mapped to `Unreachable`). Verify against a live `bw serve`.
- **D7. Assumption A2 (auth).** `bw serve` has no bearer auth of its own; the optional `token`
  option sends `Authorization: Bearer` for a fronting proxy, like the Gatus adapter.
- **D8. Items without a name** are skipped and counted in one `partial` issue; an unknown folder id
  gives `folder: null`.
- **D9. Boundaries and workspace.** The two adapter packages are added to the root tsconfig
  references, both forbidden-adapter lists in `scripts/check-boundaries.mjs`, and the per-package
  table (core import only, vitest in tests). `pnpm-lock.yaml` gained the two importers.
