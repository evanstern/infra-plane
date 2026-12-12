// Contract suite for MountProbePort (ADR-0032, spec 060). A case whose fixture the harness omits is
// skipped; so is a remount case when the adapter does not declare `remount`.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type MountProbePort,
  type MountState,
  PortError,
  type PortErrorCode,
} from "../../src/index.js";

export interface MountProbeFixtures {
  readonly host: string;
  /** Mounted and answering. */
  readonly ok: { readonly mountPoint: string; readonly mode: "rw" | "ro" };
  /** Mounted and not answering within the timeout. */
  readonly stale?: { readonly mountPoint: string; readonly mode: "rw" | "ro" };
  /** Not mounted. */
  readonly missing?: { readonly mountPoint: string; readonly mode: "rw" | "ro" };
  /** Mounted read-only but declared read-write. */
  readonly readOnly?: { readonly mountPoint: string };
  /** A host the probe cannot reach. */
  readonly unreachableHost?: string;
}

export interface MountProbeHarness {
  readonly probe: MountProbePort;
  readonly fixtures: MountProbeFixtures;
  /**
   * Only for an adapter that declares `remount`: makes the stale fixture healthy again after a
   * successful remount, the way a real remount would. Without it the remount cases are skipped.
   */
  readonly remountHeals?: boolean;
  cleanup(): Promise<void>;
}

const future = (ms: number) => new Date(Date.now() + ms);
const STATES: readonly MountState[] = ["ok", "stale", "missing", "read-only", "unreachable"];

const expectPortError = async (p: Promise<unknown>, code: PortErrorCode): Promise<void> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PortError);
  expect((err as PortError).code).toBe(code);
};

export const mountProbeContract = (name: string, setup: () => Promise<MountProbeHarness>): void => {
  describe(`MountProbePort contract: ${name}`, () => {
    let h: MountProbeHarness;
    beforeAll(async () => {
      h = await setup();
    });
    afterAll(async () => {
      await h.cleanup();
    });

    it("1. names the probe and the kind and declares its capabilities", () => {
      expect(h.probe.name.length).toBeGreaterThan(0);
      expect(h.probe.kind.length).toBeGreaterThan(0);
      expect(typeof h.probe.capabilities().remount).toBe("boolean");
    });

    it("2. reports a mounted, answering mount as ok", async () => {
      const f = h.fixtures;
      const [r] = await h.probe.probe(f.host, [f.ok], future(5000));
      expect(r?.mountPoint).toBe(f.ok.mountPoint);
      expect(r?.state).toBe("ok");
      expect(r?.at).toBeInstanceOf(Date);
      if (r?.latencyMs != null) expect(r.latencyMs).toBeGreaterThanOrEqual(0);
    });

    it("3. returns one result per request, in request order, from the closed set", async () => {
      const f = h.fixtures;
      const reqs = [f.ok, f.stale, f.missing].filter((x) => x !== undefined);
      const out = await h.probe.probe(f.host, reqs, future(5000));
      expect(out.map((r) => r.mountPoint)).toEqual(reqs.map((r) => r.mountPoint));
      for (const r of out) expect(STATES).toContain(r.state);
    });

    it("4. reports a mount that does not answer as stale", async (ctx) => {
      const f = h.fixtures;
      if (!f.stale) return ctx.skip();
      const [r] = await h.probe.probe(f.host, [f.stale], future(5000));
      expect(r?.state).toBe("stale");
    });

    it("5. reports a mount that is not mounted as missing", async (ctx) => {
      const f = h.fixtures;
      if (!f.missing) return ctx.skip();
      const [r] = await h.probe.probe(f.host, [f.missing], future(5000));
      expect(r?.state).toBe("missing");
    });

    it("6. reports a read-only mount declared read-write as read-only", async (ctx) => {
      const f = h.fixtures;
      if (!f.readOnly) return ctx.skip();
      const [r] = await h.probe.probe(
        f.host,
        [{ mountPoint: f.readOnly.mountPoint, mode: "rw" }],
        future(5000),
      );
      expect(r?.state).toBe("read-only");
    });

    it("7. does not call a read-only mount a fault when it is declared read-only", async (ctx) => {
      const f = h.fixtures;
      if (!f.readOnly) return ctx.skip();
      const [r] = await h.probe.probe(
        f.host,
        [{ mountPoint: f.readOnly.mountPoint, mode: "ro" }],
        future(5000),
      );
      expect(r?.state).toBe("ok");
    });

    it("8. reports every requested mount on an unreachable host as unreachable", async (ctx) => {
      const f = h.fixtures;
      if (!f.unreachableHost) return ctx.skip();
      const out = await h.probe.probe(f.unreachableHost, [f.ok], future(5000));
      expect(out.length).toBe(1);
      expect(out[0]?.state).toBe("unreachable");
    });

    it("9. throws Unreachable for a deadline already past", async () => {
      const f = h.fixtures;
      await expectPortError(
        h.probe.probe(f.host, [f.ok], new Date(Date.now() - 1000)),
        "Unreachable",
      );
    });

    it("10. refuses a mount point that is not an absolute safe path", async () => {
      const f = h.fixtures;
      for (const bad of ["relative/path", "/mnt/a b", "/mnt/a;rm", "/mnt/$(x)", ""]) {
        await expectPortError(
          h.probe.probe(f.host, [{ mountPoint: bad, mode: "rw" }], future(5000)),
          "Invalid",
        );
      }
    });

    it("11. throws Unsupported for remount when the capability is absent", async () => {
      if (h.probe.capabilities().remount) return;
      await expectPortError(
        h.probe.remount(h.fixtures.host, h.fixtures.ok.mountPoint, future(5000)),
        "Unsupported",
      );
    });

    it("12. remounts a stale mount so that it probes ok", async (ctx) => {
      const f = h.fixtures;
      if (!h.probe.capabilities().remount || !f.stale || !h.remountHeals) return ctx.skip();
      await h.probe.remount(f.host, f.stale.mountPoint, future(5000));
      const [r] = await h.probe.probe(f.host, [f.stale], future(5000));
      expect(r?.state).toBe("ok");
    });

    it("13. refuses to remount an unsafe mount point", async (ctx) => {
      if (!h.probe.capabilities().remount) return ctx.skip();
      await expectPortError(h.probe.remount(h.fixtures.host, "/mnt/a;rm", future(5000)), "Invalid");
    });
  });
};
