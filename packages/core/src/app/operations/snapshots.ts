// Read-only snapshot operation (T074): list_snapshots. Same body as GET /api/vms/:vmid/snapshots.
// A GateError (unknown VM, hypervisor unreachable) becomes an OperationRefusal, audited as `refused`.
import { vmRefRequestSchema } from "@infra-plane/contracts";
import { isGateError } from "../../domain/plan.js";
import { listVmSnapshots } from "../surface-views.js";
import { listSnapshotsDisplay } from "./displays.js";
import { defineOperation } from "./registry.js";
import { refusalOf } from "./types.js";

export const listSnapshots = defineOperation({
  id: "list_snapshots",
  description:
    "Lists a VM's snapshots, newest first: name, takenAt, description, includesMemory, parent, " +
    "and whether it is a safety snapshot (infra-plane took it before a risky change), the plan " +
    "that took it (planId) and whether it is past the keep rule (pastKeepRule).",
  input: vmRefRequestSchema,
  effect: "read",
  display: listSnapshotsDisplay,
  hints: { readOnly: true, destructive: false, idempotent: true },
  audit: { target: (a) => ({ vmid: a.vmid }) },
  evidence: { target: (a) => `vm ${a.vmid}` },
  run: async ({ services }, { vmid }) => {
    try {
      return { ...(await listVmSnapshots(services, vmid)) };
    } catch (err) {
      if (isGateError(err)) throw refusalOf(err);
      throw err;
    }
  },
});
