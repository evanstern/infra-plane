import { describe, expect, it } from "vitest";
import { newId, parseId, uuidv7 } from "../src/domain/ids.js";

describe("uuidv7", () => {
  it("has the RFC 9562 layout, version 7 and variant 10", () => {
    const id = uuidv7();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("encodes the timestamp in the first 48 bits", () => {
    const now = new Date("2026-01-02T03:04:05.678Z");
    const hex = uuidv7(now).replaceAll("-", "").slice(0, 12);
    expect(Number.parseInt(hex, 16)).toBe(now.getTime());
  });

  it("sorts by time", () => {
    const a = uuidv7(new Date(1_000_000));
    const b = uuidv7(new Date(2_000_000));
    expect(a < b).toBe(true);
  });

  it("is random within one millisecond", () => {
    const now = new Date(5);
    expect(new Set(Array.from({ length: 100 }, () => uuidv7(now))).size).toBe(100);
  });
});

describe("newId / parseId", () => {
  it("builds a URN and round-trips", () => {
    const id = newId("plan");
    expect(id).toMatch(/^urn:infra-plane:plan:[0-9a-f-]{36}$/);
    const parsed = parseId(id);
    expect(parsed?.type).toBe("plan");
    expect(`urn:infra-plane:${parsed?.type}:${parsed?.uuid}`).toBe(id);
  });

  it("supports hyphenated types", () => {
    expect(parseId(newId("agent-key"))?.type).toBe("agent-key");
  });

  it("returns null for malformed ids", () => {
    expect(parseId("urn:other:plan:x")).toBeNull();
    expect(parseId("urn:infra-plane:plan:not-a-uuid")).toBeNull();
    expect(parseId("")).toBeNull();
  });
});
