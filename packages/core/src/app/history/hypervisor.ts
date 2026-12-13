// The `hypervisor` metrics-history adapter (ADR-0121, spec 130 R2): the CPU history of a VM or a
// node from the hypervisor's own RRD (Proxmox keeps about a year; the `month` timeframe gives
// about 30 days of roughly 30-minute points), averaged to hours. Nothing is stored here.
import { isPortError, PortError } from "../../ports/errors.js";
import type { HypervisorPort } from "../../ports/hypervisor.js";
import {
  averageToHours,
  type HistoryPoint,
  type HistorySignal,
  type MetricsHistoryPort,
} from "../../ports/metrics-history.js";

export interface HypervisorHistoryOptions {
  /** The instance name from configuration. */
  readonly name: string;
  readonly hypervisor: HypervisorPort;
  /** Injected time, for the deadline check. Default: the system clock. */
  readonly clock?: () => Date;
}

const VM_KEY = /^vm:(\d+)$/;
const NODE_KEY = /^node:(.+)$/;

export const createHypervisorHistory = (opts: HypervisorHistoryOptions): MetricsHistoryPort => {
  const hv = opts.hypervisor;
  const covers = (key: string, signal: HistorySignal): boolean =>
    signal === "cpu" &&
    ((VM_KEY.test(key) && typeof hv.vmMetrics === "function") ||
      (NODE_KEY.test(key) &&
        hv.capabilities().nodeMetrics === true &&
        typeof hv.nodeMetrics === "function"));

  return {
    name: opts.name,
    kind: "hypervisor",
    covers,

    async series(key, signal, from, to, deadline) {
      if (!covers(key, signal)) {
        throw new PortError("Unsupported", `${opts.name} does not serve ${signal} for ${key}`);
      }
      if (deadline.getTime() <= (opts.clock?.() ?? new Date()).getTime()) {
        throw new PortError("Unreachable", `${opts.name} read past its deadline`);
      }
      try {
        const vm = VM_KEY.exec(key);
        if (vm?.[1]) {
          const vmid = Number(vm[1]);
          const found = (await hv.listVms()).find((v) => v.ref.vmid === vmid);
          if (!found) throw new PortError("NotFound", `${opts.name} has no VM ${vmid}`);
          const m = await (hv.vmMetrics as NonNullable<typeof hv.vmMetrics>)(found.ref, "month");
          return averageToHours(
            m.points.map((p) => ({ at: p.at, value: p.cpuPct })),
            from,
            to,
          );
        }
        const node = NODE_KEY.exec(key)?.[1] as string;
        const m = await (hv.nodeMetrics as NonNullable<typeof hv.nodeMetrics>)(node, "month");
        return averageToHours(
          m.points.map((p) => ({ at: p.at, value: p.cpuPct })),
          from,
          to,
        );
      } catch (err) {
        if (isPortError(err)) throw err;
        throw new PortError("Unreachable", `${opts.name} could not be read`);
      }
    },
  };
};

export type { HistoryPoint };
