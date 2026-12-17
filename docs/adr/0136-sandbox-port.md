---

number: 0136
title: A sandbox port for running untrusted checks, shaped like the drill-target port, closed by default
date: 2026-12-17
status: Accepted
tags: [sandbox, runtime, security, plans]
---

# ADR-0136: A sandbox port for running untrusted checks, shaped like the drill-target port, closed by default

Implements the runtime-isolation part of ADR-0127's runtime layer. Follows ADR-0040 (restore-drill
target port) for its shape. The operator agreed the schedule and the first job on 2026-12-16 (ADR
in stage 1, build in stage 2 after the guard and Cedar over tool calls; first adapters fake and
Proxmox LXC; container and microVM adapters follow as their own cards).

## Context

Some work should run somewhere that cannot hurt the estate: checking a rendered configuration before
a plan offers it (`docker compose config`, `terraform validate`, `nginx -t`), and later running
commands an agent proposes. Today such checks either don't happen or run on a real host. The guard
(spec 173) and per-tool Cedar decisions (ADR-0133) now exist, so a sandbox can be opened under
policy and its output screened.

## Decision

1. **A sandbox port in core**, `SandboxPort`: `capabilities()`, `open(spec) → Sandbox`,
   `exec(sandbox, argv, opts)`, `putFile`, `getFile`, `close(sandbox)`, `listLeftovers()`. The same
   lifecycle as the drill-target port: everything the app opens it can find again and close.
2. **Closed by default.** A sandbox has no credentials, no network, CPU, memory, disk and process
   caps, a wall-clock limit per exec and an idle timeout. A spec may ask for network only to an
   allow-list, and only when the adapter supports it and policy allows it.
3. **Adapters chosen in config, none on by assumption.** The first adapters are `fake` and
   `proxmox-lxc` (an unprivileged container from a template, on a node and ID range set aside for
   sandboxes). Container (gVisor) and Firecracker microVM adapters are later cards (TASK-208,
   TASK-209). The Proxmox adapter runs against the real host only with the operator's approval.
4. **Policy and audit.** Cedar decides who may open a sandbox and with what limits (an action in the
   `change` group, with the requested limits as context). Every open, exec and close is audited;
   exec output is screened by the guard before anything reads it, and stored only as a capped
   excerpt.
5. **A reaper.** A scheduled job closes sandboxes past their idle timeout and any leftovers the
   adapter lists that the app no longer tracks.
6. **First job: check a rendered configuration before a plan.** A plan whose change renders files
   may run a configured check recipe in a sandbox and carry the result as evidence ("checked in a
   sandbox"). A failed check is shown on the plan; it does not by itself block approval.

## Consequences

- Configuration mistakes are caught before an operator approves a plan, without touching a host.
- Sandboxes are a new place where compute runs; caps, the reaper and audit keep it bounded.
- Agents running proposed commands in a sandbox is not decided here; it needs its own card.

## References

- ADR-0040, ADR-0100, ADR-0127, ADR-0133.
- Spec 173 (guard), spec 181 (sandbox port).
