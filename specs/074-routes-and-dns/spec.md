# Feature Specification: Proxy routes and DNS records from the repo, with diff preview

**Feature Branch**: `claude/project-thread-ke5s57` (wave-3 runbook, lane C)

**Created**: 2026-12-12

**Status**: Draft

**Input**: Backlog TASK-62. "Routing and DNS are versioned in git and pushed through the gate with a
diff preview, instead of edited by hand on hosts." Scope: reverse-proxy routes served from the repo
(D4); DNS records synced from the repo (D5). New ports: a reverse-proxy adapter and a DNS adapter.
Open question (push model or pull model) and the first real providers were asked once on the
W3-OC-1/OC-2 card. The operator answered on 2026-12-12 ("Traefik files + Pi-hole"): render Traefik
dynamic-configuration files from the repo and push them through the gate with a diff; sync Pi-hole
local DNS records; Cloudflare can be a later adapter. Writes are built against fakes; a live run
against a real proxy or DNS server needs the operator's go-ahead (W3-OC-3).

## Context

Sources: the operator's answer and standing rules (ADR-0026 runtime-neutral; 2026-12-12 flexibility
rule: more configuration, more adapters, fewer assumptions, documented for AI-guided setup;
2026-12-12 TASK-104 rule: choices configurable in the app and/or by config); W3-OC-1 to OC-5;
ADR-0009 (plan, approve, apply); ADR-0060 (stack gate family, previews); spec 056 (desired-state
sources, iac-dir root and revisions); spec 058 (exec core, redaction); spec 063 / ADR-0042 (host
actions are fixed operations, never arbitrary commands); `docs/design/product/SPEC.md` §14.3 (routes
and DNS records on the proxy and DNS service pages; diff on the plan page); the Diff view
(`docs/design/design-system/additions-proposal.md` §4.4).

Terms:

- **Network declarations**: a file in the repository (path configured, read through the iac-dir
  root of spec 056 or a plain path) that declares `routes[]` and `records[]`. A route: `name`,
  `proxy` (instance id), `hosts[]` (host names), `path` prefix (optional), `target` (a URL, or a
  `service:<catalog name>` / `stack:<host>/<stack>` reference resolved to the placed address),
  `entryPoints[]`, `middlewares[]` (names only), `tls` (bool or resolver name). A record: `name`,
  `dns` (instance id), `type` `A`|`AAAA`|`CNAME`, `value`.
