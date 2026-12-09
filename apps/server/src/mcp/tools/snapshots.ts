// Read-only snapshot tool (T074): list_snapshots. Same body as GET /api/vms/:vmid/snapshots.
// A GateError (unknown VM, hypervisor unreachable) becomes a ToolRefusal, audited as `refused`.
import { isGateError } from "@infra-plane/core";
import { z } from "zod";
import { listVmSnapshots } from "../../api/snapshots.js";
import type { AppServices } from "../../env.js";
import { type AuditedToolHost, registerAuditedTool, ToolRefusal } from "../server.js";

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true } as const;

export const registerSnapshotTools = (host: AuditedToolHost, services: AppServices): void => {
  registerAuditedTool(
    host,
    "list_snapshots",
    {
      description:
        "Lists a VM's snapshots, newest first: name, takenAt, description, includesMemory, parent.",
      inputSchema: z.object({ vmid: z.number().int().positive() }),
      annotations: READ_ONLY,
      target: (a) => ({ vmid: a.vmid }),
    },
    async ({ vmid }) => {
      try {
        return { ...(await listVmSnapshots(services, vmid)) };
      } catch (err) {
        if (isGateError(err)) throw new ToolRefusal(`${err.code}: ${err.message}`);
        throw err;
      }
    },
  );
};
