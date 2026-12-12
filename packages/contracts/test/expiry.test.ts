// Spec 065 T001: the expiry contracts: the file schema, the windows and the error codes.
import { describe, expect, it } from "vitest";
import {
  ERROR_CODES,
  expiryConfigFileSchema,
  expiryDetectorSchema,
  expiryWindowsPutRequestSchema,
} from "../src/index.js";

describe("expiryConfigFileSchema", () => {
  it("fills the defaults", () => {
    const f = expiryConfigFileSchema.parse({
      sources: [{ adapter: "rdap", name: "domains", domains: [{ domain: "example.net" }] }],
    });
    expect(f).toMatchObject({ tunnelDownAfterMinutes: 30, collectEvery: "6h", windows: {} });
    expect(f.sources[0]).toMatchObject({
      bootstrapUrl: "https://data.iana.org/rdap/dns.json",
      timeoutMs: 10_000,
    });
  });

  it("refuses unknown keys, bad adapters, bad hosts and bad entities", () => {
    const bad = (x: unknown) => expiryConfigFileSchema.safeParse(x).success;
    expect(bad({ sources: [], extra: 1 })).toBe(false);
    expect(bad({ sources: [{ adapter: "x", name: "a" }] })).toBe(false);
    expect(bad({ sources: [{ adapter: "tls", name: "A B", targets: [] }] })).toBe(false);
    expect(bad({ sources: [{ adapter: "tls", name: "a", targets: [{ host: "a b" }] }] })).toBe(
      false,
    );
    expect(
      bad({
        sources: [
          {
            adapter: "tls",
            name: "a",
            targets: [{ host: "a.example.internal", entity: "host:1" }],
          },
        ],
      }),
    ).toBe(false);
    expect(
      bad({
        sources: [
          {
            adapter: "tls",
            name: "a",
            targets: [{ host: "a.example.internal", entity: "service:wiki" }],
          },
        ],
      }),
    ).toBe(true);
    expect(bad({ sources: [], collectEvery: "soon" })).toBe(false);
  });

  it("has no field that could hold a credential: a key is named by variable only", () => {
    const ts = { adapter: "tailscale", name: "t", tailnet: "-", apiKeyEnv: "IP_KEY" };
    expect(expiryConfigFileSchema.safeParse({ sources: [ts] }).success).toBe(true);
    expect(
      expiryConfigFileSchema.safeParse({ sources: [{ ...ts, apiKey: "tskey" }] }).success,
    ).toBe(false);
  });
});

describe("windows and detector", () => {
  it("accepts a partial per-kind patch with whole-day values in range", () => {
    const ok = (w: unknown) =>
      expiryWindowsPutRequestSchema.safeParse({ expectedVersion: null, windows: w }).success;
    expect(ok({})).toBe(true);
    expect(ok({ domain: { noticeDays: 60 } })).toBe(true);
    expect(ok({ "vpn-key": { soonDays: 3 } })).toBe(true);
    expect(ok({ domain: { noticeDays: 0 } })).toBe(false);
    expect(ok({ domain: { noticeDays: 1.5 } })).toBe(false);
    expect(ok({ domain: { noticeDays: 4000 } })).toBe(false);
    expect(ok({ tunnel: { noticeDays: 3 } })).toBe(false);
  });

  it("declares the expiry detector by subject and threshold", () => {
    const d = { name: "x", kind: "expiry", subject: "tls-a:certificate:a:443", threshold: "soon" };
    expect(expiryDetectorSchema.safeParse(d).success).toBe(true);
    expect(expiryDetectorSchema.safeParse({ ...d, threshold: "never" }).success).toBe(false);
  });

  it("registers the three expiry error codes", () => {
    expect(ERROR_CODES["expiry.conflict"].status).toBe(409);
    expect(ERROR_CODES["expiry.invalid"].status).toBe(400);
    expect(ERROR_CODES["expiry.not_configured"].status).toBe(409);
  });
});
