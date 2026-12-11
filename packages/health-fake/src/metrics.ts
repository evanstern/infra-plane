// In-memory metrics source (ADR-0027): serves the contract suite, the tests of the layers above
// and the demo stack. Control methods change it out of band.
import {
  type ContainerSample,
  type HostSample,
  type HostStatus,
  type MetricsSourceCapabilities,
  type MetricsSourcePort,
  PortError,
} from "@infra-plane/core";

export interface FakeHostSeed {
  readonly id: string;
  readonly name: string;
  readonly status?: HostStatus;
  readonly cpuPct: number | null;
  readonly memPct: number | null;
  readonly diskPct: number | null;
}

export interface FakeContainerSeed {
  readonly host: string;
  readonly name: string;
  readonly cpuPct: number | null;
  readonly memBytes: number | null;
}

export interface FakeMetricsSourceSeed {
  /** The source name from configuration. */
  readonly name: string;
  readonly kind?: string;
  readonly hosts: readonly FakeHostSeed[];
  readonly containers?: readonly FakeContainerSeed[];
  readonly clock?: () => Date;
}

export interface FakeMetricsSource extends MetricsSourcePort {
  setDisk(hostId: string, pct: number | null): void;
  setCpu(hostId: string, pct: number | null): void;
  setMem(hostId: string, pct: number | null): void;
  setStatus(hostId: string, status: HostStatus): void;
  /** While on, every call throws Unreachable. */
  setUnreachable(on: boolean): void;
  /** While on, every call throws Forbidden. */
  setForbidden(on: boolean): void;
  dropCapability(capability: keyof MetricsSourceCapabilities): void;
}

export const createFakeMetricsSource = (seed: FakeMetricsSourceSeed): FakeMetricsSource => {
  const clock = seed.clock ?? (() => new Date());
  const caps: { -readonly [K in keyof MetricsSourceCapabilities]: boolean } = {
    containers: true,
  };
  let unreachable = false;
  let forbidden = false;
  const hosts = new Map<string, { -readonly [K in keyof FakeHostSeed]: FakeHostSeed[K] }>();
  for (const h of seed.hosts) hosts.set(h.id, { ...h });

  const find = (id: string) => {
    const h = hosts.get(id);
    if (!h) throw new PortError("Invalid", `no host ${id} in ${seed.name}`);
    return h;
  };
  const gate = (deadline: Date): void => {
    if (unreachable) throw new PortError("Unreachable", `${seed.name} cannot be reached`);
    if (forbidden) throw new PortError("Forbidden", `${seed.name} refused the credential`);
    if (deadline.getTime() <= clock().getTime())
      throw new PortError("Unreachable", `${seed.name} read past its deadline`);
  };

  return {
    name: seed.name,
    kind: seed.kind ?? "fake",
    capabilities: () => ({ ...caps }),
    async listHosts(deadline) {
      gate(deadline);
      const at = clock();
      return [...hosts.values()].map(
        (h): HostSample => ({
          id: h.id,
          name: h.name,
          status: h.status ?? "up",
          cpuPct: h.cpuPct,
          memPct: h.memPct,
          diskPct: h.diskPct,
          at,
        }),
      );
    },
    async listContainers(deadline) {
      gate(deadline);
      if (!caps.containers)
        throw new PortError("Unsupported", `${seed.name} does not report containers`);
      const at = clock();
      return (seed.containers ?? []).map((c): ContainerSample => ({ ...c, at }));
    },
    setDisk(id, pct) {
      find(id).diskPct = pct;
    },
    setCpu(id, pct) {
      find(id).cpuPct = pct;
    },
    setMem(id, pct) {
      find(id).memPct = pct;
    },
    setStatus(id, status) {
      find(id).status = status;
    },
    setUnreachable(on) {
      unreachable = on;
    },
    setForbidden(on) {
      forbidden = on;
    },
    dropCapability(capability) {
      caps[capability] = false;
    },
  };
};
