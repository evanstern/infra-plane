---

number: 0043
title: Configuration layering, a file baseline, an app overlay and secrets by reference only
date: 2026-12-12
status: Accepted
tags: [architecture, configuration, hygiene, ssh, security, records]
---

# ADR-0043: Configuration layering, a file baseline, an app overlay and secrets by reference only

## Context

Host hygiene (ADR-0029) and patching (ADR-0042) read their targets from a deployment file,
`IP_HYGIENE_HOSTS_FILE`. That is right for config-as-code, but an operator who adds a VM, rotates
an account or sets up a patch account has to edit a file and restart. Spec 064 (TASK-113) asks that
the account that logs in to a host be configurable in the app as well as by file and environment
variables. ADR-0002 keeps site data out of the repository, and the keys must stay in the operator's
vault and reach infra-plane through deployment configuration. The same need will come back for any
adapter that needs settings per target (a health source, a runtime host), so the pattern is worth
fixing once.

## Decision

1. **A file is the baseline.** The deployment file stays the source for config-as-code. Nothing in
   the app can delete a file entry.
2. **An app record overlays it.** A `host-access` record, one per entity, overrides the file's
   fields one at a time; a record for an entity the file lacks adds a host. Deleting the record
   (a reset) falls back to the file. The app can disable a file entry without deleting it. The
   effective settings are the merge, and every effective field carries its source, `file` or `app`,
   in every view.
3. **Secrets are named, never held.** A record holds only a reference to a key,
   `{kind, name}`: today `kind` is `env` and `name` is an environment variable that deployment
   configuration fills from the vault. No schema, record, view, error, log line or audit entry has
   a field for a key value. The kind is an enum, so a secret-source adapter adds a kind (and its
   resolver) later with no change to records or views.
4. **Secrets are resolved at use.** A key is read when a host is contacted. For a file entry a
   missing variable still stops start-up, as before. For an app entry it puts that host in the
   state `key-not-available:<name>` and stops nothing else.
5. **Adapters read targets through a provider.** An adapter that needs per-target settings takes a
   function that returns the current targets, so an app change applies on the next call with no
   restart. The old fixed list is a provider that never changes. Public material (known-hosts
   lines) may be stored in the record; the adapter keeps reading a file path for a file entry.
6. **Writes are audited record operations.** Each write (`host_access_set`, `_disable`, `_enable`,
   `_reset`) is a `record` operation with a preview and an inverse, is operator only, and a stale
   version is a conflict. The store has no delete, so a reset writes a tombstone. The read
   (`host_access_list`) is offered to agents.
7. **The demo is read-only.** Under a fake adapter the settings are shown and writes are refused
   with a message, because there is no real host to configure.

## Consequences

- An operator sets up, changes, disables and resets hosts in the app, and the next collection or
  patch uses the change. A file-only deployment behaves as before.
- The effective targets are one set: the collector, the patch gate's host family and the hygiene
  service read the same provider, so they never disagree.
- A record can name a variable the deployment does not define. The host then shows
  `key-not-available:<NAME>` until the deployment supplies it; the operator fixes the deployment,
  not the app.
- Layering is field by field, so a patch account added in the app to a file host does not remove
  the file's other fields. A field the file sets cannot be unset from the app, only replaced or
  the whole host disabled.
- Another adapter adopts the pattern by defining its record type, its provider and its key kinds;
  the merge, source tracking and status words are reused.

## References

- ADR-0002 (no site data), ADR-0005 (ports and adapters), ADR-0009 (gated writes), ADR-0022
  (operations), ADR-0029 (host facts), ADR-0042 (host actions).
- `specs/064-host-access-settings/spec.md`; `docs/host-hygiene.md`, "Set up hosts in the app".
