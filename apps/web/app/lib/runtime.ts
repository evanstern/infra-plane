// The stack as the web shows it (spec 044): addresses, the pills a workload wears, and the top flag
// of a stack. Pure: no React, no fetching. Pills reuse the existing state families (no new hues):
// a workload's state wears a VM pill and its health a Verification pill, each with the runtime's
// own word as the pill's detail where the table's label differs.
import type {
  RuntimeHostState,
  StackSummary,
  WorkloadHealth,
  WorkloadState,
} from "@infra-plane/contracts";

export interface PillSpec {
  family: "VM" | "Step" | "Verification" | "Check" | "Capacity";
  state: string;
  detail?: string;
}

/** The stack key the address carries: `<host>/<stack>`. */
export const stackKey = (host: string, stack: string): string => `${host}/${stack}`;

/** `/estate/stacks/:stack`, the key URL-encoded (contracts/surfaces.md). */
export const stackAddress = (host: string, stack: string): string =>
  `/estate/stacks/${encodeURIComponent(stackKey(host, stack))}`;

/** The key back into host and stack; null when it has no host part. */
export function parseStackKey(key: string): { host: string; stack: string } | null {
  const at = key.indexOf("/");
  if (at <= 0 || at === key.length - 1) return null;
  return { host: key.slice(0, at), stack: key.slice(at + 1) };
}

/** The pill for a workload's state. */
export function workloadStatePill(state: WorkloadState): PillSpec {
  switch (state) {
    case "running":
      return { family: "VM", state: "running" };
    case "stopped":
      return { family: "VM", state: "stopped" };
    case "exited":
      return { family: "VM", state: "stopped", detail: "exited" };
    case "paused":
      return { family: "VM", state: "paused" };
    case "restarting":
      return { family: "Step", state: "running", detail: "restarting" };
    default:
      return { family: "VM", state: "unknown" };
  }
}

/** The pill for a workload's health; null when none is reported. */
export function workloadHealthPill(health: WorkloadHealth | null): PillSpec | null {
  switch (health) {
    case "healthy":
      return { family: "Verification", state: "verified", detail: "healthy" };
    case "unhealthy":
      return { family: "Verification", state: "failed", detail: "unhealthy" };
    case "starting":
      return { family: "Verification", state: "pending", detail: "starting" };
    default:
      return null;
  }
}

/**
 * The top flag of a stack from its host's summary: an unhealthy workload flags "unhealthy", a
 * workload that is not running flags "stopped"; an unreachable host flags "unknown" (the last
 * good read may be out of date). Null for a stack that is up and well.
 */
export function stackFlagPill(host: RuntimeHostState, summary: StackSummary): PillSpec | null {
  if (!host.reachable) return { family: "VM", state: "unknown" };
  if (summary.unhealthy > 0)
    return { family: "Verification", state: "failed", detail: "unhealthy" };
  if (summary.notRunning > 0) return { family: "VM", state: "stopped" };
  return null;
}

/** Whole seconds a workload has run as of `observedAt`; null when it is not running or has no start. */
export function uptimeSec(workload: {
  state: WorkloadState;
  startedAt: string | null;
  observedAt: string;
}): number | null {
  if (workload.state !== "running" || !workload.startedAt) return null;
  const ms = Date.parse(workload.observedAt) - Date.parse(workload.startedAt);
  return Number.isFinite(ms) && ms >= 0 ? Math.floor(ms / 1000) : null;
}
