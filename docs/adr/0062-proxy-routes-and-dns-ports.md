---

number: 0062
title: Proxy-routes and dns-records ports and the network gate family
date: 2026-12-12
status: Accepted
tags: [architecture, ports, gate, network, safety]
---

# ADR-0062: Proxy-routes and dns-records ports and the network gate family

## Context

Spec 074 (TASK-62) puts reverse-proxy routes and DNS records in the repository and pushes them
through the gate with a diff preview, instead of editing them by hand on hosts. The operator chose
the first providers on 2026-12-12: Traefik file-provider files and Pi-hole local DNS, with
Cloudflare as a later adapter. ADR-0005 (ports and adapters), ADR-0009 (plan, approve, apply),
ADR-0042 (host actions are fixed operations, never a shell) and ADR-0060 (a gate family with
previews and a live-state fingerprint) apply. W3-OC-3: writes are built against fakes; no live run
without the operator's go-ahead.

## Decision

1. **Two ports.** `ProxyRoutesPort` (`describe`, `listLive`, `render`, `apply`) and
   `DnsRecordsPort` (`describe`, `listLive`, `apply`). Comparison is by text (routes) or by
   `(name, type, value)` (records). An item that fails in an `apply` is a per-item result with one of
   six error words (`unreachable`, `auth`, `timeout`, `refused`, `conflict`, `unparseable`); a
   failed item never stops the others. Adapters throw only `NetworkError`.
2. **Ownership is a property of the adapter.** The `traefik-file` adapter writes one
   `<prefix><route>.yml` per route, each beginning with a header comment, and lists, overwrites or
   deletes only files that carry both the prefix and the header. The `pihole` adapter is built with
   the managed set (the `dns-managed` record) and never changes or removes a record outside it,
   except one a change explicitly adopts (`adopt: true` in the declaration).
3. **The directory is reached by a transport.** A `ManagedDirTransport` (list, atomic write,
   remove) is confined to one directory and one name prefix. `local` is a mounted directory; `ssh`
   is two fixed file operations in `host-ssh` over SFTP (no shell, no command string), using a
   host-access entity by key, so credentials are never copied. The adapter stays a pure adapter
   over the core port.
4. **A `network` gate family** (`route.sync` names a proxy instance, `dns.sync` a DNS instance, in
   `params`). Plan time reads the declarations at a revision, resolves targets, reads the live
   state, and refuses `routes.up_to_date` / `dns.up_to_date` when nothing differs. The plan carries
   a `route-diff` (unified diff per file) or `record-table` (add/change/remove rows) preview, the
   blast radius of the services behind changed items, and a fingerprint (hash of the sorted live
   state, hash of the desired state, target counter). Apply re-reads, refuses on drift, writes
   exactly the previewed changes, reads back and reports in-sync or the mismatch. Only an operator
   applies; an agent may plan.
5. **Records.** `network-sync` (one per apply, with per-item results) and `dns-managed` (the names a
   DNS instance created or adopted). Timeline events `network.synced` and `network.sync-failed`;
   Inbox kind `network.out-of-sync`; scheduler job kind `network.read` (effect `read`).
6. **No credential anywhere.** A Pi-hole password is named by env variable or file path in the
   deployment file (`IP_NETWORK_FILE`), read when a session opens, and never logged, stored,
   returned or placed in a plan or record.

## Consequences

- A site wires one file (`IP_NETWORK_FILE`) and one declarations file; docs/proxy-routes.md and
  docs/dns-records.md say how.
- Pi-hole v6 field shapes are an assumption until a live read (W3-OC-3); the parsing lives in one
  module and tests use a fake server.
- Traefik must already watch the managed directory; infra-plane never changes Traefik's own config.
- The preview kinds gain `route-diff` and `record-table`; plan actions gain two; the target and
  fingerprint unions gain a `network` member.

## References

ADR-0005, ADR-0009, ADR-0026, ADR-0042, ADR-0060; specs/074-routes-and-dns.
