# Deviations: spec 055 (TASK-47)

Recorded by the implementer of phases 1 to 3 (T001 to T008).

- **D1. `dependsOn` is optional on the catalog port input.** `CatalogEntryInput.dependsOn` is
  `readonly CatalogDependsOn[] | undefined` (the wire schema defaults it to `[]`, so every view and
  every entry read back holds an array). Required would have forced `dependsOn: []` into about
  thirty fixtures of unrelated tests. Both adapters normalise an absent value to `[]` on write.
- **D2. `blastRadius` query `action` is a plain string in `contracts/dependencies.ts`.**
  `plans.ts` imports `dependencies.ts` (the plan carries a blast radius), so `dependencies.ts`
  cannot import the plan action enum without a cycle. The HTTP route and the operation validate the
  action against `planActionSchema`.
- **D3. The blast radius is stored by the gate, not by the `plan_change` operation.** `plan_change`
  (MCP) and `POST /api/plans` both call `gate.planChange`, so one `blastRadius` option on the gate
  covers both surfaces (spec says "`plan_change` stores"). The gate's rules are unchanged; a throw
  from the computation is swallowed and the plan carries none.
- **D4. HTTP reads are operator-session only.** `contracts/surfaces.md` says "session or agent key",
  but the API app refuses every `Authorization` header on `/api` (existing rule). Agents reach the
  same answers through `get_dependencies` and `get_blast_radius`.
- **D5. Dependency wiring needs a late-bound catalog.** Start-up builds the gate (to run recovery)
  before `createApp` builds the catalog, and the gate needs the blast radius. `buildDependencies`
  (`apps/server/src/dependencies-wiring.ts`) therefore reads the catalog through a holder that
  `createApp` binds; until bound the catalog source is empty and reports nothing missing.
  `AppDeps.dependencyWiring` carries it; `AppServices.dependencies` is the service.
- **D6. Catalog placement and declared links share origin `declared`.** `placed-on` edges from the
  catalog carry origin `declared` (the catalog is the operator's declaration); `runs-on`,
  `mounts-volume` and `joins-network` are `discovered`.
- **D7. `mounts-volume` and `joins-network` edges run both ways.** Two stacks sharing a resource
  get one edge each way (US2 scenario 1), so the blast radius of one stack lists the other with the
  resource name. A workload target lists only the services placed on its stack and their
  dependents (US1 scenario 3), not partner stacks.
- **D8. Runtime demo data changed (e2e check).** `packages/runtime-fake/src/demo.ts` gains a
  `shared_assets` volume mounted by `demo-shop-web` and `demo-proxy-edge`, and `demo-shop-web` joins
  the `edge` network. Existing volumes, networks and workloads are unchanged; `e2e/runtime.spec.ts`
  asserts `shop_db` and `shop_default` only, and no e2e, app test or package test counts volumes or
  networks. The demo catalog gains one declared link, `proxy` routes to `shop`.
- **D9. Web edit form carries `dependsOn` through a save.** `ServiceFormState` and `entryFromForm`
  keep an entry's links so an edit before T011 does not erase them; the rows UI is T011.
- **D10. Parts of the test-first order were not observed red.** The T001 contract schemas and the
  T003, T004 and T007 runtime demo changes were written in the same step as their tests, so those
  tests were not run red first. T002 (codec), T005 (gate), T006 (operations), T007 (adapters) and
  T008 (API) tests were run red before the code.
- **D11. Tool counts.** The default agent set goes from 30 to 32 operations and the chat base gains
  both; the MCP goldens, `mcp-runtime`, `mcp-tool-sets` and `mcp-tools` counts were updated
  (22 to 24, 27 to 29, 21 to 23). The operations are offered when `services.dependencies` exists
  (`requires: { port: "dependencies", feature: "graph" }`), which the server wires whenever the
  hypervisor is configured.

Recorded by the implementer of phases 3b to 6 (T008a to T014).

- **D12. A named source whose port is absent reports `missing`; a source left out reports nothing.**
  `createDependencyService` takes `enabled` (the config list). Without it every built-in source is
  built as before. With it, a source not named is not read and not listed; a named `catalog` with no
  catalog port gets a source that fails with "The service catalog is not configured." (the runtime
  and hypervisor sources already fail on their own when unconfigured). `loadConfig` yields
  `dependencySources: string[] | null` (null when unset or blank).
- **D13. No top-bar section for the map.** `sections.ts` lists the top-bar links; adding a "Map"
  link would change the bar the shell tests and e2e pin, and `/estate/map` already belongs to the
  Estate section (`sectionFor`). The map is linked from the Estate page (next to "Nodes and VMs"
  and in its loading state) instead. The `available` flag is untouched.
- **D14. Blast radius in the chat block is on the `full` variant only.** The `row` and `compact`
  variants carry no approve control and no steps; the compact (destructive) block links to the plan
  page, where the card shows the list. `blastRadius` is optional on the `full` payload.
- **D15. Edit-form datalist is not wired.** `ServiceForm` takes an optional `knownServices` prop that
  offers catalog names while writing a dependency, but no caller passes it yet; any name is accepted
  and the tabs show "unknown service". Wiring needs the catalog list on the edit page.
- **D16. "Unknown service" is decided in the tab, not the API.** The tab compares a `service:<name>`
  target with the catalog list it reads (`getServices`); when that read fails the tag is left off.
- **D17. Map selection rides `?entity=<key>`** so the `estate.map` profile's context (an optional
  dependency entity key) sees it. The map highlights from `GET /api/blast-radius` (default action:
  the entity goes away); workloads have no column, so the highlighted count can be lower than the
  list's count, which includes workloads.
- **D18. e2e step 5 (asking the assistant) is not walked.** It needs the model; the same answer is
  covered by the `get_blast_radius` tool tests (T006, T008). e2e could not be run here.
- **D19. Tests T009 to T012 were run red first** (component, tab, form, map and profile suites were
  written before their code and failed on the missing import or behaviour).
- **D20. Drill plans carry no blast radius.** After merging TASK-40 (restore drills, spec 049), the
  gate's `radiusOf` returns none for a drill target (`isDrillTarget`): a drill acts on a disposable
  restore VM that is not an entity of the map, so there is no key to look up. `blastEffectOf` also
  maps `drill.run` and `drill.cleanup` to `none`, so a direct call stays exhaustive and the sentence
  table is never asked about them.
