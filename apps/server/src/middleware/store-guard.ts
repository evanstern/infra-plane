// Record-store guard (T034): while store.ping() fails, every request except /healthz and /readyz gets
// 503 `store-unavailable` (the error envelope). The ping result is cached for at most 2 s, on
// the injected clock, and concurrent requests share one in-flight ping.

import { sendError } from "@infra-plane/api";
import type { RecordStorePort } from "@infra-plane/core";
import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../env.js";

export const PING_CACHE_MS = 2000;

export type Probe = () => Promise<boolean>;

/** Caches an async liveness check for `ttlMs`, sharing in-flight calls. Failures count as false. */
export const cachedProbe = (
  check: () => Promise<boolean>,
  clock: () => Date,
  ttlMs = PING_CACHE_MS,
): Probe => {
  let cached: { at: number; ok: boolean } | null = null;
  let inflight: Promise<boolean> | null = null;
  return () => {
    const now = clock().getTime();
    if (cached && now - cached.at < ttlMs && now >= cached.at) return Promise.resolve(cached.ok);
    if (inflight) return inflight;
    inflight = check()
      .catch(() => false)
      .then((ok) => {
        cached = { at: clock().getTime(), ok };
        inflight = null;
        return ok;
      });
    return inflight;
  };
};

export const storeProbe = (store: RecordStorePort, clock: () => Date): Probe =>
  cachedProbe(() => store.ping(), clock);

export const storeGuard =
  (probe: Probe): MiddlewareHandler<AppEnv> =>
  async (c, next) => {
    if (!(await probe())) return sendError(c, "store-unavailable");
    await next();
  };
