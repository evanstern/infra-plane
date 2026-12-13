// The fake discovery instance and the fake source of truth (spec 129): they serve the tests and the
// demo. A fake device is a MAC, an address and optional hostname, vendor and open ports. The demo
// control port changes them out of band (see control.ts).
import {
  cidrWithin,
  type DiscoveryPort,
  inCidr,
  normalizeMac,
  PortError,
  type ScanProbeKind,
  type Sighting,
  type SotInventory,
  type SourceOfTruthPort,
} from "@infra-plane/core";

export interface FakeDevice {
  readonly mac: string;
  readonly ip: string;
  readonly hostname?: string | null;
  readonly vendor?: string | null;
  /** Open ports; absent: passive reads carry none. */
  readonly ports?: readonly number[];
  /** Seen only by a scan, never by a passive read. */
  readonly scanOnly?: boolean;
}

export interface FakeDiscoveryOptions {
  readonly instance?: string;
  readonly clock?: () => Date;
  readonly devices: readonly FakeDevice[];
  /** The subnets a scan accepts; absent: the fake does not scan. */
  readonly allow?: readonly string[];
}

export interface FakeDiscovery extends DiscoveryPort {
  setPorts(mac: string, ports: readonly number[]): boolean;
  add(device: FakeDevice): void;
  setUnreachable(on: boolean): void;
  devices(): readonly FakeDevice[];
}

const portsOf = (d: FakeDevice): { ports?: number[] } =>
  d.ports === undefined ? {} : { ports: [...new Set(d.ports)].sort((a, b) => a - b) };

export const createFakeDiscovery = (opts: FakeDiscoveryOptions): FakeDiscovery => {
  const clock = opts.clock ?? (() => new Date());
  const instance = opts.instance ?? "fake";
  let devices = [...opts.devices];
  let unreachable = false;
  const sightingOf = (d: FakeDevice): Sighting => ({
    mac: normalizeMac(d.mac),
    ip: d.ip,
    hostname: d.hostname ?? null,
    vendor: d.vendor ?? null,
    ...portsOf(d),
    seenAt: clock(),
    source: instance,
  });
  const guard = (deadline: Date): void => {
    if (deadline.getTime() <= Date.now()) throw new PortError("Unreachable", "the deadline passed");
    if (unreachable) throw new PortError("Unreachable", "the fake discovery source is unreachable");
  };
  return {
    instance,
    kind: "fake",
    known: false,
    capabilities: () => ({ passive: true, scan: opts.allow !== undefined }),
    async observe(deadline) {
      guard(deadline);
      return devices.filter((d) => d.scanOnly !== true).map(sightingOf);
    },
    async scan(subnet: string, _probes: readonly ScanProbeKind[], deadline: Date) {
      if (opts.allow === undefined) throw new PortError("Unsupported", "this fake does not scan");
      guard(deadline);
      if (!opts.allow.some((a) => cidrWithin(subnet, a))) {
        throw new PortError("Forbidden", "that subnet is not on the scan allow list");
      }
      return devices.filter((d) => inCidr(d.ip, subnet)).map(sightingOf);
    },
    setPorts(mac, ports) {
      const want = normalizeMac(mac);
      let hit = false;
      devices = devices.map((d) => {
        if (normalizeMac(d.mac) !== want) return d;
        hit = true;
        return { ...d, ports: [...ports] };
      });
      return hit;
    },
    add(device) {
      devices = [...devices.filter((d) => d.mac !== device.mac), device];
    },
    setUnreachable(on) {
      unreachable = on;
    },
    devices: () => devices,
  };
};

export interface FakeSotOptions {
  readonly instance?: string;
  readonly inventory: SotInventory;
}

export interface FakeSourceOfTruth extends SourceOfTruthPort {
  setUnreachable(on: boolean): void;
  setInventory(inv: SotInventory): void;
}

export const createFakeSourceOfTruth = (opts: FakeSotOptions): FakeSourceOfTruth => {
  let inventory = opts.inventory;
  let unreachable = false;
  return {
    instance: opts.instance ?? "fake-sot",
    kind: "fake",
    async importInventory(deadline) {
      if (deadline.getTime() <= Date.now())
        throw new PortError("Unreachable", "the deadline passed");
      if (unreachable)
        throw new PortError("Unreachable", "the fake source of truth is unreachable");
      return inventory;
    },
    setUnreachable(on) {
      unreachable = on;
    },
    setInventory(inv) {
      inventory = inv;
    },
  };
};
