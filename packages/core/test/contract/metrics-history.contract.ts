// Contract suite for MetricsHistoryPort (ADR-0121, spec 130). A case whose fixture the harness
// omits is skipped.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type HistorySignal,
  type MetricsHistoryPort,
  PortError,
  type PortErrorCode,
} from "../../src/index.js";

export interface MetricsHistoryFixtures {
  /** A subject the instance covers and has history for. */
  readonly subject: string;
  readonly signal: HistorySignal;
  /** A window (on the hour) that holds at least two hours of readings for `subject`. */
  readonly from: Date;
  readonly to: Date;
  /** A subject the instance does not cover (`covers` is false). */
  readonly uncovered?: { readonly subject: string; readonly signal: HistorySignal };
  /** A subject the instance covers but does not know. */
  readonly unknown?: string;
}

export interface MetricsHistoryHarness {
  readonly source: MetricsHistoryPort;
  readonly fixtures: MetricsHistoryFixtures;
  /** The reading's time for the deadline: the harness's clock (default Date.now). */
  readonly now?: () => Date;
  /** An instance of the same kind whose source cannot be reached. */
  unreachable?(): MetricsHistoryPort;
  cleanup(): Promise<void>;
}

const expectPortError = async (p: Promise<unknown>, code: PortErrorCode): Promise<void> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PortError);
  expect((err as PortError).code).toBe(code);
};

export const metricsHistoryContract = (
  name: string,
  setup: () => Promise<MetricsHistoryHarness>,
): void => {
  describe(`MetricsHistoryPort contract: ${name}`, () => {
    let h: MetricsHistoryHarness;
    beforeAll(async () => {
      h = await setup();
    });
    afterAll(async () => {
      await h.cleanup();
    });
    const later = (ms: number) => new Date((h.now?.() ?? new Date()).getTime() + ms);

    it("1. names the instance and the kind", () => {
      expect(h.source.name.length).toBeGreaterThan(0);
      expect(h.source.kind.length).toBeGreaterThan(0);
    });

    it("2. covers the fixture subject and not the uncovered one", (ctx) => {
      const f = h.fixtures;
      expect(h.source.covers(f.subject, f.signal)).toBe(true);
      if (!f.uncovered) return ctx.skip();
      expect(h.source.covers(f.uncovered.subject, f.uncovered.signal)).toBe(false);
    });

    it("3. serves hourly points inside the window, oldest first, one per hour", async () => {
      const f = h.fixtures;
      const points = await h.source.series(f.subject, f.signal, f.from, f.to, later(5000));
      expect(points.length).toBeGreaterThanOrEqual(2);
      let prev = Number.NEGATIVE_INFINITY;
      for (const p of points) {
        expect(p.hour).toBeInstanceOf(Date);
        expect(p.hour.getTime() % 3_600_000).toBe(0);
        expect(p.hour.getTime()).toBeGreaterThanOrEqual(f.from.getTime());
        expect(p.hour.getTime()).toBeLessThan(f.to.getTime());
        expect(p.hour.getTime()).toBeGreaterThan(prev);
        prev = p.hour.getTime();
        if (p.value !== null) expect(p.value).toBeGreaterThanOrEqual(0);
        if (p.value !== null && f.signal === "cpu") expect(p.value).toBeLessThanOrEqual(100);
      }
      expect(points.some((p) => p.value !== null)).toBe(true);
    });

    it("4. serves nothing before its history starts", async () => {
      const f = h.fixtures;
      const earlier = new Date(f.from.getTime() - 3650 * 86_400_000);
      const points = await h.source.series(
        f.subject,
        f.signal,
        earlier,
        new Date(earlier.getTime() + 3_600_000),
        later(5000),
      );
      expect(points.filter((p) => p.value !== null)).toHaveLength(0);
    });

    it("5. throws Unsupported for a subject it does not cover", async (ctx) => {
      const u = h.fixtures.uncovered;
      if (!u) return ctx.skip();
      await expectPortError(
        h.source.series(u.subject, u.signal, h.fixtures.from, h.fixtures.to, later(5000)),
        "Unsupported",
      );
    });

    it("6. throws NotFound for a covered subject it does not know", async (ctx) => {
      const unknown = h.fixtures.unknown;
      if (!unknown) return ctx.skip();
      await expectPortError(
        h.source.series(unknown, h.fixtures.signal, h.fixtures.from, h.fixtures.to, later(5000)),
        "NotFound",
      );
    });

    it("7. throws Unreachable for a deadline already past", async () => {
      const f = h.fixtures;
      await expectPortError(
        h.source.series(f.subject, f.signal, f.from, f.to, later(-1000)),
        "Unreachable",
      );
    });

    it("8. maps an unreachable source to Unreachable", async (ctx) => {
      const make = h.unreachable;
      if (!make) return ctx.skip();
      const f = h.fixtures;
      await expectPortError(
        make().series(f.subject, f.signal, f.from, f.to, later(3000)),
        "Unreachable",
      );
    });
  });
};
