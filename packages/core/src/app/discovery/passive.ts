// The passive discovery adapters that wrap ports the core already has (spec 129 R2): the hypervisor's
// guest NICs and the workload runtimes' container addresses. Their sightings are known by
// construction (they belong to a VM or a container); their value is mapping an IP seen elsewhere to a
// VM. They live in core because they hold no vendor code, only the neutral ports.

import { type DiscoveryPort, normalizeMac, type Sighting } from "../../ports/discovery.js";
import { PortError } from "../../ports/errors.js";
import type { HypervisorPort } from "../../ports/hypervisor.js";
import type { WorkloadRuntimePort } from "../../ports/workload-runtime.js";

const guard = (deadline: Date): void => {
  if (deadline.getTime() <= Date.now()) throw new PortError("Unreachable", "the deadline passed");
};

const noScan = (): never => {
  throw new PortError("Unsupported", "this adapter does not scan");
};

export const createHypervisorDiscovery = (opts: {
  readonly instance: string;
  readonly hypervisor: HypervisorPort;
  readonly clock?: () => Date;
}): DiscoveryPort => {
  const clock = opts.clock ?? (() => new Date());
  return {
    instance: opts.instance,
    kind: "hypervisor",
    known: true,
    capabilities: () => ({
      passive: opts.hypervisor.capabilities().guestNics === true,
      scan: false,
    }),
    async observe(deadline): Promise<Sighting[]> {
      guard(deadline);
      if (opts.hypervisor.capabilities().guestNics !== true || !opts.hypervisor.guestNics) {
        throw new PortError("Unsupported", "the hypervisor does not report guest NICs");
      }
      const nics = await opts.hypervisor.guestNics();
      const at = clock();
      const out: Sighting[] = [];
      for (const n of nics) {
        const mac = normalizeMac(n.mac);
        if (mac === null) continue;
        const ips = n.ips.length > 0 ? n.ips : [null];
        for (const ip of ips) {
          out.push({ mac, ip, hostname: null, vendor: null, seenAt: at, source: opts.instance });
        }
      }
      return out;
    },
    scan: async () => noScan(),
  };
};

export const createRuntimeDiscovery = (opts: {
  readonly instance: string;
  readonly runtimes: () => readonly WorkloadRuntimePort[];
  readonly clock?: () => Date;
}): DiscoveryPort => {
  const clock = opts.clock ?? (() => new Date());
  return {
    instance: opts.instance,
    kind: "runtime",
    known: true,
    capabilities: () => ({ passive: true, scan: false }),
    async observe(deadline): Promise<Sighting[]> {
      guard(deadline);
      const out: Sighting[] = [];
      const at = clock();
      for (const rt of opts.runtimes()) {
        if (!rt.addresses) continue;
        for (const a of await rt.addresses()) {
          const mac = normalizeMac(a.mac);
          if (mac === null && a.ip === null) continue;
          out.push({
            mac,
            ip: a.ip,
            hostname: null,
            vendor: null,
            seenAt: at,
            source: opts.instance,
          });
        }
      }
      return out;
    },
    scan: async () => noScan(),
  };
};
