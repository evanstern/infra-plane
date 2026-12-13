# Feature Specification: Housekeeping names the right the pending updates list needs

**Feature branch:** `claude/project-thread-ke5s57` · **Card:** TASK-151 · **Spec:** 128
**Status:** Final (bug card; its acceptance criteria are the scope, W5-OC-1 does not apply).

## Context

`docs/host-housekeeping.md` (spec 110, ADR-0093) says `Sys.Audit` on `/nodes` lists pending
updates. A real Proxmox VE 8.4 host refuses `GET /nodes/{node}/apt/update` with 403
`Permission check failed (/nodes/{node}, Sys.Modify)` when the token holds only `Sys.Audit`
(measured 2026-12-12). The disks and firewall reads work with `Sys.Audit`.

Today the core service already reads the three parts independently (`readPart` in
`packages/core/src/app/housekeeping/service.ts`), so a refused updates read leaves disks and
firewall readable, and the updates check goes "unknown" with the bare error code
("the pending updates could not be read (Forbidden)"). The reader cannot tell which right is
missing.

## Design decisions

- **D1. The adapter names the right.** The Proxmox adapter
  (`packages/hypervisor-proxmox/src/housekeeping.ts`) maps a `Forbidden` on the pending-updates
  read to a `PortError("Forbidden", ...)` whose message names the right and path, for example
  `the token lacks Sys.Modify on /nodes/<node>, which the pending updates list needs`. The core
  stays vendor-neutral: it never names a Proxmox right itself.
- **D2. The core shows the reason.** When a part's read fails with a `PortError` carrying a
  message, the service keeps that message alongside the code, and the updates check detail reads
  `the pending updates could not be read: <message>`. Other codes keep today's text. The same
  applies to disks and firewall details for consistency (their adapters may add messages later).
- **D3. The panel says it.** The node Overview Housekeeping panel shows updates as "unknown" with
  that reason when the read was refused, and still lists disks and firewall. `get_host_housekeeping`
  returns the same reason (MCP goldens change only if their fixtures exercise a refusal).
- **D4. Docs.** `docs/host-housekeeping.md` "Token rights": the pending updates list needs
  `Sys.Modify` on `/nodes/{node}` (Proxmox checks it for the read, not only for the refresh).
  Say what else `Sys.Modify` on a node allows (changing node settings such as DNS, hosts, time,
  network config, and running apt update/upgrade-type node tasks) so the operator can weigh it,
  that without it updates show as unknown with the missing right named, and that disks and
  firewall need only `Sys.Audit`. Fix the pveum example to match. Fix the "Token rights" text in
  any other doc that repeats the claim (`grep -rn "lists updates" docs`).
- **D5. Fake and tests.** The fake housekeeping adapter gets a way to refuse the updates read with
  that message (a test option, not a new env var). Tests: adapter maps a 403 on apt/update to the
  named-right error; service detail carries the message; disks and firewall still evaluate when
  updates are refused; web panel renders unknown updates with the reason beside disks and firewall.

## Acceptance criteria

1. `docs/host-housekeeping.md` names `Sys.Modify` for the pending updates list and says what else
   that right allows.
2. Without that right the panel shows updates as unknown and names the missing right.
3. Disks and firewall still show when the updates read is refused.

## Deviations

- **D6. Only Forbidden carries a reason.** The core keeps a part's reason only for a `Forbidden`
  `PortError` with a message, so transport detail from `Unreachable` errors stays out of check
  details; other codes keep `(<code>)`.
- **D7. Bad token is not a missing right.** A 401 also maps to `Forbidden` in the client; the
  adapter names `Sys.Modify` only for a 403 permission check, so a bad token is not misreported.
- **D8. ADR-0093 left as accepted.** Its line on read-token rights says `Sys.Audit` only. That is a
  measured-fact error, not a changed decision; this spec and the guide carry the correction.
