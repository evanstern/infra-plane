// Read-only inventory operations (T049): list_nodes, list_vms, get_vm. They serve the shared
// cache, so `stale` and `confirmedAt` tell the agent how much to trust a listing; get_vm reads
// fresh.

import { vmRefRequestSchema } from "@infra-plane/contracts";
import { z } from "zod";
import { filterNodes, filterVms } from "../authz/filters.js";
import { currentInventory, vmJson } from "../surface-views.js";
import { getVmDisplay, listNodesDisplay, listVmsDisplay } from "./displays.js";
import { defineOperation } from "./registry.js";
import { confirmedAtOf, OperationRefusal } from "./types.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;

export const listNodes = defineOperation({
  id: "list_nodes",
  description: "Lists the hypervisor nodes with their status.",
  input: z.object({}),
  effect: "read",
  display: listNodesDisplay,
  hints: READ_ONLY,
  evidence: { target: () => "all nodes", asOf: confirmedAtOf },
  scopeFilter: async (r, allow) => ({
    ...r,
    nodes: await filterNodes(r.nodes as readonly { name: string }[], allow),
  }),
  run: async ({ services }) => {
    const s = await currentInventory(services);
    return {
      nodes: s.nodes,
      stale: s.stale,
      confirmedAt: s.confirmedAt ? s.confirmedAt.toISOString() : null,
    };
  },
});

export const listVms = defineOperation({
  id: "list_vms",
  description:
    "Lists the VMs (QEMU, no templates). `stale` is true when the hypervisor was unreachable; " +
    "`confirmedAt` is when the data was last confirmed.",
  input: z.object({
    node: z.string().optional().describe("Only VMs on this node."),
  }),
  effect: "read",
  display: listVmsDisplay,
  hints: READ_ONLY,
  audit: { target: (a) => (a.node !== undefined ? { node: a.node } : null) },
  evidence: {
    target: (a) => (a.node !== undefined ? `node ${a.node}` : "all VMs"),
    asOf: confirmedAtOf,
  },
  scopeFilter: async (r, allow) => ({
    ...r,
    vms: await filterVms(r.vms as readonly { vmid: number }[], allow),
  }),
  run: async ({ services }, { node }) => {
    const s = await currentInventory(services);
    return {
      vms: s.vms.filter((v) => node === undefined || v.ref.node === node).map(vmJson),
      stale: s.stale,
      confirmedAt: s.confirmedAt ? s.confirmedAt.toISOString() : null,
    };
  },
});

export const getVm = defineOperation({
  id: "get_vm",
  description: "Reads one VM fresh from the hypervisor, including its config fingerprint.",
  input: vmRefRequestSchema,
  effect: "read",
  display: getVmDisplay,
  hints: READ_ONLY,
  audit: { target: (a) => ({ vmid: a.vmid }) },
  evidence: { target: (a) => `vm ${a.vmid}` },
  run: async ({ services }, { vmid }) => {
    const s = await currentInventory(services);
    const known = s.vms.find((v) => v.ref.vmid === vmid);
    const fresh = known ? await services.hypervisor.getVm(known.ref) : null;
    if (!fresh) throw new OperationRefusal("no such VM", "not-found");
    return { vm: { ...vmJson(fresh), configDigest: fresh.configDigest } };
  },
});
