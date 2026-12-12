---

number: 0028
title: Host-facts port, agentless over SSH, with a fixed read-only collector
date: 2026-12-12
status: Accepted
tags: [architecture, ports, hygiene, ssh, security]
---

# ADR-0028: Host-facts port, agentless over SSH, with a fixed read-only collector

## Context

The operator wants each VM and node to show its pending updates (and how many are security
updates), whether it needs a reboot, which accounts can log in and which SSH keys are authorized,
and wants keys audited across hosts (spec 048, TASK-42). Two answers are settled: collection is
agentless over SSH as a read-only account, and this card only reports; patching is a later gated
plan.

ADR-0005 requires a port for every external system. ADR-0009 gates every write at the tool. ADR-0026
and ADR-0027 set the pattern for a neutral port, a fake adapter for the demo, a real adapter proven
against fixtures, and a deployment file that names secrets by environment variable (ADR-0002 keeps
site data out of the repository).

## Decision

1. **A `HostFactsPort` with two operations.** `targets()` lists the hosts it can reach, each placed
   on an inventory entity (`vm:<vmid>` or `node:<name>`). `collect(target, deadline)` returns
   `HostFacts`. The port has no other operation, so it can never run an arbitrary command, and it
   has no write.
2. **Neutral facts.** OS, package manager, pending updates (a count, a security count, up to 200
   names with versions), reboot required with a reason, login accounts (name, uid, shell, whether a
   password is set), authorized keys (fingerprint, type, comment, holding accounts), and the parts
   that could not be read. The contract has no field for a key body or a password hash.
3. **Five error words.** `unreachable`, `unauthorized`, `host-key-mismatch`, `timeout`,
   `unsupported`. An adapter throws only `HostFactsError` carrying one of them, with a message it
   wrote itself, never a client or host string.
4. **The SSH adapter runs one fixed, read-only collector.** The script is a constant in the adapter
   and is also printed in `docs/host-hygiene.md`; a test keeps the two equal and asserts the script
   has no redirect, no install, upgrade or remove, no file-changing, user-management or network
   command. It reads the package manager's cache and never refreshes it, because that writes.
5. **Secrets stay on the host or in memory.** The script reduces `/etc/shadow` to `name:set` or
   `name:none` on the host. Key bodies are turned into fingerprints in the adapter and discarded.
   Lines of `authorized_keys` are prefixed so a file's content cannot forge a section.
6. **One optional sudo rule, for one fixed file.** With `sudo: true` the adapter runs
   `sudo -n /usr/local/libexec/infra-plane-hygiene`; the operator installs the same script there,
   root-owned, and allows exactly that path with no arguments. Without it, the adapter pipes the
   same script to `sh -s` unprivileged and the parts that need root read "not readable". The
   script's format number is the first line of its output, and a different number is `unsupported`.
7. **A pure-JS client with strict host-key checking.** The `ssh2` package avoids an `ssh` binary in
   the image. The adapter checks the host key against a known-hosts file it never writes: a missing
   entry or a different key is `host-key-mismatch`, never trusted on first use. The private key comes
   from the environment variable the target names (the key or a path to it) and is never logged.
8. **Configuration.** `IP_HYGIENE_HOSTS_FILE` lists targets (entity, address, port, user,
   `identityEnv`, `knownHostsPath`, `sudo`); an unset identity variable stops start-up naming the
   variable. `IP_HYGIENE=fake` is the demo and is refused in production and together with the file.
9. **Fakes for the demo and tests.** `host-fake` serves deterministic facts for the fake
   hypervisor's VMs; `host-ssh` is proven in CI against recorded outputs and an in-process SSH
   server on loopback. A run against a real host needs the operator's go-ahead.

## Consequences

- A deployment without the sudo rule still gets updates, reboot state, accounts and the account's own
  keys; the rest says "not readable".
- The pending list is as fresh as the host's own package-cache timer. The adapter does not refresh
  it.
- Adding another package manager or another transport is a change to the collector (a new format
  number) or a new adapter that passes the shared contract suite, with no core change.
- The collector text must be installed on hosts that use the sudo rule, and upgraded when the format
  number changes.
- A host whose key rotates shows `host-key-mismatch` until the operator updates the known-hosts file.

## References

- ADR-0005 (ports and adapters), ADR-0009 (gated writes), ADR-0026 and ADR-0027 (the patterns),
  ADR-0002 (no site data), ADR-0021 (contracts and error codes).
- `specs/048-host-hygiene/spec.md`; `docs/host-hygiene.md`.
