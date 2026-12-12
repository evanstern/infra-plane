// Hypervisor metrics source (ADR-0090, spec 106): adapts any hypervisor with the `load`
// capability to the metrics-source port, so the health view treats it like Beszel. It names no URL
// or credential; it reads through the hypervisor the app already has. Each sample names its
// entity, so the health service skips the placement rules. No containers.
import {
  type ContainerSample,
  type HostSample,
  type HypervisorPort,
  type MetricsSourceCapabilities,
  type MetricsSourcePort,
  PortError,
} from "@infra-plane/core";

export interface HypervisorMetricsOptions {
  /** The source name from configuration. */
  readonly name: string;
  readonly hypervisor: HypervisorPort;
}

export const createHypervisorMetricsSource = (
  opts: HypervisorMetricsOptions,
): MetricsSourcePort => {
  const capabilities: MetricsSourceCapabilities = { containers: false };
  return {
    name: opts.name,
    kind: "hypervisor",
    capabilities: () => capabilities,

    async listHosts(deadline: Date): Promise<HostSample[]> {
      const read = opts.hypervisor.currentLoad;
      if (opts.hypervisor.capabilities().load !== true || read === undefined) {
        throw new PortError("Unsupported", "the hypervisor does not report load");
      }
      const samples = await read.call(opts.hypervisor, deadline);
      return samples.map((s) => ({
        id: s.entity,
        entity: s.entity,
        name: s.name,
        status: s.status,
        cpuPct: s.cpuPct,
        memPct: s.memPct,
        diskPct: s.diskPct,
        at: s.at,
      }));
    },

    async listContainers(): Promise<ContainerSample[]> {
      throw new PortError("Unsupported", "the hypervisor source does not report containers");
    },
  };
};
