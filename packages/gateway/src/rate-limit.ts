// Token-bucket rate limits (spec 178 D4). A bucket holds up to `burst` tokens and refills at `rate`
// calls a minute; a call takes one token from every bucket that applies to it, or none. The
// buckets live in memory, per gateway process: two gateway containers each hold their own count
// (a shared store is a later card). Nothing here knows a caller's key or a message: only opaque
// bucket keys the relay builds.
import type { GatewayLimits, LimitStatus, RateLimit } from "@infra-plane/contracts";

/** Which bucket refused a call: the audit entry names it. */
export type LimitBucket = "caller" | "upstream" | "bundle-caller" | "bundle";

export interface BucketRequest {
  readonly key: string;
  readonly bucket: LimitBucket;
  readonly limit: RateLimit;
}

export type TakeResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly bucket: LimitBucket; readonly retryAfterSeconds: number };

export interface RateLimiter {
  /** Takes one token from each bucket when every one has a token; otherwise takes none. */
  take(requests: readonly BucketRequest[]): TakeResult;
  /** Tokens in a bucket now (a bucket never used is full). */
  available(key: string, limit: RateLimit): number;
}

interface State {
  tokens: number;
  at: number;
  burst: number;
}

const MAX_BUCKETS = 20_000;

export const createRateLimiter = (clock: () => Date): RateLimiter => {
  const buckets = new Map<string, State>();

  const refilled = (key: string, limit: RateLimit, now: number): State => {
    const s = buckets.get(key);
    if (!s) return { tokens: limit.burst, at: now, burst: limit.burst };
    const perMs = limit.rate / 60_000;
    // A changed burst (the operator edited the limit) clamps the tokens held.
    const tokens = Math.min(limit.burst, s.tokens + Math.max(0, now - s.at) * perMs);
    return { tokens, at: now, burst: limit.burst };
  };

  const prune = (now: number) => {
    if (buckets.size <= MAX_BUCKETS) return;
    // Drop the buckets that are full again: their state is the same as a new one.
    for (const [k, s] of buckets)
      if (s.tokens >= s.burst || now - s.at > 3_600_000) buckets.delete(k);
  };

  return {
    take(requests) {
      const now = clock().getTime();
      const next: [string, State][] = [];
      for (const r of requests) {
        const s = refilled(r.key, r.limit, now);
        if (s.tokens < 1) {
          const perSecond = r.limit.rate / 60;
          return {
            ok: false,
            bucket: r.bucket,
            retryAfterSeconds: Math.max(1, Math.ceil((1 - s.tokens) / perSecond)),
          };
        }
        next.push([r.key, { ...s, tokens: s.tokens - 1 }]);
      }
      for (const [k, s] of next) buckets.set(k, s);
      prune(now);
      return { ok: true };
    },
    available(key, limit) {
      return refilled(key, limit, clock().getTime()).tokens;
    },
  };
};

/** The bucket key of each kind; the relay and the status view must agree on them. */
export const bucketKey = {
  caller: (upstream: string, caller: string) => `caller|${upstream}|${caller}`,
  upstream: (upstream: string) => `upstream|${upstream}`,
  bundleCaller: (bundle: string, caller: string) => `bundle-caller|${bundle}|${caller}`,
  bundle: (bundle: string) => `bundle|${bundle}`,
};

/** A default of `rate` calls a minute is a bucket of the same size. */
export const limitFromRate = (rate: number | null | undefined): RateLimit | undefined =>
  rate === null || rate === undefined ? undefined : { rate, burst: rate };

export interface GatewayLimitDefaults {
  readonly perCaller?: RateLimit | undefined;
  readonly perUpstream?: RateLimit | undefined;
}

/** The limits an upstream works under, with where each came from and the whole bucket's fill. */
export const upstreamLimitStatus = (
  limiter: RateLimiter,
  name: string,
  own: GatewayLimits | undefined,
  defaults: GatewayLimitDefaults,
): LimitStatus => {
  const perCaller = own?.perCaller ?? defaults.perCaller;
  const perUpstream = own?.perUpstream ?? defaults.perUpstream;
  return {
    perCaller: perCaller ? { ...perCaller, source: own?.perCaller ? "own" : "default" } : null,
    perUpstream: perUpstream
      ? {
          ...perUpstream,
          source: own?.perUpstream ? "own" : "default",
          available: limiter.available(bucketKey.upstream(name), perUpstream),
        }
      : null,
  };
};

/** The same for a bundle: only its own limits apply (the defaults are for upstreams). */
export const bundleLimitStatus = (
  limiter: RateLimiter,
  name: string,
  own: GatewayLimits | undefined,
): LimitStatus => ({
  perCaller: own?.perCaller ? { ...own.perCaller, source: "own" } : null,
  perUpstream: own?.perUpstream
    ? {
        ...own.perUpstream,
        source: "own",
        available: limiter.available(bucketKey.bundle(name), own.perUpstream),
      }
    : null,
});
