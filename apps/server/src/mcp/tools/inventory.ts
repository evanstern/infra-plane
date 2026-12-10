// Read-only inventory tools (T049): list_nodes, list_vms, get_vm. They serve the shared cache,
// so `stale` and `confirmedAt` tell the agent how much to trust a listing; get_vm reads fresh.
import { vmRefRequestSchema } from "@infra-plane/contracts";
import { z } from "zod";
import { currentInventory, vmJson } from "../../api/inventory.js";
import type { AppServices } from "../../env.js";
import { type AuditedToolHost, registerAuditedTool, ToolRefusal } from "../server.js";

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true } as const;

export const registerInventoryTools = (host: AuditedToolHost, services: AppServices): void => {
  registerAuditedTool(
    host,
    "list_nodes",
    { description: "Lists the hypervisor nodes with their status.", annotations: READ_ONLY },
    async () => {
      const s = await currentInventory(services);
      return {
        nodes: s.nodes,
        stale: s.stale,
        confirmedAt: s.confirmedAt ? s.confirmedAt.toISOString() : null,
      };
    },
  );

  registerAuditedTool(
    host,
    "list_vms",
    {
      description:
        "Lists the VMs (QEMU, no templates). `stale` is true when the hypervisor was unreachable; " +
        "`confirmedAt` is when the data was last confirmed.",
      inputSchema: z.object({
        node: z.string().optional().describe("Only VMs on this node."),
      }),
      annotations: READ_ONLY,
      target: (a) => (a.node !== undefined ? { node: a.node } : null),
    },
    async ({ node }) => {
      const s = await currentInventory(services);
      return {
        vms: s.vms.filter((v) => node === undefined || v.ref.node === node).map(vmJson),
        stale: s.stale,
        confirmedAt: s.confirmedAt ? s.confirmedAt.toISOString() : null,
      };
    },
  );

  registerAuditedTool(
    host,
    "get_vm",
    {
      description: "Reads one VM fresh from the hypervisor, including its config fingerprint.",
      inputSchema: vmRefRequestSchema,
      annotations: READ_ONLY,
      target: (a) => ({ vmid: a.vmid }),
    },
    async ({ vmid }) => {
      const s = await currentInventory(services);
      const known = s.vms.find((v) => v.ref.vmid === vmid);
      const fresh = known ? await services.hypervisor.getVm(known.ref) : null;
      if (!fresh) throw new ToolRefusal("no such VM", "not-found");
      return { vm: { ...vmJson(fresh), configDigest: fresh.configDigest } };
    },
  );
};
