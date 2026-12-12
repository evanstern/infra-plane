// Contract suite for StoragePort (ADR-0032, spec 060). A case whose fixture the harness omits is
// skipped; so is one whose capability the adapter does not declare.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  PortError,
  type PortErrorCode,
  type ShareProtocol,
  type StoragePort,
  type VolumeStatus,
} from "../../src/index.js";

export interface StorageFixtures {
  /** A volume the appliance reports; `status` is what the port must say. */
  readonly volume: { readonly id: string; readonly name: string; readonly status: VolumeStatus };
  /** Another volume in a worse state, to prove status is carried per volume. */
  readonly degradedVolume?: {
    readonly id: string;
    readonly name: string;
    readonly status: VolumeStatus;
  };
  /** A volume with history, when the port declares `history`; defaults to `volume`. */
  readonly historyVolumeId?: string;
  /** A share the appliance serves. */
  readonly share: {
    readonly name: string;
    readonly volumeId: string | null;
    readonly protocols?: readonly ShareProtocol[];
    /** Expected quota; null expects null. Skipped when omitted. */
    readonly quotaBytes?: number | null;
  };
}

export interface StorageHarness {
  readonly port: StoragePort;
  readonly fixtures: StorageFixtures;
  /** A port of the same kind whose appliance cannot be reached. */
  unreachable?(): StoragePort;
  /** A port of the same kind whose credential the appliance refuses. */
  forbidden?(): StoragePort;
  cleanup(): Promise<void>;
}

const future = (ms: number) => new Date(Date.now() + ms);
const STATUSES: readonly VolumeStatus[] = ["normal", "degraded", "crashed", "unknown"];
const PROTOCOLS: readonly ShareProtocol[] = ["nfs", "smb", "other"];

const expectPortError = async (p: Promise<unknown>, code: PortErrorCode): Promise<void> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PortError);
  expect((err as PortError).code).toBe(code);
};

const bytes = (v: number | null): void => {
  if (v === null) return;
  expect(Number.isFinite(v)).toBe(true);
  expect(v).toBeGreaterThanOrEqual(0);
};

