// Contract suite for DiscoveryPort (ADR-0120, spec 129). A case whose capability the adapter does not
// declare is skipped; so is one whose fixture the harness omits.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type DiscoveryPort, PortError, type PortErrorCode } from "../../src/index.js";

export interface DiscoveryHarness {
  readonly port: DiscoveryPort;
  /** A subnet a scan adapter accepts, and a probe set that works on it. */
  readonly scan?: { readonly subnet: string; readonly probes: readonly ("ping" | "tcp-top")[] };
  /** A subnet a scan adapter must refuse with Forbidden. */
  readonly refusedSubnet?: string;
  /** A MAC the observe fixture must contain. */
  readonly mac?: string;
  /** A port of the same kind whose source cannot be reached. */
  unreachable?(): DiscoveryPort;
  cleanup(): Promise<void>;
}

const future = (ms: number) => new Date(Date.now() + ms);

const expectPortError = async (p: Promise<unknown>, code: PortErrorCode): Promise<void> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PortError);
  expect((err as PortError).code).toBe(code);
};

export const discoveryContract = (name: string, setup: () => Promise<DiscoveryHarness>): void => {
  describe(`DiscoveryPort contract: ${name}`, () => {
    let h: DiscoveryHarness;
    beforeAll(async () => {
      h = await setup();
    });
    afterAll(async () => {
      await h.cleanup();
    });

    it("1. names the instance and the kind, with no slash in the instance", () => {
      expect(h.port.instance.length).toBeGreaterThan(0);
      expect(h.port.instance).not.toContain("/");
      expect(h.port.kind.length).toBeGreaterThan(0);
      expect(typeof h.port.known).toBe("boolean");
    });

    it("2. declares its capabilities", () => {
      const c = h.port.capabilities();
      expect(typeof c.passive).toBe("boolean");
      expect(typeof c.scan).toBe("boolean");
    });

    it("3. observes sightings with a MAC or an IP, lower-case colon MACs and sorted ports", async (ctx) => {
      if (!h.port.capabilities().passive) return ctx.skip();
      const sightings = await h.port.observe(future(5000));
      for (const s of sightings) {
        expect(s.mac !== null || s.ip !== null).toBe(true);
        if (s.mac !== null) expect(s.mac).toMatch(/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/);
        expect(s.seenAt).toBeInstanceOf(Date);
        expect(s.source).toBe(h.port.instance);
        if (s.ports) expect([...s.ports]).toEqual([...new Set(s.ports)].sort((a, b) => a - b));
      }
      if (h.mac) expect(sightings.map((s) => s.mac)).toContain(h.mac);
    });

    it("4. scans a subnet it accepts", async (ctx) => {
      if (!h.port.capabilities().scan || !h.scan) return ctx.skip();
      const sightings = await h.port.scan(h.scan.subnet, h.scan.probes, future(5000));
      for (const s of sightings) expect(s.mac !== null || s.ip !== null).toBe(true);
    });

    it("5. refuses a subnet outside its allow list with Forbidden", async (ctx) => {
      if (!h.port.capabilities().scan || !h.refusedSubnet) return ctx.skip();
      await expectPortError(h.port.scan(h.refusedSubnet, ["ping"], future(5000)), "Forbidden");
    });

    it("6. throws Unsupported for what it does not declare", async () => {
      const c = h.port.capabilities();
      if (!c.passive) await expectPortError(h.port.observe(future(5000)), "Unsupported");
      if (!c.scan)
        await expectPortError(h.port.scan("192.0.2.0/24", ["ping"], future(5000)), "Unsupported");
    });

    it("7. throws Unreachable for a deadline already past", async (ctx) => {
      if (!h.port.capabilities().passive) return ctx.skip();
      await expectPortError(h.port.observe(new Date(Date.now() - 1000)), "Unreachable");
    });

    it("8. throws only a PortError when the source cannot be reached", async (ctx) => {
      if (!h.unreachable) return ctx.skip();
      const port = h.unreachable();
      if (!port.capabilities().passive) return ctx.skip();
      const err = await port.observe(future(2000)).then(
        () => null,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(PortError);
    });
  });
};
