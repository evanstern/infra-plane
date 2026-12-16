import type { PlanStepKind } from "@infra-plane/contracts";

/** A plan step's kind in words a person uses; the page never shows the dotted id as the label. */
export const STEP_LABELS: Record<PlanStepKind, string> = {
  "vm.start": "Start the VM",
  "vm.shutdown": "Shut the VM down gracefully",
  "vm.reboot": "Reboot the VM",
  "snapshot.create": "Take a snapshot",
  "snapshot.rollback": "Roll the VM back to the snapshot",
  "snapshot.delete": "Delete the snapshots",
  "vm.backup": "Back the VM up",
  "workload.restart": "Restart the workload",
  "workload.stop": "Stop the workload",
  "drill.run": "Run the restore drill",
  "drill.cleanup": "Remove the drill's leftovers",
  "vm.disk.grow": "Grow the disk",
  "stack.deploy": "Deploy the stack",
  "stack.rollback": "Roll the stack back",
  "storage.remount": "Remount the share",
  "host.patch": "Install the pending updates",
  "route.sync": "Sync the proxy routes",
  "dns.sync": "Sync the DNS records",
  "iac.apply": "Apply the saved infrastructure plan",
  "ext.call": "Call the tool on the MCP server",
  "host.command": "Run the command on the host",
  "node.updates.refresh": "Refresh the node's update list",
  "cert.renew": "Renew the certificate",
  "network.scan": "Scan the subnet",
  "device.adopt": "Adopt the device",
  "device.ignore": "Hide the device",
  "drill.restore": "Restore the backup into a temporary VM",
  "drill.start": "Start the temporary VM",
  "drill.check": "Run the checks",
  "drill.record": "Record the restore proof",
  "drill.teardown": "Remove the temporary VM and its disks",
  "hygiene.recollect": "Re-read the host's state",
};

/** The label of a step kind; a kind from a newer server reads as its id rather than as nothing. */
export const stepLabelOf = (kind: string): string =>
  (STEP_LABELS as Record<string, string | undefined>)[kind] ?? kind;
