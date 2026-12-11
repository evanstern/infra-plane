// Contract suite for MetricsSourcePort (ADR-0027, spec 045). A case whose fixture the harness omits
// is skipped.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type HostStatus,
  type MetricsSourcePort,
  PortError,
  type PortErrorCode,
} from "../../src/index.js";

export interface MetricsSourceFixtures {
  /** A host reporting up with cpu, memory and disk percentages. */
  readonly up: { readonly id: string; readonly name: string };
  /** A host the monitor reports as not up; `status` is what the port must say. */
  readonly notUp?: { readonly id: string; readonly name: string; readonly status: HostStatus };
  /** Only when `capabilities().containers`: a container the monitor knows. */
  readonly container?: { readonly host: string; readonly name: string };
}

export interface MetricsSourceHarness {
  readonly source: MetricsSourcePort;
  readonly fixtures: MetricsSourceFixtures;
  /** A source of the same kind whose monitor cannot be reached. */
  unreachable?(): MetricsSourcePort;
  /** A source of the same kind whose credential the monitor refuses. */
  forbidden?(): MetricsSourcePort;
  cleanup(): Promise<void>;
}

const future = (ms: number) => new Date(Date.now() + ms);
const STATUSES: readonly HostStatus[] = ["up", "down", "paused", "unknown"];

const expectPortError = async (p: Promise<unknown>, code: PortErrorCode): Promise<void> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PortError);
  expect((err as PortError).code).toBe(code);
};

const pct = (v: number | null): void => {
  if (v === null) return;
  expect(v).toBeGreaterThanOrEqual(0);
  expect(v).toBeLessThanOrEqual(100);
};

export const metricsSourceContract = (
  name: string,
  setup: () => Promise<MetricsSourceHarness>,
): void => {
  describe(`MetricsSourcePort contract: ${name}`, () => {
    let h: MetricsSourceHarness;
    beforeAll(async () => {
      h = await setup();
    });
    afterAll(async () => {
      await h.cleanup();
    });

    it("1. names the source and the kind and declares its capabilities", () => {
      expect(h.source.name.length).toBeGreaterThan(0);
      expect(h.source.kind.length).toBeGreaterThan(0);
      expect(typeof h.source.capabilities().containers).toBe("boolean");
    });

    it("2. lists a host with its id, name, status, percentages and read time", async () => {
      const f = h.fixtures.up;
      const hosts = await h.source.listHosts(future(5000));
      const found = hosts.find((x) => x.id === f.id);
      expect(found, "the up fixture is listed").toBeDefined();
      expect(found?.name).toBe(f.name);
      expect(found?.status).toBe("up");
      expect(found?.at).toBeInstanceOf(Date);
      for (const x of hosts) {
        expect(STATUSES).toContain(x.status);
        pct(x.cpuPct);
        pct(x.memPct);
        pct(x.diskPct);
      }
    });

    it("3. reports the load of an up host", async () => {
      const f = h.fixtures.up;
      const found = (await h.source.listHosts(future(5000))).find((x) => x.id === f.id);
      expect(found?.cpuPct).not.toBeNull();
      expect(found?.memPct).not.toBeNull();
      expect(found?.diskPct).not.toBeNull();
    });

    it("4. reports a host that is not up with its status", async (ctx) => {
      const f = h.fixtures.notUp;
      if (!f) return ctx.skip();
      const found = (await h.source.listHosts(future(5000))).find((x) => x.id === f.id);
      expect(found?.name).toBe(f.name);
      expect(found?.status).toBe(f.status);
    });

    it("5. lists each host id once", async () => {
      const ids = (await h.source.listHosts(future(5000))).map((x) => x.id);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it("6. lists containers when declared, and throws Unsupported when not", async () => {
      if (!h.source.capabilities().containers) {
        await expectPortError(h.source.listContainers(future(5000)), "Unsupported");
        return;
      }
      const list = await h.source.listContainers(future(5000));
      for (const c of list) {
        expect(c.host.length).toBeGreaterThan(0);
        expect(c.name.length).toBeGreaterThan(0);
        expect(c.at).toBeInstanceOf(Date);
        pct(c.cpuPct);
        if (c.memBytes !== null) expect(c.memBytes).toBeGreaterThanOrEqual(0);
      }
      const f = h.fixtures.container;
      if (f) expect(list.some((c) => c.host === f.host && c.name === f.name)).toBe(true);
    });

    it("7. throws Unreachable for a deadline already past", async () => {
      await expectPortError(h.source.listHosts(new Date(Date.now() - 1000)), "Unreachable");
    });

    it("8. maps an unreachable monitor to Unreachable", async (ctx) => {
      const make = h.unreachable;
      if (!make) return ctx.skip();
      await expectPortError(make().listHosts(future(3000)), "Unreachable");
    });

    it("9. maps a refused credential to Forbidden", async (ctx) => {
      const make = h.forbidden;
      if (!make) return ctx.skip();
      await expectPortError(make().listHosts(future(3000)), "Forbidden");
    });
  });
};