- **Proxy instance**: one configured reverse proxy behind the new `proxy-routes` port. Adapters:
  `traefik-file` (renders one dynamic-configuration YAML file per route into a managed directory
  that Traefik's file provider watches) and `fake`. The managed directory is reached by a
  transport: `local` (a directory mounted into infra-plane) or `ssh` (a fixed write-file /
  delete-file operation limited to that one directory, through the host-access configuration of
  spec 048/063). The adapter only ever touches files it owns (a name prefix and a header comment).
- **DNS instance**: one configured DNS server behind the new `dns-records` port. Adapters:
  `pihole` (Pi-hole v6 REST API: local host records and CNAME records) and `fake`. Only records that
  infra-plane manages are changed; others are listed as "unmanaged" and never touched.
- **Sync plan**: a gate plan of action `route.sync` (target: a proxy instance) or `dns.sync`
  (target: a DNS instance) at a repository revision. Its preview is a diff: for routes, the
  rendered files against the files in the managed directory (unified diff per file); for DNS, a
  table of records to add, change and remove. Apply writes exactly the previewed change; the plan
  is fingerprinted on the live state it was made against.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - See routes and records against the repo (Priority: P1)

On the proxy's service page a Routes tab lists declared routes with state in-sync, changed,
missing, or extra (live file not declared). On the DNS service's page a DNS records tab does the
same for records, plus unmanaged records.

**Acceptance**: (1) The tabs appear on the catalog service mapped to the instance (`service` key
in config). (2) Each row shows the declared and live value. (3) A source or instance that fails is
named with an error word; rows show unknown.

### User Story 2 - Plan a sync with a diff (Priority: P1)

The operator presses "Plan sync" on either tab (or asks the assistant). The plan page shows the
diff and the blast radius (spec 055: the services behind changed routes or names).

**Acceptance**: (1) A plan holds the revision, the rendered diff or record table, and a
fingerprint. (2) No change → refused `routes.up_to_date` / `dns.up_to_date`. (3) Agents can plan;
only the operator approves and applies.

### User Story 3 - Apply (Priority: P1)

Apply writes the files (or records) shown, then reads back and reports in-sync or the mismatch.

**Acceptance**: (1) Live state that changed since the plan refuses apply (fingerprint). (2) A
partial failure is reported per file or record; the plan outcome is failed with the list.
(3) Each sync is a Timeline event and a stored `network-sync` record.

### User Story 4 - Configure and verify (Priority: P1)

`docs/proxy-routes.md` and `docs/dns-records.md` give every key, an example and a verify step per
adapter. Instances are in `IP_NETWORK_FILE`; `IP_NETWORK=fake` is the demo. A bad file refuses
start-up naming the key and the page.

### User Story 5 - Drift (Priority: P2)

Out-of-sync routes and records raise one Inbox item per instance (`network.out-of-sync`), refreshed
when the tabs or a scheduled read run. (Scheduled reads reuse the scheduler: job kind
`network.read`, effect `read`.)

### Edge Cases

- Two routes render to the same file name: start-up refuses the declarations file naming both.
- A managed file was edited by hand: shown as changed; sync overwrites only after approval.
- A record name exists as unmanaged on the server: listed as conflict; sync refuses it unless the
  declaration sets `adopt: true`.
- The `ssh` transport cannot reach the host: instance unreachable; no plan can be made.
- A Pi-hole credential is missing: instance fails `auth`; the value is never logged.

## Requirements _(mandatory)_

- **FR-001**: Ports `proxy-routes` (`describe`, `listLive`, `render(routes)`, `apply(changes,
  deadline)`) and `dns-records` (`describe`, `listLive`, `apply(changes, deadline)`), each with a
  contract suite; adapters `traefik-file`, `pihole`, and a fake of each.
- **FR-002**: A network-declarations reader with a strict schema; errors name the file, the entry
  and the rule; resolves `service:`/`stack:` targets through the catalog and placement.
- **FR-003**: Gate family `network` with actions `route.sync` and `dns.sync`; previews (file diff,
  record table); fingerprint on live state; apply by the operator only; blast radius.
- **FR-004**: The traefik-file adapter writes only `<prefix><route>.yml` files carrying its header
  in the managed directory; atomic write (temp + rename); deletes only its own files.
- **FR-005**: The pihole adapter uses the v6 API (session auth, host and CNAME record endpoints);
  password by env name or file; records it creates are tracked in a `dns-managed` record so it
  never removes a record it did not create (or adopt).
- **FR-006**: Config `IP_NETWORK_FILE` (`declarations` path, `proxies[]`, `dns[]` with `id`,
  `adapter`, `service`, adapter keys) and `IP_NETWORK=fake`; per-instance settings editable in the
  app later (TASK-113 pattern) is out of scope here and noted in docs.
- **FR-007**: Records `network-sync` and `dns-managed`; Timeline events `network.synced`,
  `network.sync-failed`; Inbox kind `network.out-of-sync`; operations `list_routes`,
  `list_dns_records` (read) and `plan_change` gains `route.sync`/`dns.sync`.
- **FR-008**: Web: Routes tab and DNS records tab on mapped service pages; Plan sync; diff view on
  the plan page and chat plan block; evidence body.
- **FR-009**: No credential in records, plans, logs, API or UI (redaction test).
- **FR-010**: Docs per adapter (keys, example, verify), written for AI-guided setup.

## Success Criteria _(mandatory)_

- **SC-001**: In the demo, the Routes tab shows one changed, one missing and one extra route, and
  the DNS tab one missing record and one unmanaged record, from fakes alone.
- **SC-002**: Plan, approve and apply in the demo leave both tabs in sync.
- **SC-003**: The redaction test finds no planted credential anywhere.
- **SC-004**: A new proxy instance is configured from the docs with one file and one verify step.
