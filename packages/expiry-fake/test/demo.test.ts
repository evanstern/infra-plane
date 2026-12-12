import { describe, expect, it } from "vitest";
import { createDemoExpiry } from "../src/index.js";

describe("demo expiry data", () => {
  it("has one item in each state, a domain, a VPN key and two tunnels", async () => {
    const read = await createDemoExpiry().read(new Date(Date.now() + 5000));
    const days = (s: string) => {
      const i = read.items.find((x) => x.subject === s);
      return ((i?.notAfter.getTime() ?? 0) - Date.now()) / 86_400_000;
    };
    expect(days("old.example.internal:443")).toBeLessThan(0);
    expect(days("wiki.example.internal:443")).toBeLessThan(7);
    expect(days("git.example.internal:443")).toBeGreaterThan(7);
    expect(days("git.example.internal:443")).toBeLessThan(30);
    expect(days("www.example.internal:443")).toBeGreaterThan(30);
    expect(read.items.map((i) => i.kind).sort()).toEqual([
      "certificate",
      "certificate",
      "certificate",
      "certificate",
      "domain",
      "vpn-key",
    ]);
    expect(read.tunnels.map((t) => t.online).sort()).toEqual([false, true]);
  });
});
