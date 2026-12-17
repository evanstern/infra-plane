import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { openToken, parseTokenKey, sealToken } from "../src/index.js";

describe("token crypto", () => {
  const key = randomBytes(32);

  it("seals and opens, with a fresh iv each time, and the plaintext is not in the sealed text", () => {
    const a = sealToken(key, "refresh-token-value", "session-1");
    const b = sealToken(key, "refresh-token-value", "session-1");
    expect(a).not.toBe(b);
    expect(a.startsWith("v1.")).toBe(true);
    expect(a).not.toContain("refresh-token-value");
    expect(openToken(key, a, "session-1")).toBe("refresh-token-value");
  });

  it("refuses a wrong key, another record id, a tampered text and a foreign format", () => {
    const sealed = sealToken(key, "t", "session-1");
    expect(openToken(randomBytes(32), sealed, "session-1")).toBeNull();
    expect(openToken(key, sealed, "session-2")).toBeNull();
    const parts = sealed.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(openToken(key, parts.join("."), "session-1")).toBeNull();
    expect(openToken(key, "plain", "session-1")).toBeNull();
    expect(openToken(key, "v2.a.b.c", "session-1")).toBeNull();
  });

  it("reads a key from hex or base64 and only when it is 32 bytes", () => {
    expect(parseTokenKey(key.toString("hex"))?.equals(key)).toBe(true);
    expect(parseTokenKey(key.toString("base64"))?.equals(key)).toBe(true);
    expect(parseTokenKey(key.toString("base64url"))?.equals(key)).toBe(true);
    expect(parseTokenKey(` ${key.toString("hex")}\n`)?.equals(key)).toBe(true);
    expect(parseTokenKey("short")).toBeNull();
    expect(parseTokenKey(randomBytes(16).toString("hex"))).toBeNull();
    expect(parseTokenKey("not base64 !!")).toBeNull();
  });
});
