import { describe, expect, it } from "vitest";
import { classifyUrl, isPrivateAddress } from "../src/index.js";

describe("isPrivateAddress", () => {
  it.each([
    "127.0.0.1",
    "127.8.8.8",
    "10.0.0.1",
    "10.255.255.255",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.200.17",
    "169.254.10.10",
    "100.64.0.1",
    "100.127.255.254",
    "::1",
    "fc00::1",
    "fd12:3456::7",
    "fe80::1",
    "febf::1",
    "::ffff:192.168.0.5",
    "::ffff:7f00:1",
    "0:0:0:0:0:0:0:1",
  ])("%s is private", (a) => expect(isPrivateAddress(a)).toBe(true));

  it.each([
    "8.8.8.8",
    "172.15.0.1",
    "172.32.0.1",
    "100.63.255.255",
    "100.128.0.1",
    "192.0.2.10",
    "198.51.100.7",
    "203.0.113.9",
    "11.0.0.1",
    "2001:db8::1",
    "fec0::1",
    "::ffff:8.8.8.8",
    "::",
    "not-an-address",
    "256.1.1.1",
  ])("%s is not private", (a) => expect(isPrivateAddress(a)).toBe(false));
});

describe("classifyUrl", () => {
  const dns = (table: Record<string, string[]>) => async (h: string) => {
    const v = table[h];
    if (!v) throw new Error("NXDOMAIN");
    return v;
  };

  it("takes a literal at its word, with the address in the note", async () => {
    expect(await classifyUrl("http://127.0.0.1:11434/v1", dns({}))).toMatchObject({ local: true });
    expect(await classifyUrl("http://[::1]:8080/v1", dns({}))).toMatchObject({ local: true });
    const pub = await classifyUrl("https://203.0.113.5/v1", dns({}));
    expect(pub.local).toBe(false);
    expect(pub.note).toContain("203.0.113.5");
  });

  it("localhost is loopback without a lookup", async () => {
    expect((await classifyUrl("http://localhost:1234/v1", dns({}))).local).toBe(true);
  });

  it("a name is local only when every address is private", async () => {
    const resolve = dns({
      "gpu.example.internal": ["10.1.2.3", "fd00::5"],
      "mixed.example.internal": ["10.1.2.3", "198.51.100.4"],
    });
    expect((await classifyUrl("http://gpu.example.internal/v1", resolve)).local).toBe(true);
    const mixed = await classifyUrl("http://mixed.example.internal/v1", resolve);
    expect(mixed.local).toBe(false);
    expect(mixed.note).toContain("198.51.100.4");
  });

  it("a name that cannot be resolved is not local", async () => {
    const v = await classifyUrl("https://llm.example.com/v1", dns({}));
    expect(v).toMatchObject({ local: false });
    expect(v.note).toContain("could not be resolved");
    expect((await classifyUrl("https://empty.example.com/v1", async () => [])).local).toBe(false);
  });

  it("a string that is not a URL is not local", async () => {
    expect((await classifyUrl("nonsense", dns({}))).local).toBe(false);
  });
});

describe("embedded IPv4", () => {
  it("handles ::a.b.c.d forms", () => {
    expect(isPrivateAddress("::ffff:10.0.0.1")).toBe(true);
    expect(isPrivateAddress("::1.2.3.4")).toBe(false);
  });
});
