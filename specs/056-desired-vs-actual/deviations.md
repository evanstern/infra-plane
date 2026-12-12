# Deviations: spec 056 (TASK-48)

## Phases 1 to 3

- **D1. The port's `list` is async and returns `{ stacks, issues }`.** FR-001 says
  `list(): DeclaredStack[]`. An adapter must read files, and US1 scenario 5 needs a file that does
  not parse to be reported (with its file and line) while the rest is still served, which a bare
  array cannot carry. `list()` resolves to `{ stacks, issues }`; a source that cannot be read at
  all (a missing root) throws `Unreachable`. Each issue carries the file, a message and, when the
  path says it, the host and stack the file would have declared, so the stack shows `unknown`
  rather than `undeclared`. The contract suite pins both behaviours.
- **D2. `describe()` gains `units: boolean`.** The `catalog` adapter declares placement only, so the
  join must not read an empty unit list as "this stack has no units". `describe()` returns
  `{ id, adapter, role, units }`; `units: false` sources are compared by stack only.
- **D3. `StackDrift` gains `units`.** The data model has no per-unit table, but US2 needs "per unit,
  declared image, on-host image and running image". `units: { unit, declared, onHost, running }[]`
  is additive, sorted by unit name, and built by the join.
- **D4. Meaning of the states and findings (the spec lists the names only).**
  `declared` is `in-sync` (declared, sources agree), `drifted` (`conflicting-declarations`),
  `missing` (no declared source names the stack) or `unknown` (a declared source or file could not
  be read, or no declared source is configured). `running` is `missing` for a declared stack with no
  running workload (`not-running`, or `host-differs` when it runs on another host), `drifted` for
  `undeclared`, `unit-missing`, `unit-extra`, `image-differs` and `host-differs` on the host it runs,
  and `unknown` for an unreachable or unconfigured host, for workloads the runtime cannot name a
  unit for, and for an `unresolved-variable` finding alone. `onHost` follows the same words against
  the declaration. A stack is "drifted" for the Inbox and the worst-first order when any column is
  `drifted` or `missing`; `unknown` alone is not drift. An `unresolved-variable` finding replaces
  `image-differs` for that unit (the literal text is shown as `declared`).
- **D5. The `ungrouped` stack is not a stack.** Running workloads outside any Compose project are
  not listed as `undeclared` unless a source declares a stack by that name (the demo catalog
  places `scratch` on `ungrouped`). Otherwise every hand-run container would be a finding.
- **D6. The `image` fact disagreement comes from the declared sources, not the catalog.** A catalog
  entry has no image field, so "a declared image pin differs from running" is read as: a unit of the
  service's placed stack whose declared image differs from the running one (the stack's
  `image-differs` findings). The `placement` fact is the catalog placement whose stack is not running
  on that host (`live` says "not running" or "running on <host>").
