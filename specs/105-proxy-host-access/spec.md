# Spec 105: The Traefik ssh transport reads its host from host access (TASK-132)

**Status:** ready · **Task:** TASK-132 · **Follows:** spec 074 (D9), spec 064 (host access)

## Why

The `traefik-file` proxy adapter's `ssh` transport finds its host in the hygiene hosts file
(`config.hygiene.targets`) once, at start-up. Since spec 064 the app has a host access service that
layers the app's Settings records over the hosts file and answers per call. A proxy host added only
in Settings is refused today ("is not a host-access entity"), and a changed key or address needs a
restart. Evan's standing rule: adapter choices are configurable in the app and/or by config.

## User stories

1. **Settings host works (P1).** An operator adds a proxy host in Settings → Host access (no
   hosts-file entry) and points a proxy's `host` at it. A `route.sync` plan reads the managed
   directory over SFTP and an approved apply writes it, with no restart.
2. **Change applies on the next call (P1).** Changing the host's address, account or key reference
   in Settings applies to the next `route.sync` read or apply.
3. **Hosts-file hosts keep working (P1).** A proxy whose host is in the hosts file behaves as today.

## Requirements

- **R1.** The ssh transport resolves its host through `HostAccessService.targets()` on every
  session (each read, plan or apply), never once at start-up.
- **R2.** It logs in as the host's hygiene account (`hygiene.user`, key by `hygiene.keyRef`), the
  same account the transport used from the hosts file. The key is read through
  `HostAccessService.readKey` at the moment of use and never copied, logged or put in an error.
- **R3.** Host keys: the app's known-hosts lines when the record has them, else the file at
  `knownHostsPath` (same rule as `knownOf` in host-wiring). No lines and no path is a refusal.
- **R4.** A proxy whose host is not a host-access entity, or whose key is not available, fails that
  proxy's reads and applies with a clear error naming the proxy and the host entity (never a key
  value). It does not stop start-up or any other proxy, DNS instance or feature.
- **R5.** Start-up no longer refuses a proxy whose host is missing from the hosts file. Config
  validation still requires `host` for `transport: ssh`.
- **R6.** With hygiene off (`IP_HYGIENE` unset) or set to `fake`, an `ssh` proxy is refused at
  start-up as today, because there is no host access service to read from; the error names
  `docs/proxy-routes.md`.
- **R7.** `docs/proxy-routes.md` says the host comes from host access (Settings records over the
  hosts file), per call, which account is used, and how to verify.

## Success criteria

- **SC1.** A test with a host defined only as an app record (record store, no hosts-file entry)
  runs a `route.sync` plan and apply against the local fake SFTP server, and the managed file is
  written.
- **SC2.** A test changes the app record's port or key between two calls and the second call uses
  the new value.
- **SC3.** A hosts-file host still passes the existing network tests unchanged.
- **SC4.** No key value appears in any error, log line or record (existing redaction test extended).

## Out of scope

A dedicated proxy account on host access entries (the hygiene account is kept), and the Pi-hole
adapter (HTTP, no host access).
