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

## Phase 2 to 3 (T005 to T008)

- **D10. Names-only extraction lists every environment key.** `DeclaredUnit` gained an optional
  `secretRefs` (name, via, inlineValue, host-side path for a bind mount). The iac-dir adapter lists
  every environment key with a boolean for "a literal is written here", and the `stack-refs` source
  (in core, over any desired-state port) applies the configured key patterns and secret paths. The
  adapter therefore needs no secrets configuration, and no value crosses the port. Only bind mounts
  (a host-path source) are listed; named volumes are not.
- **D11. `inlineValue` on a ref means a literal after pattern filtering.** `stack-refs` sets it only
  for `env` references that matched a key pattern.
- **D12. Mapping and rotation matching.** Mapping rules match `<stack>/<NAME>` by glob; the entry
  template fills `{host}`, `{stack}`, `{unit}`, `{name}` and `{kebab}` (lower case, `_` as `-`). A
  rotation rule matches `<folder>/<name>` or the bare name; first match wins. `*` in a glob matches
  any run of characters including `/`. A rotation rule's age is revision time, else creation time.
- **D13. Row keys and unmanaged rows.** A row is one managed entry (`entry:<folder>/<name>`) or one
  unmapped reference per host, stack and name (`ref:<host>/<stack>/<NAME>`). With no manager source
  configured references are `unmanaged`; when a manager source cannot be read they are `unknown`.
  An entry with no times and a rule is `unknown`; an entry with no rule is `no-rule`.
- **D14. Entity filter.** `forEntity` takes `host/stack`, or a catalog service name resolved through
  its placement; anything else is `secrets.bad_entity`. A service whose placement is not a stack has
  no rows.
- **D15. Inbox item.** `secret.rotation-overdue` is keyed by row key, group When you can, pill family
  `Secret` (the web state family is T009). The action opens the rule's runbook when it is an http(s)
  URL, else the Secrets page; the page is the secondary action when a runbook exists.
- **D16. Config shape.** `IP_SECRETS_FILE` is `{ sources, mappings, rotation }`; `mappings` and
  `rotation` default to empty. A `stack-refs` source needs desired-state sources configured and reads
  them all (it builds its own ports from the same configuration). `tokenEnv` must name a set variable.
- **D17. Demo.** The fake demo source gained `legacy-token` (blog, no times) so `unknown` shows;
  `IP_SECRETS=fake` carries the demo mapping and rotation rules in the wiring. The demo has five
  states from data; `due` and `no-rule` come from the rules, and `unknown` from the entry without times.
- **D18. Golden.** A new `mcp-tools-list.secrets.golden.json` pins the default list plus
  `list_secrets`; no existing golden changed, since none configures a secret source.
- **D19. Value-request refusal.** There is no value-reading operation to refuse with, so the hold is
  a structural test: no registered operation id names a value read, and `list_secrets` is read only
  and states it never returns a value. The model-side refusal state is covered by the web assist
  profile in T009.

## Phase 4 to 5 (T009 to T012)

- **D20. Secret family.** Six states in the served order (`overdue, due, unmanaged, unknown,
  no-rule, fresh`), label "no rule" for `no-rule`; the gallery count rose from 75 to 81. `overdue`
  and `unmanaged` share the action hue and differ by icon (Clock, ShieldAlert); `due` is info.
- **D21. Profile and refusal.** Assist profile `secrets` reads `list_secrets` and takes no ids. The
  value-request refusal (D19) is stated in the profile preamble and limit and pinned by a profile
  test; no tool exists that could answer such a request.
- **D22. Tabs and evidence.** The Secrets tab sits after Dependencies and drops the Used by
  column (the entity is fixed). The Inbox evidence body reads the whole inventory and picks the row
  named by the item id, since `forEntity` takes a stack or service, not a row key.
- **D23. User menu.** `/secrets` is now an available user-menu entry (after Audit); the shell tests
  and `e2e/shell.spec.ts` list it.
- **D24. E2E run.** Docker has no daemon in the build container, so the demo compose could not
  start. The walk ran against the dev server (`IP_DEV_STORE=memory`, the fake issuer and `IP_SECRETS=fake`
  and the other demo fakes) with Chromium 1243 by a temporary config; `e2e/secrets.spec.ts`, `shell.spec.ts` and
  `gallery.spec.ts` passed (50 tests). The user-menu step retries its click until the page hydrates.
