// In-test WorkloadRuntimePort stub: mutable workloads, scriptable failures. Core tests cannot
// import an adapter package, so the runtime inventory and gate tests run against this.
import { PortError, type PortErrorCode } from "../../src/ports/errors.js";
import type {
  RuntimeCapabilities,
  RuntimeLogLine,
  RuntimeNetwork,
  RuntimeVolume,
  Workload,
  WorkloadRuntimePort,
} from "../../src/ports/workload-runtime.js";

export const FULL_CAPS: RuntimeCapabilities = {
  stacks: true,
  volumes: true,
  networks: true,
  health: true,
  logs: true,
  logsFollow: true,
  restart: true,
  stop: true,
};

export const workload = (host: string, id: string, over: Partial<Workload> = {}): Workload => ({
  host,
  stack: "web",
  id,
  name: `name-${id}`,
  image: { ref: "registry.example.internal/app:1", digest: "sha256:aaa" },
  state: "running",
  health: null,
  startedAt: null,
  restartCount: 0,
  observedAt: new Date(0),
  ...over,
});

export interface StubRuntime extends WorkloadRuntimePort {
  workloads: Workload[];
  volumes: RuntimeVolume[];
  networks: RuntimeNetwork[];
  caps: RuntimeCapabilities;
  /** Every restart / stop call, in order. */
  readonly calls: { action: "restart" | "stop"; id: string; timeoutSec?: number }[];
  /** When set, every read and write throws this code. */
  failWith: PortErrorCode | null;
  /** When set, volumes / networks reads throw this code (reads only). */
  failVolumesWith: PortErrorCode | null;
  /** When set, restart and stop throw this code. */
  failActionWith: PortErrorCode | null;
  /** Reads that have happened (list calls). */
  listCalls: number;
}

export const createStubRuntime = (
  name = "docker-example-01",
  initial: Workload[] = [],
  caps: RuntimeCapabilities = FULL_CAPS,
): StubRuntime => {
  const rt: StubRuntime = {
    name,
    kind: "stub",
    workloads: initial,
    volumes: [],
    networks: [],
    caps,
    calls: [],
    failWith: null,
    failVolumesWith: null,
    failActionWith: null,
    listCalls: 0,
    capabilities: () => rt.caps,
    ping: async () => rt.failWith === null,
    listWorkloads: async () => {
      rt.listCalls += 1;
      if (rt.failWith) throw new PortError(rt.failWith, "stub failure token=abc123");
      return rt.workloads.map((w) => ({ ...w }));
    },
    listVolumes: async () => {
      if (rt.failWith) throw new PortError(rt.failWith, "stub failure");
      if (rt.failVolumesWith) throw new PortError(rt.failVolumesWith, "volumes failure");
      return rt.volumes.map((v) => ({ ...v }));
    },
    listNetworks: async () => {
      if (rt.failWith) throw new PortError(rt.failWith, "stub failure");
      if (rt.failVolumesWith) throw new PortError(rt.failVolumesWith, "networks failure");
      return rt.networks.map((n) => ({ ...n }));
    },
    getWorkload: async (id) => {
      if (rt.failWith) throw new PortError(rt.failWith, "stub failure");
      const w = rt.workloads.find((x) => x.id === id);
      return w ? { ...w } : null;
    },
    logs: async (): Promise<RuntimeLogLine[]> => [],
    followLogs: () => ({
      [Symbol.asyncIterator]: () => ({ next: async () => ({ done: true, value: undefined }) }),
    }),
    restart: async (id, o) => {
      if (rt.failWith) throw new PortError(rt.failWith, "stub failure");
      if (rt.failActionWith)
        throw new PortError(rt.failActionWith, "restart refused password=hunter2");
      rt.calls.push({
        action: "restart",
        id,
        ...(o?.timeoutSec ? { timeoutSec: o.timeoutSec } : {}),
      });
    },
    stop: async (id, o) => {
      if (rt.failWith) throw new PortError(rt.failWith, "stub failure");
      if (rt.failActionWith) throw new PortError(rt.failActionWith, "stop refused");
      rt.calls.push({ action: "stop", id, ...(o?.timeoutSec ? { timeoutSec: o.timeoutSec } : {}) });
      const w = rt.workloads.find((x) => x.id === id);
      if (w) rt.workloads = rt.workloads.map((x) => (x.id === id ? { ...x, state: "exited" } : x));
    },
  };
  return rt;
};
