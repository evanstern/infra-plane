// Readiness (spec 022, OC-4): probes the model gateway and Akashic, maps each result to a check
// word, and caches the whole result. The body carries words only: no URL, host, key or error text.
import { isPortError } from "@infra-plane/core";
import type { QaProbes } from "./qa-wiring.js";

export const READY_PROBE_DEADLINE_MS = 2000;
export const READY_CACHE_MS = 30_000;

export type CheckWord = "ok" | "unreachable" | "unauthorized" | "not-configured";

export interface Readiness {
  readonly ready: boolean;
  readonly checks: { readonly gateway: CheckWord; readonly akashic: CheckWord };
}

const runCheck = async (probe: QaProbes["gateway"], clock: () => Date): Promise<CheckWord> => {
  if (!probe) return "not-configured";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Date(clock().getTime() + READY_PROBE_DEADLINE_MS);
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("deadline")), READY_PROBE_DEADLINE_MS);
  });
  try {
    await Promise.race([probe(deadline), timeout]);
    return "ok";
  } catch (err) {
    return isPortError(err, "Forbidden") ? "unauthorized" : "unreachable";
  } finally {
    clearTimeout(timer);
  }
};

/** Runs both probes, caches the whole result for 30 s on the injected clock, and shares one in-flight run. */
export const readiness = (probes: QaProbes, clock: () => Date): (() => Promise<Readiness>) => {
  let cached: { at: number; value: Readiness } | null = null;
  let inflight: Promise<Readiness> | null = null;
  return () => {
    const now = clock().getTime();
    if (cached && now >= cached.at && now - cached.at < READY_CACHE_MS) {
      return Promise.resolve(cached.value);
    }
    if (inflight) return inflight;
    inflight = Promise.all([runCheck(probes.gateway, clock), runCheck(probes.akashic, clock)])
      .then(([gateway, akashic]): Readiness => {
        const present = [gateway, akashic].filter((w) => w !== "not-configured");
        return { ready: present.every((w) => w === "ok"), checks: { gateway, akashic } };
      })
      .then((value) => {
        cached = { at: clock().getTime(), value };
        return value;
      })
      .finally(() => {
        inflight = null;
      });
    return inflight;
  };
};
