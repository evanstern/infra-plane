// In-test storage and mount-probe ports: mutable data, scriptable failures. Core tests cannot
// import an adapter package, so the storage service and its gate family run against these.
import { PortError, type PortErrorCode } from "../../src/ports/errors.js";
import type {
  MountProbeCapabilities,
  MountProbePort,
  MountRequest,
  MountState,
  ProbedMount,
} from "../../src/ports/mount-probe.js";
import type {
  StorageCapabilities,
  StorageHistoryPoint,
  StoragePort,
  StorageShare,
  StorageVolume,
} from "../../src/ports/storage.js";

export interface StubStorage extends StoragePort {
  volumes: StorageVolume[];
  shares: StorageShare[];
  failWith: PortErrorCode | null;
  caps: StorageCapabilities;
  reads: number;
  /** What `volumeHistory` answers (when `caps.history`), and how often it was asked. */
  history: StorageHistoryPoint[];
  historyReads: number;
}

export const createStubStorage = (
  instance: string,
  data: { volumes?: StorageVolume[]; shares?: StorageShare[] } = {},
): StubStorage => {
  const s: StubStorage = {
    instance,
    kind: "stub",
    volumes: data.volumes ?? [],
    shares: data.shares ?? [],
    failWith: null,
    caps: { volumes: true, shares: true, quotas: true },
    reads: 0,
    history: [],
    historyReads: 0,
    capabilities: () => s.caps,
    listVolumes: async () => {
      s.reads += 1;
      if (s.failWith) throw new PortError(s.failWith, "stub failure password=hunter2");
      return s.volumes.map((v) => ({ ...v }));
    },
    volumeHistory: async () => {
      s.historyReads += 1;
      if (!s.caps.history) throw new PortError("Unsupported", "stub has no history");
      return s.history.map((p) => ({ ...p }));
    },
    listShares: async () => {
      if (s.failWith) throw new PortError(s.failWith, "stub failure password=hunter2");
      return s.shares.map((v) => ({ ...v }));
    },
  };
  return s;
};

export interface StubMountProbe extends MountProbePort {
  /** State by `host|mountPoint`; a missing entry probes `ok`. */
  states: Map<string, MountState>;
  failWith: PortErrorCode | null;
  canRemount: boolean;
  remounts: { host: string; mountPoint: string }[];
  remountFails: boolean;
  /** When set, a remount throws a PortError with this code. */
  remountError: PortErrorCode | null;
  /** The probed source by `host|mountPoint`; a missing entry reads a fixed source. */
  sources: Map<string, string>;
  /** A remount sets the state to this one (unless it fails). */
  healsTo: MountState;
  probes: number;
  clock: () => Date;
}

export const createStubMountProbe = (name: string, clock: () => Date): StubMountProbe => {
  const p: StubMountProbe = {
    name,
    kind: "stub",
    states: new Map(),
    failWith: null,
    canRemount: true,
    remounts: [],
    remountFails: false,
    remountError: null,
    sources: new Map(),
    healsTo: "ok",
    probes: 0,
    clock,
    capabilities: (): MountProbeCapabilities => ({ remount: p.canRemount }),
    probe: async (host: string, mounts: readonly MountRequest[]): Promise<ProbedMount[]> => {
      p.probes += 1;
      if (p.failWith) throw new PortError(p.failWith, "stub failure token=abc123");
      return mounts.map((m) => ({
        mountPoint: m.mountPoint,
        source: p.sources.get(`${host}|${m.mountPoint}`) ?? "nas.example.internal:/volume1/x",
        fstype: "nfs4",
        state: p.states.get(`${host}|${m.mountPoint}`) ?? "ok",
        latencyMs: 4,
        at: p.clock(),
      }));
    },
    remount: async (host: string, mountPoint: string) => {
      if (!p.canRemount) throw new PortError("Unsupported", "no remount");
      p.remounts.push({ host, mountPoint });
      if (p.remountError) throw new PortError(p.remountError, "remount failed password=hunter2");
      if (p.remountFails) throw new PortError("Invalid", "remount refused password=hunter2");
      p.states.set(`${host}|${mountPoint}`, p.healsTo);
    },
  };
  return p;
};
