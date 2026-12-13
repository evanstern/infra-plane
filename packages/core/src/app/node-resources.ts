// Node resource views (spec 106, ADR-0090): allocation and metric series of a hypervisor node over
// the port's optional nodeMetrics capability. A missing capability is stated in the result, never
// an error; every view carries its read time. No right-sizing hints for nodes.
import type {
  MetricTimeframe,
  NodeMetricSeriesView,
  NodeResourcesView,
} from "@infra-plane/contracts";
import { isPortError } from "../ports/errors.js";
import type { HypervisorPort } from "../ports/hypervisor.js";
import type { ViewResult } from "./vm-resources.js";

/** The node is not known to the hypervisor. */
export class NodeViewError extends Error {
  readonly code = "not-found" as const;
  constructor(message: string) {
    super(message);
    this.name = "NodeViewError";
  }
}

export interface NodeResourcesService {
  resources(node: string): Promise<ViewResult<NodeResourcesView>>;
  metrics(node: string, timeframe: MetricTimeframe): Promise<ViewResult<NodeMetricSeriesView>>;
}

export interface NodeResourcesOptions {
  readonly hypervisor: HypervisorPort;
}

const NO_NODE_METRICS = "the hypervisor adapter does not report node resources or history";

export const createNodeResourcesService = (opts: NodeResourcesOptions): NodeResourcesService => {
  const { hypervisor } = opts;
  const supported = (): boolean =>
    hypervisor.capabilities().nodeMetrics === true &&
    hypervisor.nodeResources !== undefined &&
    hypervisor.nodeMetrics !== undefined;

  const guard = async <T>(node: string, read: () => Promise<T>): Promise<T> => {
    try {
      return await read();
    } catch (e) {
      if (isPortError(e, "NotFound")) throw new NodeViewError(`no such node: ${node}`);
      throw e;
    }
  };

  return {
    async resources(node) {
      if (!supported()) return { supported: false, reason: NO_NODE_METRICS };
      const r = await guard(node, async () => hypervisor.nodeResources?.(node));
      if (!r) return { supported: false, reason: NO_NODE_METRICS };
      return {
        supported: true,
        value: {
          node: r.node,
          cores: r.cores,
          sockets: r.sockets,
          memoryMiB: r.memoryMiB,
          diskTotalBytes: r.diskTotalBytes,
          diskUsedBytes: r.diskUsedBytes,
          uptimeSec: r.uptimeSec,
          readAt: r.readAt.toISOString(),
        },
      };
    },

    async metrics(node, timeframe) {
      if (!supported()) return { supported: false, reason: NO_NODE_METRICS };
      const m = await guard(node, async () => hypervisor.nodeMetrics?.(node, timeframe));
      if (!m) return { supported: false, reason: NO_NODE_METRICS };
      return {
        supported: true,
        value: {
          node: m.node,
          timeframe,
          points: m.points.map((p) => ({ ...p, at: p.at.toISOString() })),
          readAt: m.readAt.toISOString(),
        },
      };
    },
  };
};
