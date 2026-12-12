// Contract suite for CheckSourcePort (ADR-0027, spec 045). A case whose fixture the harness omits
// is skipped.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type CheckSourcePort,
  MAX_CHECK_RESULTS,
  PortError,
  type PortErrorCode,
  type SourceCheckKind,
} from "../../src/index.js";

export interface CheckFixture {
  readonly id: string;
  readonly name: string;
  readonly group: string | null;
  readonly kind?: SourceCheckKind;
  /** Expected `intervalSec`; null expects null. Skipped when omitted. */
  readonly intervalSec?: number | null;
}

export interface CheckSourceFixtures {
  /** A check whose latest result succeeded. */
  readonly passing: CheckFixture;
  /** A check whose latest result failed. `conditionText` is a substring of a failed condition. */
  readonly failing?: CheckFixture & { readonly conditionText?: string };
  /** A check with more than `MAX_CHECK_RESULTS` results at the monitor. */
  readonly long?: CheckFixture;
}

export interface CheckSourceHarness {
  readonly source: CheckSourcePort;
  readonly fixtures: CheckSourceFixtures;
  /** A source of the same kind whose monitor cannot be reached. */
  unreachable?(): CheckSourcePort;
  /** A source of the same kind whose credential the monitor refuses. */
  forbidden?(): CheckSourcePort;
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

export const checkSourceContract = (
  name: string,
  setup: () => Promise<CheckSourceHarness>,
): void => {
  describe(`CheckSourcePort contract: ${name}`, () => {
    let h: CheckSourceHarness;
    beforeAll(async () => {
      h = await setup();
    });
    afterAll(async () => {
      await h.cleanup();
    });

    it("1. names the source and the kind and declares its capabilities", () => {
      expect(h.source.name.length).toBeGreaterThan(0);
      expect(h.source.kind.length).toBeGreaterThan(0);
      const caps = h.source.capabilities();
      expect(typeof caps.conditions).toBe("boolean");
      expect(typeof caps.interval).toBe("boolean");
      expect(typeof caps.history).toBe("boolean");
    });

    it("2. lists a check with its id, name, group and kind", async () => {
      const f = h.fixtures.passing;
      const found = (await h.source.listChecks(future(5000))).find((c) => c.id === f.id);
      expect(found, "the passing fixture is listed").toBeDefined();
      expect(found?.name).toBe(f.name);
      expect(found?.group).toBe(f.group);
      if (f.kind) expect(found?.kind).toBe(f.kind);
      expect(["http", "tcp", "dns", "container", "share", "volume", "detector", "other"]).toContain(
        found?.kind,
      );
    });

    it("3. lists each id once", async () => {
      const ids = (await h.source.listChecks(future(5000))).map((c) => c.id);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it("4. returns results newest first as dates, at most the maximum", async () => {
      for (const c of await h.source.listChecks(future(5000))) {
        expect(c.results.length).toBeLessThanOrEqual(MAX_CHECK_RESULTS);
        for (const r of c.results) {
          expect(r.at).toBeInstanceOf(Date);
          expect(Number.isNaN(r.at.getTime())).toBe(false);
          expect(typeof r.success).toBe("boolean");
          if (r.durationMs !== null) expect(r.durationMs).toBeGreaterThanOrEqual(0);
        }
        for (let i = 1; i < c.results.length; i++) {
          expect(c.results[i - 1]?.at.getTime()).toBeGreaterThanOrEqual(
            c.results[i]?.at.getTime() ?? 0,
          );
        }
      }
    });

    it("5. reports a passing latest result", async () => {
      const f = h.fixtures.passing;
      const c = (await h.source.listChecks(future(5000))).find((x) => x.id === f.id);
      expect(c?.results[0]?.success).toBe(true);
      expect(c?.results[0]?.failedConditions ?? []).toEqual([]);
    });

    it("6. reports a failing latest result with its failed condition or error", async (ctx) => {
      const f = h.fixtures.failing;
      if (!f) return ctx.skip();
      const c = (await h.source.listChecks(future(5000))).find((x) => x.id === f.id);
      const r = c?.results[0];
      expect(r?.success).toBe(false);
      if (f.conditionText && h.source.capabilities().conditions) {
        expect(r?.failedConditions.some((t) => t.includes(f.conditionText ?? ""))).toBe(true);
      }
    });

    it("7. caps a long history at the maximum, newest kept", async (ctx) => {
      const f = h.fixtures.long;
      if (!f || !h.source.capabilities().history) return ctx.skip();
      const c = (await h.source.listChecks(future(5000))).find((x) => x.id === f.id);
      expect(c?.results.length).toBe(MAX_CHECK_RESULTS);
    });

    it("8. gives the interval when declared and null otherwise", async () => {
      const caps = h.source.capabilities();
      const listed = await h.source.listChecks(future(5000));
      if (!caps.interval) {
        for (const c of listed) expect(c.intervalSec).toBeNull();
        return;
      }
      for (const f of [h.fixtures.passing, h.fixtures.failing, h.fixtures.long]) {
        if (!f || f.intervalSec === undefined) continue;
        expect(listed.find((x) => x.id === f.id)?.intervalSec).toBe(f.intervalSec);
      }
    });

    it("9. returns the same ids on two listings", async () => {
      const a = (await h.source.listChecks(future(5000))).map((c) => c.id).sort();
      const b = (await h.source.listChecks(future(5000))).map((c) => c.id).sort();
      expect(b).toEqual(a);
    });

    it("10. throws Unreachable for a deadline already past", async () => {
      await expectPortError(h.source.listChecks(new Date(Date.now() - 1000)), "Unreachable");
    });

    it("11. maps an unreachable monitor to Unreachable", async (ctx) => {
      const make = h.unreachable;
      if (!make) return ctx.skip();
      await expectPortError(make().listChecks(future(3000)), "Unreachable");
    });

    it("12. maps a refused credential to Forbidden", async (ctx) => {
      const make = h.forbidden;
      if (!make) return ctx.skip();
      await expectPortError(make().listChecks(future(3000)), "Forbidden");
    });
  });
};
