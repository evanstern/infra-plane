// Contract suite for SourceOfTruthPort (ADR-0120, spec 129).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PortError, type PortErrorCode, type SourceOfTruthPort } from "../../src/index.js";

export interface SourceOfTruthHarness {
  readonly port: SourceOfTruthPort;
  /** A device the inventory holds. */
  readonly device?: { readonly name: string; readonly mac?: string; readonly ip?: string };
  unreachable?(): SourceOfTruthPort;
  forbidden?(): SourceOfTruthPort;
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

export const sourceOfTruthContract = (
  name: string,
  setup: () => Promise<SourceOfTruthHarness>,
): void => {
  describe(`SourceOfTruthPort contract: ${name}`, () => {
    let h: SourceOfTruthHarness;
    beforeAll(async () => {
      h = await setup();
    });
    afterAll(async () => {
      await h.cleanup();
    });

    it("1. names the instance and the kind", () => {
      expect(h.port.instance.length).toBeGreaterThan(0);
      expect(h.port.instance).not.toContain("/");
      expect(h.port.kind.length).toBeGreaterThan(0);
    });

    it("2. imports devices with lower-case colon MACs, bare IPs and unique refs", async () => {
      const inv = await h.port.importInventory(future(5000));
      const refs = inv.devices.map((d) => d.ref);
      expect(new Set(refs).size).toBe(refs.length);
      for (const d of inv.devices) {
        expect(d.name.length).toBeGreaterThan(0);
        for (const m of d.macs) expect(m).toMatch(/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/);
        for (const ip of d.ips) expect(ip).not.toContain("/");
      }
      for (const p of inv.prefixes) expect(p.cidr).toContain("/");
      const f = h.device;
      if (!f) return;
      const found = inv.devices.find((d) => d.name === f.name);
      expect(found, "the device fixture is listed").toBeDefined();
      if (f.mac) expect(found?.macs).toContain(f.mac);
      if (f.ip) expect(found?.ips).toContain(f.ip);
    });

    it("3. throws Unreachable for a deadline already past", async () => {
      await expectPortError(h.port.importInventory(new Date(Date.now() - 1000)), "Unreachable");
    });

    it("4. throws Unreachable when the source cannot be reached", async (ctx) => {
      if (!h.unreachable) return ctx.skip();
      await expectPortError(h.unreachable().importInventory(future(2000)), "Unreachable");
    });

    it("5. throws Forbidden when the credential is refused", async (ctx) => {
      if (!h.forbidden) return ctx.skip();
      await expectPortError(h.forbidden().importInventory(future(2000)), "Forbidden");
    });

    it("6. has no write method", () => {
      const keys = Object.keys(h.port);
      expect(keys.filter((k) => /^(put|write|create|update|delete|push)/.test(k))).toEqual([]);
    });
  });
};
