// Contract suite for LogQueryPort (ADR-0033, spec 061). A case whose fixture the harness omits is
// skipped.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type LabelSelector,
  type LogLevel,
  type LogQuery,
  type LogQueryPort,
  PortError,
  type PortErrorCode,
} from "../../src/index.js";

export interface LogFixtures {
  /** A window that holds every seeded line. */
  readonly from: Date;
  readonly to: Date;
  /** Selects `selectorLines` lines in the window (at least 3), each carrying this label. */
  readonly selector: LabelSelector;
  readonly selectorLines: number;
  /** Selects at least one line, none shared with `selector`. */
  readonly otherSelector?: LabelSelector;
  /** A label every `selector` line carries (so AND-ing it with `selector` changes nothing). */
  readonly sharedSelector?: LabelSelector;
  /** Among the `selector` lines: `termLines` contain `term` (at least one, fewer than all). */
  readonly term?: string;
  readonly termLines?: number;
  /** Among the `selector` lines, at least one carries `level` and at least one does not. */
  readonly level?: LogLevel;
  /** A native query text the store runs, and one it refuses. */
  readonly nativeOk?: string;
  readonly nativeBad?: string;
}

export interface LogQueryHarness {
  readonly source: LogQueryPort;
  readonly fixtures: LogFixtures;
  /** A source of the same kind whose store cannot be reached. */
  unreachable?(): LogQueryPort;
  /** A source of the same kind whose credential the store refuses. */
  forbidden?(): LogQueryPort;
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

export const logQueryContract = (name: string, setup: () => Promise<LogQueryHarness>): void => {
  describe(`LogQueryPort contract: ${name}`, () => {
    let h: LogQueryHarness;
    beforeAll(async () => {
      h = await setup();
    });
    afterAll(async () => {
      await h.cleanup();
    });

    const base = (over: Partial<LogQuery> = {}): LogQuery => ({
      selectors: [[h.fixtures.selector]],
      terms: [],
      excludeTerms: [],
      level: null,
      from: h.fixtures.from,
      to: h.fixtures.to,
      limit: 1000,
      ...over,
    });

    it("1. names the store and the kind and declares its capabilities", () => {
      expect(h.source.name.length).toBeGreaterThan(0);
      expect(h.source.kind.length).toBeGreaterThan(0);
      const caps = h.source.capabilities();
      expect(typeof caps.nativeQuery).toBe("boolean");
      expect(typeof caps.labels).toBe("boolean");
      if (caps.nativeQuery) expect(caps.language?.length).toBeGreaterThan(0);
      else expect(caps.language).toBeNull();
      if (caps.retentionDays !== null) expect(caps.retentionDays).toBeGreaterThan(0);
    });

    it("2. selects only lines carrying the selector's label, newest first, as dates", async () => {
      const { lines } = await h.source.query(base(), future(5000));
      expect(lines).toHaveLength(h.fixtures.selectorLines);
      const { label, value } = h.fixtures.selector;
      for (const l of lines) {
        expect(l.at).toBeInstanceOf(Date);
        expect(Number.isNaN(l.at.getTime())).toBe(false);
        expect(l.labels[label]).toBe(value);
        expect(typeof l.text).toBe("string");
        expect([null, "error", "warn", "info", "debug"]).toContain(l.level);
      }
      for (let i = 1; i < lines.length; i++) {
        expect(lines[i - 1]?.at.getTime()).toBeGreaterThanOrEqual(lines[i]?.at.getTime() ?? 0);
      }
    });

    it("3. keeps lines inside the window", async () => {
      const { lines } = await h.source.query(base(), future(5000));
      for (const l of lines) {
        expect(l.at.getTime()).toBeGreaterThanOrEqual(h.fixtures.from.getTime());
        expect(l.at.getTime()).toBeLessThanOrEqual(h.fixtures.to.getTime());
      }
      const empty = await h.source.query(
        base({
          from: new Date(h.fixtures.from.getTime() - 2000),
          to: new Date(h.fixtures.from.getTime() - 1000),
        }),
        future(5000),
      );
      expect(empty.lines).toEqual([]);
      expect(empty.more).toBe(false);
    });

    it("4. honours the limit and says when more lines exist", async () => {
      const all = await h.source.query(base(), future(5000));
      expect(all.more).toBe(false);
      const one = await h.source.query(base({ limit: 1 }), future(5000));
      expect(one.lines).toHaveLength(1);
      expect(one.more).toBe(true);
      expect(one.lines[0]?.at.getTime()).toBe(all.lines[0]?.at.getTime());
    });

    it("5. requires every term and drops every excluded term", async (ctx) => {
      const { term, termLines } = h.fixtures;
      if (!term || termLines === undefined) return ctx.skip();
      const withTerm = await h.source.query(base({ terms: [term] }), future(5000));
      expect(withTerm.lines).toHaveLength(termLines);
      for (const l of withTerm.lines) expect(l.text.toLowerCase()).toContain(term.toLowerCase());
      const without = await h.source.query(base({ excludeTerms: [term] }), future(5000));
      expect(without.lines).toHaveLength(h.fixtures.selectorLines - termLines);
      for (const l of without.lines) expect(l.text.toLowerCase()).not.toContain(term.toLowerCase());
    });

    it("6. filters by level", async (ctx) => {
      const { level } = h.fixtures;
      if (!level) return ctx.skip();
      const { lines } = await h.source.query(base({ level }), future(5000));
      expect(lines.length).toBeGreaterThan(0);
      expect(lines.length).toBeLessThan(h.fixtures.selectorLines);
      for (const l of lines) expect(l.level).toBe(level);
    });

    it("7. ORs several selector groups", async (ctx) => {
      const other = h.fixtures.otherSelector;
      if (!other) return ctx.skip();
      const a = await h.source.query(base(), future(5000));
      const b = await h.source.query(base({ selectors: [[other]] }), future(5000));
      expect(b.lines.length).toBeGreaterThan(0);
      const both = await h.source.query(
        base({ selectors: [[h.fixtures.selector], [other]] }),
        future(5000),
      );
      expect(both.lines).toHaveLength(a.lines.length + b.lines.length);
      for (let i = 1; i < both.lines.length; i++) {
        expect(both.lines[i - 1]?.at.getTime()).toBeGreaterThanOrEqual(
          both.lines[i]?.at.getTime() ?? 0,
        );
      }
    });

    it("7b. ANDs the selectors inside one group", async (ctx) => {
      const other = h.fixtures.otherSelector;
      const shared = h.fixtures.sharedSelector;
      if (!other || !shared) return ctx.skip();
      const none = await h.source.query(
        base({ selectors: [[h.fixtures.selector, other]] }),
        future(5000),
      );
      expect(none.lines).toEqual([]);
      const same = await h.source.query(
        base({ selectors: [[h.fixtures.selector, shared]] }),
        future(5000),
      );
      expect(same.lines).toHaveLength(h.fixtures.selectorLines);
      const mixed = await h.source.query(
        base({ selectors: [[h.fixtures.selector, shared], [other]] }),
        future(5000),
      );
      const b = await h.source.query(base({ selectors: [[other]] }), future(5000));
      expect(mixed.lines).toHaveLength(h.fixtures.selectorLines + b.lines.length);
    });

    it("7c. an empty selector list means every stream", async () => {
      const all = await h.source.query(base({ selectors: [] }), future(5000));
      const one = await h.source.query(base(), future(5000));
      expect(all.lines.length).toBeGreaterThanOrEqual(one.lines.length);
    });

    it("8. counts over time in ascending buckets that sum to the matching lines", async () => {
      const buckets = await h.source.countOverTime(base(), 3600, future(5000));
      let total = 0;
      for (const b of buckets) {
        expect(b.at).toBeInstanceOf(Date);
        expect(Number.isInteger(b.count)).toBe(true);
        expect(b.count).toBeGreaterThanOrEqual(0);
        total += b.count;
      }
      for (let i = 1; i < buckets.length; i++) {
        expect(buckets[i - 1]?.at.getTime()).toBeLessThan(buckets[i]?.at.getTime() ?? 0);
      }
      expect(total).toBe(h.fixtures.selectorLines);
    });

    it("9. compiles to the same non-empty text every time", () => {
      const q = base({ terms: ["a b"], excludeTerms: ["c"], level: "error" });
      const text = h.source.compile(q);
      expect(text.length).toBeGreaterThan(0);
      expect(h.source.compile(q)).toBe(text);
      expect(h.source.compile(base())).not.toBe(text);
    });

    it("10. runs a native query when declared and refuses it otherwise", async (ctx) => {
      const { nativeOk, nativeBad } = h.fixtures;
      const { from, to } = h.fixtures;
      if (!h.source.capabilities().nativeQuery) {
        await expectPortError(h.source.queryNative("x", from, to, 10, future(5000)), "Unsupported");
        return;
      }
      if (!nativeOk) return ctx.skip();
      const ok = await h.source.queryNative(nativeOk, from, to, 1000, future(5000));
      expect(ok.lines.length).toBeGreaterThan(0);
      for (const l of ok.lines) expect(l.at).toBeInstanceOf(Date);
      if (nativeBad) {
        await expectPortError(
          h.source.queryNative(nativeBad, from, to, 1000, future(5000)),
          "Invalid",
        );
      }
    });

    it("11. throws Unreachable for a deadline already past", async () => {
      const past = new Date(Date.now() - 1000);
      await expectPortError(h.source.query(base(), past), "Unreachable");
      await expectPortError(h.source.countOverTime(base(), 60, past), "Unreachable");
    });

    it("12. maps an unreachable store to Unreachable", async (ctx) => {
      const make = h.unreachable;
      if (!make) return ctx.skip();
      await expectPortError(make().query(base(), future(3000)), "Unreachable");
    });

    it("13. maps a refused credential to Forbidden", async (ctx) => {
      const make = h.forbidden;
      if (!make) return ctx.skip();
      await expectPortError(make().query(base(), future(3000)), "Forbidden");
    });
  });
};
