// VM resource views (spec 062): allocation, metric series and right-sizing hints over the
// hypervisor port's optional resources and metrics capabilities. A missing capability is stated
// in the result, never an error; every view carries its read time (Principle IV).
import type {
  HintView,
  MetricSeriesView,
  MetricTimeframe,
  VmResourcesView,
} from "@infra-plane/contracts";
import { isPortError } from "../ports/errors.js";
import type { HypervisorPort, VmRef } from "../ports/hypervisor.js";
import { computeHints } from "./rightsizing.js";

export type ViewResult<T> =
  | { readonly supported: true; readonly value: T }
  | { readonly supported: false; readonly reason: string };

export interface HintsView {
  readonly vmid: number;
  readonly hints: readonly HintView[];
  readonly readAt: string;
}

/** The VM is not known to the hypervisor. */
export class VmViewError extends Error {
  readonly code = "not-found" as const;
  constructor(message: string) {
    super(message);
    this.name = "VmViewError";
  }
}

export interface VmResourcesService {
  resources(vmid: number): Promise<ViewResult<VmResourcesView>>;
  metrics(vmid: number, timeframe: MetricTimeframe): Promise<ViewResult<MetricSeriesView>>;
  /** Hints need both capabilities: allocation and a week of history. */
  hints(vmid: number): Promise<ViewResult<HintsView>>;
}

export interface VmResourcesOptions {
  readonly hypervisor: HypervisorPort;
  readonly clock?: () => Date;
}

const NO_RESOURCES = "the hypervisor adapter does not report VM resource allocation";
const NO_METRICS = "the hypervisor adapter does not report VM metrics";

export const createVmResourcesService = (opts: VmResourcesOptions): VmResourcesService => {
  const { hypervisor } = opts;
  const clock = opts.clock ?? (() => new Date());

  const locate = async (vmid: number): Promise<VmRef> => {
    const found = (await hypervisor.listVms()).find((v) => v.ref.vmid === vmid);
    if (!found) throw new VmViewError(`no such VM: ${vmid}`);
    return found.ref;
  };

  const readResources = async (ref: VmRef) => {
    try {
      return await hypervisor.vmResources?.(ref);
    } catch (e) {
      if (isPortError(e, "NotFound")) throw new VmViewError(`no such VM: ${ref.vmid}`);
      throw e;
    }
  };

  const readMetrics = async (ref: VmRef, timeframe: MetricTimeframe) => {
    try {
      return await hypervisor.vmMetrics?.(ref, timeframe);
    } catch (e) {
      if (isPortError(e, "NotFound")) throw new VmViewError(`no such VM: ${ref.vmid}`);
      throw e;
    }
  };

  const hasResources = () => hypervisor.capabilities().resources === true;
  const hasMetrics = () => hypervisor.capabilities().metrics === true;

  return {
    async resources(vmid) {
      if (!hasResources()) return { supported: false, reason: NO_RESOURCES };
      const ref = await locate(vmid);
      const r = await readResources(ref);
      if (!r) return { supported: false, reason: NO_RESOURCES };
      return {
        supported: true,
        value: {
          vmid,
          cores: r.cores,
          sockets: r.sockets,
          memoryMiB: r.memoryMiB,
          balloonMiB: r.balloonMiB,
          disks: r.disks.map((d) => ({ ...d })),
          devices: r.devices.map((d) => ({ ...d })),
          readAt: r.readAt.toISOString(),
        },
      };
    },

    async metrics(vmid, timeframe) {
      if (!hasMetrics()) return { supported: false, reason: NO_METRICS };
      const ref = await locate(vmid);
      const m = await readMetrics(ref, timeframe);
      if (!m) return { supported: false, reason: NO_METRICS };
      return {
        supported: true,
        value: {
          vmid,
          timeframe,
          points: m.points.map((p) => ({ ...p, at: p.at.toISOString() })),
          readAt: m.readAt.toISOString(),
        },
      };
    },

    async hints(vmid) {
      if (!hasResources()) return { supported: false, reason: NO_RESOURCES };
      if (!hasMetrics()) return { supported: false, reason: NO_METRICS };
      const ref = await locate(vmid);
      const [resources, week, vm] = await Promise.all([
        readResources(ref),
        readMetrics(ref, "week"),
        hypervisor.getVm(ref),
      ]);
      if (!resources || !week) return { supported: false, reason: NO_METRICS };
      const used = vm?.disk.used ?? null;
      const max = vm?.disk.max ?? 0;
      const diskUsedPct = used !== null && max > 0 ? (used / max) * 100 : null;
      return {
        supported: true,
        value: {
          vmid,
          hints: computeHints({ resources, points: week.points, diskUsedPct }),
          readAt: clock().toISOString(),
        },
      };
    },
  };
};
