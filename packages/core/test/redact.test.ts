import { describe, expect, it } from "vitest";
import { redact } from "../src/domain/redact.js";

describe("redact", () => {
  it("replaces secret keys case-insensitively and keeps the rest", () => {
    expect(
      redact({ Password: "p", apiKey: "k", api_key: "k", Authorization: "Bearer x", name: "vm" }),
    ).toEqual({
      Password: "[redacted]",
      apiKey: "[redacted]",
      api_key: "[redacted]",
      Authorization: "[redacted]",
      name: "vm",
    });
  });

  it("redacts the other listed keys", () => {
    const input = {
      passwd: 1,
      secret: 1,
      token: 1,
      cookie: 1,
      clientSecret: 1,
      private: 1,
      key: 1,
    };
    for (const v of Object.values(redact(input) as Record<string, unknown>)) {
      expect(v).toBe("[redacted]");
    }
  });

  it("matches key only when the key equals key", () => {
    expect(redact({ keyId: "k1", monkey: "x" })).toEqual({ keyId: "k1", monkey: "x" });
  });

  it("recurses through arrays and nested objects without mutating the input", () => {
    const input = { list: [{ token: "t", ok: 1 }], deep: { a: { secret: "s" } } };
    const out = redact(input);
    expect(out).toEqual({
      list: [{ token: "[redacted]", ok: 1 }],
      deep: { a: { secret: "[redacted]" } },
    });
    expect(input.list[0]?.token).toBe("t");
  });

  it("replaces cycles with [cycle]", () => {
    const a: Record<string, unknown> = { name: "a" };
    a.self = a;
    expect(redact(a)).toEqual({ name: "a", self: "[cycle]" });
  });

  it("does not flag shared (non-cyclic) references as cycles", () => {
    const shared = { v: 1 };
    expect(redact({ a: shared, b: shared })).toEqual({ a: { v: 1 }, b: { v: 1 } });
  });

  it("turns non-plain objects into strings and passes primitives through", () => {
    const d = new Date("2026-01-01T00:00:00.000Z");
    expect(redact({ d })).toEqual({ d: String(d) });
    expect(redact(5)).toBe(5);
    expect(redact(null)).toBeNull();
    expect(redact("x")).toBe("x");
  });
});