- **D7. The `catalog` adapter lives in core** (`app/drift-catalog-source.ts`), reading the catalog
  service through a function so the catalog may be built after drift (T005 allows "in core or its own
  package"). It imports no adapter. Entries the catalog could not parse become issues naming the
  catalog entry id.
- **D8. Config file extras.** `iac-dir` also takes `host` (a fixed runtime host for patterns with no
  `{host}`, validated by the same rule the adapter applies), and `adapter: "fake"` is accepted in a
  file (the demo declarations; refused when `NODE_ENV=production` or with `role: on-host`). Every
  file problem ends with "(see docs/desired-state.md)". `adapter: "catalog"` is refused when no
  service catalog is configured.
- **D9. `apps/server/src/index.ts` builds the catalog itself.** Drift's catalog source and the
  Inbox's drift kind need the catalog before `createApp` runs, and the catalog's coverage reads the
  Inbox, so start-up builds the catalog after the Inbox and hands `catalog` and `coverage` to
  `createApp` (which already accepts them); a reference closes the loop. `createApp` does the same
  for the tests and the dev server.
- **D10. Layout manifest details.** A pattern may use `*` inside a segment; `{host}` and `{stack}`
  never match a name starting with `.` and symbolic links are ignored; a stack declared by two
  files is kept once and the second file is an issue; when no file matches any pattern the source
  reports that as an issue (an AI setup flow sees a wrong pattern at once).
- **D11. `yaml` is pinned to `2.9.1`** (the repository pins every dependency exactly) and is
  declared by `packages/desired-iac-dir` only. That package is not in `check-boundaries.mjs`'s
  core-only list because it is the one adapter allowed a third-party dependency; `desired-fake` is.
- **D12. Registry-code position test.** `packages/contracts/test/runtime.test.ts` slices the runtime
  codes by position from the end; `drift.not_found` is appended after them, so the slice moves from
  `(-9, -5)` to `(-10, -6)`. Its meaning is unchanged.
- **D13. No evidence body registered for `drift.detected`.** The Inbox shows rows only for a kind
  without a body, which is enough here; the Drift pill family and its states are phase 4 (until
  then the pill falls back to the neutral entry).

## Phases 4 and 5

- **D14. The assist profile is `estate.drift`, with an empty strict context.** The Drift report
  takes no ids (it is the whole report), so the profile's context is `{}` and its one view tool is
  `get_drift`; the context read is `get_drift` with no input, so the assistant starts from the
  report's facts. Intents: `navigate` only (the page has no filter). The profile's tool set drops
  `get_drift` when no desired-state source is configured, like every other tool that needs a port.
  The web names it "Drift report" in `PROFILE_NAMES`.
- **D15. The Drift family's icons and rungs.** `in-sync` is a ring check on the ok hue, mid rung
  (label "in sync"); `drifted` and `missing` are solid on the action hue with the `CircleAlert`
  and `CircleDashed` icons (the same hue as the Backup flag and Plan icons they share, so the
  Inbox view set's solid-icon rule holds); `unknown` is the dashed help icon, pale. No new icon or
  token. `missing` is not on the danger hue (reserved for listed destructive states). The gallery
  lists the family under its own section; the status badge count in `e2e/gallery.spec.ts` is 61.
- **D16. The service layout loads the disagreements.** `ServiceLayoutData` gains
  `disagreements: FactDisagreement[]` (a failed read is `[]`), and the Docs tab is listed when the
  entry has document references or any disagreement, so a service with no references still shows
  "Disagrees with live state". The Docs tab hides the references list when there are none.
- **D17. The Stack Changes tab loader returns the drift with the timeline.** `loadStackChanges`
  (in `lib/`, not the route module) returns `{ ...timeline, drift }`; `drift` is `null` when no
  source or runtime knows the stack or the read fails, and the section is then left out.
- **D18. The evidence body of `drift.detected` is registered (supersedes D13).** It reads the
  stack named by the item id (`drift.detected:<host>/<stack>`) and shows the per-unit table
  "Declared vs running" under the evidence rows.
- **D19. The Reports link row of the Estate page.** The Estate route's Reports row exists only in
  the route's `HydrateFallback` (it was added there with the Health report); the Drift link joins
  it there and in the command bar's Reports group. The loaded Estate page has no such row, so
  the e2e reaches the report by address. Putting the row on the loaded page is a separate change.
- **D20. Docs.** `docs/desired-state.md` documents the `iac-dir` `host` key and the `fake` adapter
  in the file as well as the shortcut, the same as the config schema; the Estate page, the command
  bar and the `get_drift` tool are named under "Turn it on".
- **D21. The Reports link row is on the loaded Estate page too (supersedes D19).** The Backups,
  Health and Drift links now come from one component (`apps/web/app/components/estate-reports-nav.tsx`),
  rendered by both the route's `HydrateFallback` and the loaded `EstateView`, so the links stay
  after the page loads. The command bar's Reports group is unchanged. `web` test
  `estate-coverage.test.tsx` asserts the row on the loaded page; no e2e spec asserted the old
  behaviour, so e2e is untouched.
