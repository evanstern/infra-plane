// Node resource operations (spec 106, ADR-0090): get_node_resources and get_node_metrics (read).
// Node history carries no right-sizing hints.
import { metricTimeframeSchema, nodeRefRequestSchema } from "@infra-plane/contracts";
import { createNodeResourcesService, NodeViewError } from "../node-resources.js";
import type { ViewResult } from "../vm-resources.js";
import { defineOperation } from "./registry.js";
import { OperationRefusal } from "./types.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;

/** A view result as an operation result: `supported` first, then the value or the reason. */
const flat = <T extends object>(r: ViewResult<T>): Record<string, unknown> =>
  r.supported ? { supported: true, ...r.value } : { supported: false, reason: r.reason };

const refusing = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof NodeViewError)
      throw new OperationRefusal(`not-found: ${e.message}`, "not-found", e.message);
    throw e;
  }
};

const readAtOf = (r: Record<string, unknown>): string | null =>
  typeof r.readAt === "string" ? r.readAt : null;

export const getNodeResources = defineOperation({
  id: "get_node_resources",
  description:
    "Reads one hypervisor node's allocation: cores, sockets, memory, root disk and uptime, " +
    "with the time it was read.",
  input: nodeRefRequestSchema,
  effect: "read",
  requires: { port: "hypervisor", feature: "nodeMetrics" },
  hints: READ_ONLY,
  audit: { target: (a) => ({ node: a.node }) },
  evidence: { target: (a) => `node ${a.node} resources`, asOf: readAtOf },
  run: async ({ services }, { node }) =>
    flat(
      await refusing(() =>
        createNodeResourcesService({ hypervisor: services.hypervisor }).resources(node),
      ),
    ),
});

export const getNodeMetrics = defineOperation({
  id: "get_node_metrics",
  description:
    "Reads one hypervisor node's metric history (CPU and memory percent, network throughput) " +
    "for the last hour, day or week (default day). Gaps are null.",
  input: nodeRefRequestSchema.extend({ timeframe: metricTimeframeSchema.default("day") }),
  effect: "read",
  requires: { port: "hypervisor", feature: "nodeMetrics" },
  hints: READ_ONLY,
  audit: { target: (a) => ({ node: a.node }) },
  evidence: { target: (a) => `node ${a.node} metrics`, asOf: readAtOf },
  run: async ({ services }, { node, timeframe }) =>
    flat(
      await refusing(() =>
        createNodeResourcesService({ hypervisor: services.hypervisor }).metrics(node, timeframe),
      ),
    ),
});

export const nodeResourceOperations = [getNodeResources, getNodeMetrics] as const;
