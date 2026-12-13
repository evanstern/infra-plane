// A controllable discovery port for the discovery service and gate tests (spec 129).
import type { DiscoveryPort, PortError, Sighting } from "../../src/index.js";

export interface StubDiscovery extends DiscoveryPort {
  /** What `observe` returns; edit between passes. */
  seen: Sighting[];
  /** What `scan` returns. */
  scanned: Sighting[];
  fail: PortError | null;
  scans: { subnet: string; probes: readonly string[] }[];
}

export const sighting = (over: Partial<Sighting> & { at: Date }): Sighting => ({
  mac: null,
  ip: null,
  hostname: null,
  vendor: null,
  seenAt: over.at,
  source: "stub",
  ...over,
});

export const stubDiscovery = (
  opts: { instance?: string; known?: boolean; scan?: boolean } = {},
): StubDiscovery => {
  const port: StubDiscovery = {
    instance: opts.instance ?? "stub",
    kind: "stub",
    known: opts.known ?? false,
    seen: [],
    scanned: [],
    fail: null,
    scans: [],
    capabilities: () => ({ passive: true, scan: opts.scan ?? false }),
    async observe() {
      if (port.fail) throw port.fail;
      return port.seen;
    },
    async scan(subnet, probes) {
      if (port.fail) throw port.fail;
      port.scans.push({ subnet, probes });
      return port.scanned;
    },
  };
  return port;
};
