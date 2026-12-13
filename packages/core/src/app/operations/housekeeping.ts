// Host housekeeping operation (spec 110, ADR-0093): get_host_housekeeping reads the pending package
// updates, the physical disks (SMART state, wearout) and the firewall state of hypervisor nodes. It
// serves the same body as GET /api/nodes/:node/housekeeping. It needs the housekeeping service, so
// without `IP_HOUSEKEEPING` it is left out of every tool set (ADR-0022 point 4). There are no
// writes here: the refresh of the update list is the plan kind `node.updates.refresh`, through
// plan_change and the gate.
import { HOUSEKEEPING_NODE_PATTERN } from "@infra-plane/contracts";
import { z } from "zod";
import { GateError } from "../../domain/plan.js";
import { defineOperation } from "./registry.js";
import { refusalOf } from "./types.js";

export const getHostHousekeeping = defineOperation({
  id: "get_host_housekeeping",
  description:
    "Reads the housekeeping of hypervisor nodes: the pending package updates (count, how many are " +
    "security, the first 50 with versions), each physical disk (model, type, size, SMART state, " +
    "percent of rated life used), the cluster and node firewall state, and the checks derived from " +
    "them (up, degraded, down or unknown, with the reason). `node` limits it to one node; without " +
    "it every node is returned. To refresh a node's update list, plan `node.updates.refresh` with " +
    "plan_change (params {node}); nothing is installed.",
  input: z.object({
    node: z
      .string()
      .regex(HOUSEKEEPING_NODE_PATTERN)
      .optional()
      .describe("A hypervisor node name; default every node."),
  }),
  effect: "read",
  requires: { port: "housekeeping", feature: "configured" },
  hints: { readOnly: true, destructive: false, idempotent: true },
  audit: { target: (a) => ({ node: a.node ?? null }) },
  evidence: { target: (a) => (a.node ? `housekeeping of node ${a.node}` : "node housekeeping") },
  run: async ({ services }, { node }) => {
    const hk = services.housekeeping;
    if (!hk) throw refusalOf(new GateError("unsupported", "No host housekeeping is configured."));
    if (node === undefined) return { nodes: hk.nodes() };
    const one = hk.node(node);
    if (!one) throw refusalOf(new GateError("not-found", `no housekeeping for node ${node}`));
    return { nodes: [one] };
  },
});