export const storageContract = (name: string, setup: () => Promise<StorageHarness>): void => {
  describe(`StoragePort contract: ${name}`, () => {
    let h: StorageHarness;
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
    });

    it("2. declares its capabilities", () => {
      const caps = h.port.capabilities();
      expect(typeof caps.volumes).toBe("boolean");
      expect(typeof caps.shares).toBe("boolean");
      expect(typeof caps.quotas).toBe("boolean");
    });

    it("3. lists a volume with id, name, status and sizes", async (ctx) => {
      if (!h.port.capabilities().volumes) return ctx.skip();
      const f = h.fixtures.volume;
      const found = (await h.port.listVolumes(future(5000))).find((v) => v.id === f.id);
      expect(found, "the volume fixture is listed").toBeDefined();
      expect(found?.name).toBe(f.name);
      expect(found?.status).toBe(f.status);
      bytes(found?.totalBytes ?? null);
      bytes(found?.usedBytes ?? null);
      if (found?.totalBytes != null && found.usedBytes != null) {
        expect(found.usedBytes).toBeLessThanOrEqual(found.totalBytes);
      }
      expect(found?.at).toBeInstanceOf(Date);
    });

    it("4. carries the status of each volume, from the closed set", async (ctx) => {
      if (!h.port.capabilities().volumes) return ctx.skip();
      for (const v of await h.port.listVolumes(future(5000))) {
        expect(STATUSES).toContain(v.status);
      }
      const d = h.fixtures.degradedVolume;
      if (!d) return;
      const found = (await h.port.listVolumes(future(5000))).find((v) => v.id === d.id);
      expect(found?.status).toBe(d.status);
    });

    it("5. lists each volume id once", async (ctx) => {
      if (!h.port.capabilities().volumes) return ctx.skip();
      const ids = (await h.port.listVolumes(future(5000))).map((v) => v.id);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it("6. lists a share with its volume, protocols and use", async (ctx) => {
      if (!h.port.capabilities().shares) return ctx.skip();
      const f = h.fixtures.share;
      const found = (await h.port.listShares(future(5000))).find((s) => s.name === f.name);
      expect(found, "the share fixture is listed").toBeDefined();
      expect(found?.volumeId).toBe(f.volumeId);
      if (f.protocols)
        expect([...(found?.protocols ?? [])].sort()).toEqual([...f.protocols].sort());
      for (const p of found?.protocols ?? []) expect(PROTOCOLS).toContain(p);
      bytes(found?.usedBytes ?? null);
      expect(found?.at).toBeInstanceOf(Date);
    });

    it("7. lists each share name once", async (ctx) => {
      if (!h.port.capabilities().shares) return ctx.skip();
      const names = (await h.port.listShares(future(5000))).map((s) => s.name);
      expect(new Set(names).size).toBe(names.length);
    });

    it("8. gives a quota when declared and null otherwise", async (ctx) => {
      if (!h.port.capabilities().shares) return ctx.skip();
      const shares = await h.port.listShares(future(5000));
      if (!h.port.capabilities().quotas) {
        for (const s of shares) expect(s.quotaBytes).toBeNull();
        return;
      }
      for (const s of shares) bytes(s.quotaBytes);
      const f = h.fixtures.share;
      if (f.quotaBytes === undefined) return;
      expect(shares.find((s) => s.name === f.name)?.quotaBytes).toBe(f.quotaBytes);
    });

    it("9. refers only to volumes it lists", async (ctx) => {
      const caps = h.port.capabilities();
      if (!caps.volumes || !caps.shares) return ctx.skip();
      const ids = new Set((await h.port.listVolumes(future(5000))).map((v) => v.id));
      for (const s of await h.port.listShares(future(5000))) {
        if (s.volumeId !== null) expect(ids.has(s.volumeId)).toBe(true);
      }
    });

    it("10. throws Unsupported for a read the capabilities do not declare", async () => {
      const caps = h.port.capabilities();
      if (!caps.volumes) await expectPortError(h.port.listVolumes(future(5000)), "Unsupported");
      if (!caps.shares) await expectPortError(h.port.listShares(future(5000)), "Unsupported");
    });

    it("11. throws Unreachable for a deadline already past", async () => {
      const caps = h.port.capabilities();
      const past = new Date(Date.now() - 1000);
      if (caps.volumes) await expectPortError(h.port.listVolumes(past), "Unreachable");
      if (caps.shares) await expectPortError(h.port.listShares(past), "Unreachable");
    });

    it("12. maps an unreachable appliance to Unreachable", async (ctx) => {
      const make = h.unreachable;
      if (!make) return ctx.skip();
      const dead = make();
      const caps = dead.capabilities();
      if (caps.volumes) await expectPortError(dead.listVolumes(future(3000)), "Unreachable");
      if (caps.shares) await expectPortError(dead.listShares(future(3000)), "Unreachable");
    });

    it("13. maps a refused credential to Forbidden", async (ctx) => {
      const make = h.forbidden;
      if (!make) return ctx.skip();
      const bad = make();
      const caps = bad.capabilities();
      if (caps.volumes) await expectPortError(bad.listVolumes(future(3000)), "Forbidden");
      if (caps.shares) await expectPortError(bad.listShares(future(3000)), "Forbidden");
    });

    it("14. serves volume history when it declares the capability", async (ctx) => {
      const caps = h.port.capabilities();
      if (!caps.history) return ctx.skip();
      expect(typeof h.port.volumeHistory).toBe("function");
      const id = h.fixtures.historyVolumeId ?? h.fixtures.volume.id;
      const points = (await h.port.volumeHistory?.(id, 30, future(5000))) ?? [];
      expect(points.length).toBeGreaterThan(0);
      let last = Number.NEGATIVE_INFINITY;
      for (const p of points) {
        expect(p.at).toBeInstanceOf(Date);
        expect(p.at.getTime()).toBeGreaterThanOrEqual(last);
        last = p.at.getTime();
        bytes(p.usedBytes);
        bytes(p.totalBytes);
      }
    });

    it("15. refuses a history read past its deadline, and none without the capability", async () => {
      const caps = h.port.capabilities();
      const id = h.fixtures.historyVolumeId ?? h.fixtures.volume.id;
      if (caps.history) {
        const past = new Date(Date.now() - 1000);
        await expectPortError(
          h.port.volumeHistory?.(id, 30, past) as Promise<unknown>,
          "Unreachable",
        );
        return;
      }
      if (h.port.volumeHistory) {
        await expectPortError(h.port.volumeHistory(id, 30, future(5000)), "Unsupported");
      }
    });
  });
};
