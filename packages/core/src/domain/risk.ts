// The risk table (spec 050 D3): each plan action declares here whether it is risky. The gate puts
// a safety snapshot step in front of the steps of every risky plan, whoever proposed or applies
// it. A new action must be given a value, so the type refuses a table that leaves one out.
import type { PlanAction } from "./plan.js";

/**
 * Risky: the change can lose state the operator cannot get back by planning another change.
 * Rollback and `host.patch` are risky today; disk expansion and later config changes add themselves
 * as they are built. Shutdown, reboot, start, snapshot create, snapshot delete, backup and disk grow
 * (it only adds space and loses no state) stay unguarded.
 */
export const RISKY_ACTIONS: Readonly<Record<PlanAction, boolean>> = {
  "vm.start": false,
  "vm.shutdown": false,
  "vm.reboot": false,
  "snapshot.create": false,
  "snapshot.rollback": true,
  "snapshot.delete": false,
  "vm.backup": false,
  "vm.disk.grow": false,
  "workload.restart": false,
  "workload.stop": false,
  "drill.run": false,
  "drill.cleanup": false,
  // A deploy is undone by a rollback plan (spec 058), not by a VM snapshot.
  "stack.deploy": false,
  "stack.rollback": false,
  "storage.remount": false,
  // A package upgrade changes the VM's disk state (ADR-0042); the snapshot is the undo.
  "host.patch": true,
  // A route or record sync is read back and reverted by syncing the repository again (ADR-0062).
  "route.sync": false,
  "dns.sync": false,
  // Destroy or replace is made risky by a typed reason on the plan, not a VM snapshot (ADR-0064).
  "iac.apply": false,
  // A pass-through call has no snapshot and no inverse: infra-plane cannot undo what another
  // server did (ADR-0071). It is unguarded, and the plan says so.
  "ext.call": false,
  // A command has no snapshot and no inverse that infra-plane knows (ADR-0075); the plan says so.
  "host.command": false,
  // A refresh of the package lists changes no package and no VM (ADR-0093); there is nothing to undo.
  "node.updates.refresh": false,
  // A renewal runs the operator's declared commands; nothing to snapshot or undo (ADR-0094).
  "cert.renew": false,
  // A scan sends probes and an adopt or ignore writes a record; nothing to snapshot (ADR-0120).
  "network.scan": false,
  "device.adopt": false,
  "device.ignore": false,
};
