// Contract suite for HostHousekeepingPort (ADR-0093, spec 110). A case whose fixture the harness
// omits is skipped; so is one whose capability the adapter does not declare.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type DiskKind,
  type HostHousekeepingPort,
  PortError,
  type PortErrorCode,
  type SmartState,
} from "../../src/index.js";

export interface HousekeepingFixtures {
  /** A node the host reports. */
  readonly node: string;
  /** A node name the host does not know. */
  readonly missingNode: string;
  /** A package the node has pending; `security` is what the port must say. */
  readonly update?: { readonly name: string; readonly security: boolean };
  /** A disk the node has; `smart` and `wearoutPct` are what the port must say. */
  readonly disk?: {
    readonly device: string;
    readonly smart: SmartState;
    readonly wearoutPct: number | null;
  };
  /** The firewall switches the node reports. */
  readonly firewall?: { readonly cluster: boolean | null; readonly node: boolean | null };
}

export interface HousekeepingHarness {
  readonly port: HostHousekeepingPort;
  readonly fixtures: HousekeepingFixtures;
  /** A port of the same kind whose host cannot be reached. */
  unreachable?(): HostHousekeepingPort;
  /** A port of the same kind whose credential the host refuses. */
  forbidden?(): HostHousekeepingPort;
  /** Waits for a refresh task to finish and returns its final status. */
  settle?(port: HostHousekeepingPort, task: string): Promise<"ok" | "failed">;
  cleanup(): Promise<void>;
}

const future = (ms: number) => new Date(Date.now() + ms);
const SMART: readonly SmartState[] = ["passed", "failed", "unknown"];
const KINDS: readonly DiskKind[] = ["ssd", "nvme", "hdd", "usb", "unknown"];

const expectPortError = async (p: Promise<unknown>, code: PortErrorCode): Promise<void> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PortError);
  expect((err as PortError).code).toBe(code);
};

export const hostHousekeepingContract = (
  name: string,
  setup: () => Promise<HousekeepingHarness>,
): void => {
  describe(`HostHousekeepingPort contract: ${name}`, () => {
    let h: HousekeepingHarness;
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
      const c = h.port.capabilities();
      for (const v of [c.updates, c.disks, c.firewall, c.refreshUpdates]) {
        expect(typeof v).toBe("boolean");
      }
    });

    it("3. lists the node fixture once", async () => {
      const nodes = await h.port.listNodes(future(5000));
      expect(nodes).toContain(h.fixtures.node);
      expect(new Set(nodes).size).toBe(nodes.length);
    });

    it("4. lists pending updates with name, versions and the security flag", async (ctx) => {
      if (!h.port.capabilities().updates) return ctx.skip();
      const res = await h.port.pendingUpdates(h.fixtures.node, future(5000));
      expect(res.at).toBeInstanceOf(Date);
      const names = res.packages.map((p) => p.name);
      expect(new Set(names).size).toBe(names.length);
      for (const p of res.packages) {
        expect(p.name.length).toBeGreaterThan(0);
        expect(p.newVersion.length).toBeGreaterThan(0);
        expect(typeof p.security).toBe("boolean");
      }
      const f = h.fixtures.update;
      if (!f) return;
      const found = res.packages.find((p) => p.name === f.name);
      expect(found, "the update fixture is listed").toBeDefined();
      expect(found?.security).toBe(f.security);
    });

    it("5. lists a disk with a closed-set SMART state and a wearout in 0..100", async (ctx) => {
      if (!h.port.capabilities().disks) return ctx.skip();
      const disks = await h.port.disks(h.fixtures.node, future(5000));
      const devices = disks.map((d) => d.device);
      expect(new Set(devices).size).toBe(devices.length);
      for (const d of disks) {
        expect(SMART).toContain(d.smart);
        expect(KINDS).toContain(d.kind);
        expect(d.at).toBeInstanceOf(Date);
        if (d.wearoutPct !== null) {
          expect(d.wearoutPct).toBeGreaterThanOrEqual(0);
          expect(d.wearoutPct).toBeLessThanOrEqual(100);
        }
        if (d.sizeBytes !== null) expect(d.sizeBytes).toBeGreaterThanOrEqual(0);
      }
      const f = h.fixtures.disk;
      if (!f) return;
      const found = disks.find((d) => d.device === f.device);
      expect(found, "the disk fixture is listed").toBeDefined();
      expect(found?.smart).toBe(f.smart);
      expect(found?.wearoutPct).toBe(f.wearoutPct);
    });

    it("6. reports the firewall switches", async (ctx) => {
      if (!h.port.capabilities().firewall) return ctx.skip();
      const fw = await h.port.firewall(h.fixtures.node, future(5000));
      expect(fw.at).toBeInstanceOf(Date);
      for (const v of [fw.cluster, fw.node]) expect([true, false, null]).toContain(v);
      const f = h.fixtures.firewall;
      if (!f) return;
      expect(fw.cluster).toBe(f.cluster);
      expect(fw.node).toBe(f.node);
    });

    it("7. throws NotFound for a node the host does not know", async () => {
      const c = h.port.capabilities();
      const n = h.fixtures.missingNode;
      if (c.updates) await expectPortError(h.port.pendingUpdates(n, future(5000)), "NotFound");
      if (c.disks) await expectPortError(h.port.disks(n, future(5000)), "NotFound");
      if (c.firewall) await expectPortError(h.port.firewall(n, future(5000)), "NotFound");
    });

    it("8. throws Unsupported for a read the capabilities do not declare", async () => {
      const c = h.port.capabilities();
      const n = h.fixtures.node;
      if (!c.updates) await expectPortError(h.port.pendingUpdates(n, future(5000)), "Unsupported");
      if (!c.disks) await expectPortError(h.port.disks(n, future(5000)), "Unsupported");
      if (!c.firewall) await expectPortError(h.port.firewall(n, future(5000)), "Unsupported");
      if (!c.refreshUpdates) await expectPortError(h.port.refreshUpdates(n), "Unsupported");
    });

    it("9. throws Unreachable for a deadline already past", async () => {
      const c = h.port.capabilities();
      const past = new Date(Date.now() - 1000);
      const n = h.fixtures.node;
      await expectPortError(h.port.listNodes(past), "Unreachable");
      if (c.updates) await expectPortError(h.port.pendingUpdates(n, past), "Unreachable");
      if (c.disks) await expectPortError(h.port.disks(n, past), "Unreachable");
      if (c.firewall) await expectPortError(h.port.firewall(n, past), "Unreachable");
    });

    it("10. maps an unreachable host to Unreachable", async (ctx) => {
      const make = h.unreachable;
      if (!make) return ctx.skip();
      await expectPortError(make().listNodes(future(3000)), "Unreachable");
    });

    it("11. maps a refused credential to Forbidden", async (ctx) => {
      const make = h.forbidden;
      if (!make) return ctx.skip();
      await expectPortError(make().listNodes(future(3000)), "Forbidden");
    });

    it("12. refresh returns a task that finishes ok", async (ctx) => {
      if (!h.port.capabilities().refreshUpdates || !h.settle) return ctx.skip();
      const task = await h.port.refreshUpdates(h.fixtures.node);
      expect(task.length).toBeGreaterThan(0);
      expect(await h.settle(h.port, task)).toBe("ok");
    });

    it("13. refresh of an unknown node throws NotFound", async (ctx) => {
      if (!h.port.capabilities().refreshUpdates) return ctx.skip();
      await expectPortError(h.port.refreshUpdates(h.fixtures.missingNode), "NotFound");
    });
  });
};
