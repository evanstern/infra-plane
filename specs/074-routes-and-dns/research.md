# Research: routes and DNS

- **R1 Traefik file provider.** Traefik's file provider loads dynamic configuration from a file or
  a directory and, with `watch: true`, reloads on change. One YAML file per route
  (`http.routers.<name>`, `http.services.<name>.loadBalancer.servers[].url`) keeps diffs small and
  deletes exact. The adapter writes `ip-<route>.yml` with a header comment `# managed by
  infra-plane`; it never reads or touches other files. Traefik must already be configured with the
  file provider on that directory (documented; not changed by infra-plane). Middlewares are
  referenced by name only; defining them stays in the operator's own static or dynamic config.
- **R2 Atomic writes.** Write `<file>.tmp` then rename in the same directory so Traefik never reads
  a half file. Over SSH: the same two steps through fixed operations.
- **R3 Pi-hole v6 API.** Session auth by `POST /api/auth` with the app password returns a `sid`,
  sent as `X-FTL-SID`. Local host records: `GET /api/config/dns/hosts`, `PUT` and `DELETE
  /api/config/dns/hosts/<ip%20name>`. CNAMEs: `/api/config/dns/cnameRecords/<name,target>`. Sources:
  Pi-hole discourse threads on v6 DNS CRUD. Field shapes are an assumption until a live read
  (W3-OC-3); adapters keep the parsing in one module and tests use a fake server. AAAA records go
  through the hosts list as IPv6 entries.
- **R4 Managed set.** Pi-hole has no owner tag on records, so the adapter keeps a `dns-managed`
  record of names it created or adopted; only those may change or go.
- **R5 Fingerprint.** sha-256 over the sorted live state of the instance (file names and contents;
  record tuples). Apply re-reads and refuses on mismatch.
- **R6 Targets.** `service:<name>` resolves through the catalog placement and the runtime published
  port; `stack:<host>/<stack>` needs an explicit `port`. Unresolvable targets fail the declarations
  read for that route only (the route shows `unresolved`).
