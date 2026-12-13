# Spec 110: Hypervisor host housekeeping (TASK-110)

**Status:** ready · **Task:** TASK-110 · **ADR:** ADR-0093 · **Operator pick (2026-12-12 20:51Z):**
"Read via API, refresh by plan"

## Why

The health view does not show hypervisor host chores: pending package updates, physical disk health
(SMART, SSD wearout) and whether the firewall is on. Proxmox serves all of them read-only
(`GET /nodes/{node}/apt/update`, `/disks/list`, `/disks/smart`, `/cluster/firewall/options`,
`/nodes/{node}/firewall/options`). Refreshing the update list (`POST /nodes/{node}/apt/update`)
is the only write.

## User stories

1. **Chores in the health view (P1).** Each hypervisor node gets housekeeping checks in the
   unified health view and its Health tab: updates pending (count, how many security), each
   physical disk's SMART state and wearout, and the firewall state (cluster and node).
2. **Alerts for failing disks (P1).** A disk whose SMART state is failed, or whose wearout is at or
   above the threshold (default 80 % used), is a `down`/`degraded` check, so alert routing (spec
   068) raises and routes it like any other check.
3. **Refresh by plan (P2).** From the node's Overview, "Refresh update list" opens a plan
   (`node.updates.refresh`). Only the operator approves; on apply the hypervisor refreshes its
   package lists, and the next read shows the new count. No installs.
4. **Details on the node (P2).** The node Overview shows a Housekeeping panel: pending packages
   (name, current and new version, security yes/no; first 50 and a count), disks (device, model,
   type, size, SMART, wearout), firewall (cluster on/off, node on/off).

## Requirements

- **R1. Port.** New port `host-housekeeping` (`packages/core/src/ports/host-housekeeping.ts`), one
  object per configured instance, kind `proxmox` | `fake` | later others, capabilities
  `{ updates, disks, firewall, refreshUpdates }`. Reads: `listNodes`, `pendingUpdates(node)`,
  `disks(node)` (with SMART state `passed` | `failed` | `unknown` and `wearoutPct` used, or null),
  `firewall(node)` (`{ cluster: boolean | null, node: boolean | null }`). Write:
  `refreshUpdates(node)` returns a task reference the gate waits on. PortError codes as the other
  ports; no credential in any message. Contract suite.
- **R2. Proxmox adapter.** Through the configured Proxmox connection (`IP_PVE_*`), no new
  credential. Check how Proxmox reports `wearout` (remaining vs used) against the Proxmox source
  (github.com/proxmox/pve-storage, `Diskmanage.pm`) and convert to percent used; record the finding
  in research.md. Security updates: a package whose origin or section names security.
- **R3. Fake.** One node with pending updates (one security), a healthy SSD, an SSD at 85 % wearout
  and the node firewall off, all from the injected clock; refresh changes the pending list.
- **R4. Checks.** A housekeeping service exposes a `CheckSourcePort` (as the storage service
  does), polled on the health interval; check ids `housekeeping:<instance>/<node>/updates`,
  `/disk/<device>`, `/firewall`, placed on `node:<node>`. Updates pending is `degraded` only when a
  security update has been pending longer than `securityGraceDays` (default 7), else `up` with the
  count in the detail. Firewall off is `degraded`. A read failure is `unknown` with a reason.
- **R5. Gate.** Plan action `node.updates.refresh` appended last to `PLAN_ACTIONS`, gate family
  `housekeeping`, operator-only apply, fingerprint on the node's pending-update list, preview "the
  hypervisor refreshes its package lists on <node>; nothing is installed". Timeline and audit as
  for other plan actions.
- **R6. Config.** `IP_HOUSEKEEPING` = `proxmox` | `fake` (unset: off). `IP_HOUSEKEEPING_WEAROUT_PCT`
  (default 80), `IP_HOUSEKEEPING_SECURITY_GRACE_DAYS` (default 7). `proxmox` without a Proxmox
  hypervisor refuses start-up, naming `docs/host-housekeeping.md`. The demo turns on `fake`.
- **R7. Operations.** `get_host_housekeeping` (read, default tool set) and plan kind
  `node.updates.refresh` available to `plan_change`; MCP goldens regenerated.
- **R8. Docs.** `docs/host-housekeeping.md`: what is read, the token rights (`Sys.Audit` on
  `/nodes` for reads; `Sys.Modify` on `/nodes/{node}` for the refresh, only if the plan is used),
  thresholds, example, verify. `docs/deploy.md` rows.

## Success criteria

- **SC1.** Proxmox adapter tests against the PVE fixture server map every field, including
  wearout conversion and security detection; refresh posts and returns the task.
- **SC2.** Service tests: SMART failed is down; wearout at threshold is degraded; firewall off is
  degraded; security update pending past grace is degraded; read failure is unknown.
- **SC3.** Gate tests: plan, operator-only apply, fingerprint change refuses a stale plan.
- **SC4.** e2e on the demo: the node Health tab shows the wearout check degraded and the
  Housekeeping panel lists the pending updates; "Refresh update list" opens a plan.
- **SC5.** No live run: a refresh on the real host needs Evan's go-ahead (W4-OC-3).

## Out of scope

Installing updates, changing firewall rules, disk actions, and SSH-based collection (host hygiene
already covers SSH hosts).
