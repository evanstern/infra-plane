import { describe, expect, it } from "vitest";
import {
  bucketKey,
  bundleLimitStatus,
  createRateLimiter,
  limitFromRate,
  upstreamLimitStatus,
} from "../src/index.js";

const clockAt = () => {
  let now = new Date("2026-12-17T12:00:00.000Z");
  return {
    clock: () => now,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
};

describe("rate limiter", () => {
  it("allows a burst, then refuses with a retry time, then refills at rate a minute", () => {
    const c = clockAt();
    const l = createRateLimiter(c.clock);
    const req = [{ key: "k", bucket: "caller" as const, limit: { rate: 60, burst: 3 } }];
    expect([l.take(req).ok, l.take(req).ok, l.take(req).ok]).toEqual([true, true, true]);
    const refused = l.take(req);
    expect(refused).toEqual({ ok: false, bucket: "caller", retryAfterSeconds: 1 });
    c.advance(1000); // 60 a minute is one a second
    expect(l.take(req).ok).toBe(true);
    expect(l.take(req).ok).toBe(false);
  });

  it("never refills past the burst", () => {
    const c = clockAt();
    const l = createRateLimiter(c.clock);
    const limit = { rate: 600, burst: 2 };
    l.take([{ key: "k", bucket: "caller", limit }]);
    c.advance(3_600_000);
    expect(l.available("k", limit)).toBe(2);
  });

  it("takes from every bucket or none, and names the one that refused", () => {
    const c = clockAt();
    const l = createRateLimiter(c.clock);
    const wide = { rate: 60, burst: 10 };
    const narrow = { rate: 6, burst: 1 };
    const both = [
      { key: "a", bucket: "caller" as const, limit: wide },
      { key: "b", bucket: "upstream" as const, limit: narrow },
    ];
    expect(l.take(both).ok).toBe(true);
    const r = l.take(both);
    expect(r).toMatchObject({ ok: false, bucket: "upstream" });
    // The refused call took nothing from the caller's bucket.
    expect(l.available("a", wide)).toBe(9);
    // 6 a minute is one every ten seconds.
    expect((r as { retryAfterSeconds: number }).retryAfterSeconds).toBe(10);
  });

  it("keeps callers apart", () => {
    const l = createRateLimiter(clockAt().clock);
    const limit = { rate: 60, burst: 1 };
    expect(l.take([{ key: bucketKey.caller("demo", "a"), bucket: "caller", limit }]).ok).toBe(true);
    expect(l.take([{ key: bucketKey.caller("demo", "b"), bucket: "caller", limit }]).ok).toBe(true);
    expect(l.take([{ key: bucketKey.caller("demo", "a"), bucket: "caller", limit }]).ok).toBe(
      false,
    );
  });

  it("clamps the tokens when the burst is lowered", () => {
    const l = createRateLimiter(clockAt().clock);
    l.take([{ key: "k", bucket: "caller", limit: { rate: 60, burst: 10 } }]);
    expect(l.available("k", { rate: 60, burst: 2 })).toBe(2);
  });
});

describe("limit status", () => {
  it("shows own limits over defaults, with the fill of the shared bucket", () => {
    const l = createRateLimiter(clockAt().clock);
    const defaults = { perCaller: limitFromRate(60), perUpstream: limitFromRate(600) };
    l.take([
      { key: bucketKey.upstream("demo"), bucket: "upstream", limit: { rate: 600, burst: 600 } },
    ]);
    const s = upstreamLimitStatus(l, "demo", { perCaller: { rate: 30, burst: 5 } }, defaults);
    expect(s.perCaller).toEqual({ rate: 30, burst: 5, source: "own" });
    expect(s.perUpstream).toMatchObject({
      rate: 600,
      burst: 600,
      source: "default",
      available: 599,
    });
    expect(upstreamLimitStatus(l, "demo", undefined, {})).toEqual({
      perCaller: null,
      perUpstream: null,
    });
  });

  it("a bundle has only its own limits", () => {
    const l = createRateLimiter(clockAt().clock);
    expect(bundleLimitStatus(l, "b", undefined)).toEqual({ perCaller: null, perUpstream: null });
    expect(bundleLimitStatus(l, "b", { perUpstream: { rate: 6, burst: 2 } }).perUpstream).toEqual({
      rate: 6,
      burst: 2,
      source: "own",
      available: 2,
    });
  });
});
