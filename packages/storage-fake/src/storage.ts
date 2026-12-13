// In-memory storage port (ADR-0032): serves the contract suite, the tests of the layers above and
// the demo stack. Control methods change it out of band, like an incident would.
import {
  PortError,
  type ShareProtocol,
  type StorageAccessMode,
  type StorageCapabilities,
  type StorageHistoryPoint,
  type StoragePort,
  type StorageShare,
  type StorageVolume,
  type VolumeStatus,
} from "@infra-plane/core";

export interface FakeVolumeSeed {
  readonly id: string;
  readonly name: string;
  readonly status?: VolumeStatus;
  readonly totalBytes: number | null;
  readonly usedBytes: number | null;
}

export interface FakeShareSeed {
  readonly name: string;
  readonly volumeId: string | null;
  readonly protocols?: readonly ShareProtocol[];
  readonly usedBytes: number | null;
  readonly quotaBytes?: number | null;
  /** The share exists but the read account cannot see it: `listShares` leaves it out. */
  readonly hidden?: boolean;
}

export interface FakeStorageSeed {
  /** The instance name from configuration; no `/`. */
  readonly instance: string;
  readonly kind?: string;
  readonly volumes: readonly FakeVolumeSeed[];
  readonly shares: readonly FakeShareSeed[];
  readonly clock?: () => Date;
  /** The access mode the fake reports. Default `admin`. */
  readonly accessMode?: StorageAccessMode;
  /** The read account's name the fake reports. Default `infra-plane-ro`. */
  readonly account?: string;
  /** Serve a deterministic capacity history (spec 108). Default on. */
  readonly history?: boolean;
}

export interface FakeStorage extends StoragePort {
  setVolumeStatus(id: string, status: VolumeStatus): void;
  setVolumeUse(id: string, usedBytes: number | null): void;
  setShareUse(name: string, usedBytes: number | null): void;
  setShareQuota(name: string, quotaBytes: number | null): void;
  /** While on, every call throws Unreachable. */
  setUnreachable(on: boolean): void;
  /** While on, every call throws Forbidden. */
  setForbidden(on: boolean): void;
  dropCapability(capability: keyof StorageCapabilities): void;
  /** Puts the fake in either mode: `fileStation` is a plain reader (no quotas, readable shares only). */
  setAccessMode(mode: StorageAccessMode): void;
  /** Hides a share from the read account (or grants it again), as a permission change would. */
  setShareHidden(name: string, hidden: boolean): void;
  /** How many times `refresh` ran: a re-scan forgets the adapter's session. */
  readonly refreshes: number;
}

/** Six-hourly points ending at `now`; use grew a steady 0.2% of the total a day (spec 108 R6). */
const historySeries = (
  usedBytes: number,
  totalBytes: number,
  days: number,
  now: Date,
): StorageHistoryPoint[] => {
  const STEP_MS = 6 * 3_600_000;
  const perDay = totalBytes * 0.002;
  const count = Math.floor((days * 86_400_000) / STEP_MS);
  const out: StorageHistoryPoint[] = [];
  for (let i = count; i >= 0; i--) {
    const ageDays = (i * STEP_MS) / 86_400_000;
    out.push({
      at: new Date(now.getTime() - i * STEP_MS),
      usedBytes: Math.max(0, Math.round(usedBytes - perDay * ageDays)),
      totalBytes,
    });
  }
  return out;
};

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

export const createFakeStorage = (seed: FakeStorageSeed): FakeStorage => {
  if (seed.instance === "" || seed.instance.includes("/"))
    throw new PortError("Invalid", "a storage instance name is not empty and has no slash");
  const clock = seed.clock ?? (() => new Date());
  const caps: Mutable<StorageCapabilities> = {
    volumes: true,
    shares: true,
    quotas: true,
    history: seed.history ?? true,
  };
  let unreachable = false;
  let forbidden = false;
  let mode: StorageAccessMode = seed.accessMode ?? "admin";
  let refreshes = 0;
  const volumes = new Map<string, Mutable<FakeVolumeSeed>>();
  for (const v of seed.volumes) volumes.set(v.id, { ...v });
  const shares = new Map<string, Mutable<FakeShareSeed>>();
  for (const s of seed.shares) shares.set(s.name, { ...s });

  const volume = (id: string) => {
    const v = volumes.get(id);
    if (!v) throw new PortError("Invalid", `no volume ${id} in ${seed.instance}`);
    return v;
  };
  const share = (name: string) => {
    const s = shares.get(name);
    if (!s) throw new PortError("Invalid", `no share ${name} in ${seed.instance}`);
    return s;
  };
  const gate = (deadline: Date): void => {
    if (unreachable) throw new PortError("Unreachable", `${seed.instance} cannot be reached`);
    if (forbidden) throw new PortError("Forbidden", `${seed.instance} refused the credential`);
    if (deadline.getTime() <= clock().getTime())
      throw new PortError("Unreachable", `${seed.instance} read past its deadline`);
  };

  return {
    instance: seed.instance,
    kind: seed.kind ?? "fake",
    capabilities: () => ({ ...caps, quotas: caps.quotas && mode === "admin" }),
    accessMode: () => mode,
    account: () => seed.account ?? "infra-plane-ro",
    async refresh() {
      refreshes += 1;
    },
    get refreshes() {
      return refreshes;
    },
    permissionFix: (name) =>
      `On the NAS, give ${seed.account ?? "infra-plane-ro"} Read only on the shared folder ${name} ` +
      "(demo wording; a real adapter words the steps for its own screens), then press Re-scan.",
    async listVolumes(deadline) {
      gate(deadline);
      if (!caps.volumes)
        throw new PortError("Unsupported", `${seed.instance} does not report volumes`);
      const at = clock();
      return [...volumes.values()].map(
        (v): StorageVolume => ({
          id: v.id,
          name: v.name,
          status: v.status ?? "normal",
          totalBytes: v.totalBytes,
          usedBytes: v.usedBytes,
          at,
        }),
      );
    },
    async volumeHistory(id, days, deadline) {
      gate(deadline);
      if (!caps.history)
        throw new PortError("Unsupported", `${seed.instance} does not report history`);
      const v = volume(id);
      if (v.usedBytes === null || v.totalBytes === null) return [];
      return historySeries(v.usedBytes, v.totalBytes, days, clock());
    },
    async listShares(deadline) {
      gate(deadline);
      if (!caps.shares)
        throw new PortError("Unsupported", `${seed.instance} does not report shares`);
      const at = clock();
      return [...shares.values()]
        .filter((s) => s.hidden !== true)
        .map(
          (s): StorageShare => ({
            name: s.name,
            volumeId: s.volumeId,
            protocols: [...(s.protocols ?? ["nfs"])],
            usedBytes: s.usedBytes,
            quotaBytes: caps.quotas && mode === "admin" ? (s.quotaBytes ?? null) : null,
            at,
          }),
        );
    },
    setVolumeStatus(id, status) {
      volume(id).status = status;
    },
    setVolumeUse(id, usedBytes) {
      volume(id).usedBytes = usedBytes;
    },
    setShareUse(name, usedBytes) {
      share(name).usedBytes = usedBytes;
    },
    setShareQuota(name, quotaBytes) {
      share(name).quotaBytes = quotaBytes;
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
    setAccessMode(next) {
      mode = next;
    },
    setShareHidden(name, hidden) {
      share(name).hidden = hidden;
    },
  };
};
