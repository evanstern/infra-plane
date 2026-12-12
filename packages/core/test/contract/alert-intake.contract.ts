// Contract suite for AlertIntakeFormat (ADR-0030, spec 059). A case whose fixture the harness omits
// is skipped.
import { describe, expect, it } from "vitest";
import { type AlertIntakeFormat, PortError } from "../../src/index.js";

export interface IntakeFixtures {
  /** A body with one firing alert; `name` is the alert's expected name. */
  readonly firing: { readonly body: unknown; readonly name: string; readonly count?: number };
  /** The resolved form of the same alert: same fingerprint as `firing`'s first alert. */
  readonly resolved?: { readonly body: unknown };
  /** Bodies the format must refuse with Invalid. */
  readonly malformed: readonly unknown[];
}

export interface IntakeHarness {
  readonly format: AlertIntakeFormat;
  readonly fixtures: IntakeFixtures;
}

const parseError = (format: AlertIntakeFormat, body: unknown): unknown => {
  try {
    format.parse(body);
    return null;
  } catch (e) {
    return e;
  }
};

export const alertIntakeContract = (name: string, setup: () => IntakeHarness): void => {
  describe(`AlertIntakeFormat contract: ${name}`, () => {
    const h = setup();

    it("1. names its kind", () => {
      expect(h.format.kind.length).toBeGreaterThan(0);
    });

    it("2. parses a firing body into neutral alerts", () => {
      const alerts = h.format.parse(h.fixtures.firing.body);
      expect(alerts.length).toBe(h.fixtures.firing.count ?? 1);
      const a = alerts[0];
      expect(a?.name).toBe(h.fixtures.firing.name);
      expect(a?.status).toBe("firing");
      expect(["critical", "warning", "info"]).toContain(a?.severity);
      expect(a?.fingerprint.length).toBeGreaterThan(0);
      expect(typeof a?.summary === "string" || a?.summary === null).toBe(true);
      expect(typeof a?.entityHint === "string" || a?.entityHint === null).toBe(true);
      for (const [k, v] of Object.entries(a?.labels ?? {})) {
        expect(typeof k).toBe("string");
        expect(typeof v).toBe("string");
      }
      if (a?.startedAt !== null) {
        expect(a?.startedAt).toBeInstanceOf(Date);
        expect(Number.isNaN(a?.startedAt.getTime())).toBe(false);
      }
    });

    it("3. gives the same fingerprint on two parses of one body", () => {
      const a = h.format.parse(h.fixtures.firing.body).map((x) => x.fingerprint);
      const b = h.format.parse(h.fixtures.firing.body).map((x) => x.fingerprint);
      expect(b).toEqual(a);
    });

    it("4. gives distinct fingerprints within one body", () => {
      const fps = h.format.parse(h.fixtures.firing.body).map((x) => x.fingerprint);
      expect(new Set(fps).size).toBe(fps.length);
    });

    it("5. gives a resolved alert the fingerprint of its firing form", (ctx) => {
      if (!h.fixtures.resolved) return ctx.skip();
      const firing = h.format.parse(h.fixtures.firing.body)[0];
      const resolved = h.format.parse(h.fixtures.resolved.body)[0];
      expect(resolved?.status).toBe("resolved");
      expect(resolved?.fingerprint).toBe(firing?.fingerprint);
    });

    it("6. refuses a malformed body with Invalid naming a field", () => {
      expect(h.fixtures.malformed.length).toBeGreaterThan(0);
      for (const body of h.fixtures.malformed) {
        const err = parseError(h.format, body);
        expect(err, JSON.stringify(body)).toBeInstanceOf(PortError);
        expect((err as PortError).code).toBe("Invalid");
        expect((err as PortError).message).toMatch(/^[^:]+: .+/);
      }
    });

    it("7. refuses non-object input with Invalid, never another error", () => {
      for (const body of [null, undefined, 42, "text", []]) {
        const err = parseError(h.format, body);
        expect(err).toBeInstanceOf(PortError);
        expect((err as PortError).code).toBe("Invalid");
      }
    });
  });
};
