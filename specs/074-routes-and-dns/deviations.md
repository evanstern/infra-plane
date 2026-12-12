# Deviations (spec 074)

- **D1 (T001): preview kinds.** The network previews reuse the stack plan's preview shape
  (`deployPreviewSchema`) rather than a second schema. `DEPLOY_PREVIEW_KINDS` gains `route-diff`
  (a per-file unified diff) and `record-table` (tab-separated rows
  `op, name, type, before, after`, read by `parseRecordTable`). The deploy-runner contract still
  holds: a runner refuses every kind it does not declare. The UI lists both kinds in its heading
  tables.
- **D2 (T003): target ports.** R6 says `service:<name>` resolves through the runtime's published
  port. The workload-runtime port publishes no port, so a `service:` or `stack:` target needs the
  route's declared `port`; without it the route is `unresolved` with that reason. The host's
  address comes from an injected `TargetResolver` (`placementHost`, `addressOf`) that the server
  wiring supplies (T011).
- **D3 (T002): new error codes.** Beyond `routes.up_to_date` and `dns.up_to_date`, the registry
  gains `network.unknown_instance` (404) for an unknown proxy or DNS id.
- **D4 (T002): `dnsRecordType`.** `RecordType` is taken by the record store, so the DNS record types
  are `DnsRecordType`, `DNS_RECORD_TYPES` and `dnsRecordTypeSchema`.
- **D5 (T005): the ssh transport is SFTP.** The ssh transport uses SFTP file operations (read
  directory, write a temporary file, rename, remove) confined to one directory, not an exec
  command, so there is no command string or shell to interpolate into. It lives in `host-ssh`; the
  `traefik-file` adapter takes it as an injected `ManagedDirTransport`, so the adapter stays a pure
  adapter over the core port.
- **D6 (T006): CA file.** The `pihole` adapter takes an injectable `fetch`; the instance's `caFile`
  is turned into a dispatcher by the server wiring (T011), so the adapter stays a pure adapter
  over the core port and imports no HTTP library.
- **D7 (T007): blast radius.** The gate computes one blast radius per catalog service behind a
  changed route (`target: service:<name>`, or a record whose name a route serves) and merges them
  (`PlannedChange.blastEntities`). The sentences are the dependency map's existing ones for
  `unavailable`.
- **D8 (T011): declarations path.** The declarations file is read as a plain path from the checkout the
  deployment keeps fresh (not through an iac-dir root object of spec 056, which models stacks, not a
  free file). Its revision is the commit of the enclosing git working tree (read from `.git`, no
  command run), else `sha256:<16 hex>` of the text.
- **D9 (T011): host-access entity.** On this branch host access is the host hygiene hosts file
  (`IP_HYGIENE_HOSTS_FILE`); a proxy's `host` names one of its `entity` keys and the ssh transport
  reuses that entry's address, user, key variable and known-hosts file (no credential is copied). Host
  access that comes from Settings (lane A) is not on this branch; when it lands, only the lookup in
  `apps/server/src/network-wiring.ts` changes. A bad `host` refuses start-up naming the key.
- **D10 (T011): demo catalog.** The demo catalog gains a fourth service, `dns` (placed on
  `docker-example-01/dns`), so the fake DNS instance has a service page; the fake proxy maps to the
  existing `proxy` service. Tests that listed three demo services now list four.
- **D11 (T011): CA file.** A Pi-hole `caFile` becomes a small `node:https` based `fetch` (`caFetch`) in the
  server wiring, so no HTTP library is added (D6).
- **D12 (T012): a `Network` state family.** The row states (in sync, changed, missing, extra,
  unresolved, conflict, unmanaged, unknown) are a new status-badge family, `Network`, so a row never
  borrows the Drift or Secret words. The design gallery and `e2e/gallery.spec.ts` count (97) follow it.
- **D13 (T012): diff views.** The plan page and the chat plan block already render previews through
  `PlanPreviews`; `route-diff` uses the TASK-101 `DiffView` per file as is, and `record-table` gains a
  table (Change, Name, Type, Before, After) in the same component.
- **D14 (T012): tab paths.** The Routes tab is `/estate/services/<service>/routes` and the DNS records tab
  `/estate/services/<service>/dns-records`; the `network.out-of-sync` Inbox action already links there.
  The Routes tab shows on a service that a proxy instance maps to (`service` key), whether or not any row
  exists.
- **D15 (T013): demo catalog reason.** The demo `dns` service declares no backup with its own reason
  ("Records come from the repository."), so the coverage e2e that looks for the proxy's "Stateless" reason
  still finds one link.
- **D16 (T013): e2e run.** No Docker daemon here, so `e2e/network.spec.ts` ran against the dev server
  (`IP_DEV_STORE=memory`, demo fakes including `IP_NETWORK=fake`, fake issuer, a temporary hosts line, a
  temporary Playwright config) on alternate ports: the 4 network specs passed, as did the gallery
  (97 states) and coverage specs. The quickstart specs need the hypervisor control port and Postgres
  and were not run. The walk needs a fresh server (it syncs the fakes).
- **D17 (T014): docs.** `docs/proxy-routes.md` also holds the network file and the declarations file
  (shared by both adapters); `docs/dns-records.md` links to it. `docs/deploy.md` gets two table rows and a
  section; its table was re-aligned by the formatter, which widened the rows.
