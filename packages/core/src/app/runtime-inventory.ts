// Runtime inventory service (spec 044, research R6): polls every configured workload-runtime
// host on one interval (default 30 s), keeps the last good state per host with `readAt` and a
// redacted `error`, and publishes changes like the VM inventory service. Stacks are derived here
// from workloads; volumes and networks exist only when the host declares them. Pages read this
// snapshot; logs and actions go to the adapter directly.
import { redactSecrets } from "../domain/redact.js";
import { isPortError } from "../ports/errors.js";
import type {
  RuntimeCapabilities,
  RuntimeNetwork,
  RuntimeVolume,
  Workload,
  WorkloadRuntimePort,
} from "../ports/workload-runtime.js";
import { UNGROUPED_STACK } from "../ports/workload-runtime.js";

export interface RuntimeHostConfig {
  readonly port: WorkloadRuntimePort;
  /** The VM the host runs on, when placed on one. */
  readonly vmid?: number | null;
}

export interface RuntimeStackSummary {
  readonly name: string;
  readonly workloads: number;
  readonly running: number;
  readonly notRunning: number;
  readonly unhealthy: number;
}

export interface RuntimeHostSnapshot {
  readonly name: string;
  readonly kind: string;
  readonly vmid: number | null;
  readonly capabilities: RuntimeCapabilities;
  /** True when the last poll succeeded. */
  readonly reachable: boolean;
  /** Time of the last good read; null before the first one. */
  readonly readAt: Date | null;
  /** Redacted reason of the last failed poll; null after a good one. */
  readonly error: string | null;
  readonly stacks: readonly RuntimeStackSummary[];
}

export interface RuntimeStackDetail {
  readonly host: string;
  readonly name: string;
  readonly vmid: number | null;
  readonly reachable: boolean;
  readonly readAt: Date | null;
  readonly error: string | null;
  readonly workloads: readonly Workload[];
  /** Absent when the host does not declare volumes. */
  readonly volumes?: readonly RuntimeVolume[];
  /** Absent when the host does not declare networks. */
  readonly networks?: readonly RuntimeNetwork[];
}

export type RuntimeInventoryChange =
  | {
      readonly kind: "workload-added" | "workload-removed" | "workload-changed";
      readonly workload: Workload;
    }
  | { readonly kind: "host-reachable"; readonly host: string; readonly reachable: boolean };

export interface RuntimeInventoryEvent {
  readonly host: string;
  /** Never empty: an event exists only when something changed. */
  readonly changes: readonly RuntimeInventoryChange[];
}

export type RuntimeInventoryListener = (event: RuntimeInventoryEvent) => void;

/** What the gate needs to reach a host's runtime. */
export interface RuntimeEntry {
  readonly port: WorkloadRuntimePort;
  readonly vmid: number | null;
}

export interface RuntimeInventoryService {
  /** Starts the poll loop (and an immediate first poll). Idempotent. */
  start(): void;
  stop(): void;
  hosts(): readonly RuntimeHostSnapshot[];
  host(name: string): RuntimeHostSnapshot | null;
  /** Null when the host or the stack is unknown (a host that was never read has no stacks). */
  stack(host: string, stack: string): RuntimeStackDetail | null;
  subscribe(listener: RuntimeInventoryListener): () => void;
  /** Polls every host now (joining a poll in flight) and resolves when the state is updated. */
  refreshNow(): Promise<void>;
  /** Host name to its port and VM placement: the gate's `runtimes` option. */
  runtimes(): ReadonlyMap<string, RuntimeEntry>;
}

export interface RuntimeInventoryOptions {
  readonly clock: () => Date;
  readonly setTimer?: (fn: () => void, ms: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
  /** Default 30 000 ms (IP_RUNTIME_POLL_SECONDS). */
  readonly intervalMs?: number;
}

interface HostState {
  readonly entry: RuntimeEntry;
  workloads: Workload[];
  volumes: RuntimeVolume[] | null;
  networks: RuntimeNetwork[] | null;
  capabilities: RuntimeCapabilities;
  reachable: boolean;
  readAt: Date | null;
  error: string | null;
}

/** Workloads compare by content; `observedAt` moves on every read and is not a change. */
const signature = (w: Workload): string => JSON.stringify({ ...w, observedAt: null });

const errText = (e: unknown): string =>
  redactSecrets(e instanceof Error ? e.message : String(e)).slice(0, 500);

const summarize = (workloads: readonly Workload[]): RuntimeStackSummary[] => {
  const byStack = new Map<string, Workload[]>();
  for (const w of workloads) byStack.set(w.stack, [...(byStack.get(w.stack) ?? []), w]);
  return [...byStack]
    .map(([name, ws]) => {
      const running = ws.filter((w) => w.state === "running").length;
      return {
        name,
        workloads: ws.length,
        running,
        notRunning: ws.length - running,
        unhealthy: ws.filter((w) => w.health === "unhealthy").length,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
};

export const createRuntimeInventoryService = (
  configs: readonly RuntimeHostConfig[],
  opts: RuntimeInventoryOptions,
): RuntimeInventoryService => {
  const intervalMs = opts.intervalMs ?? 30_000;
  const setTimer =
    opts.setTimer ??
    ((fn, ms) => {
      const handle = setTimeout(fn, ms);
      handle.unref();
      return handle;
    });
  const clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h as NodeJS.Timeout));

  const states = new Map<string, HostState>();
  for (const c of configs) {
    if (states.has(c.port.name)) throw new Error(`duplicate runtime host name: ${c.port.name}`);
    states.set(c.port.name, {
      entry: { port: c.port, vmid: c.vmid ?? null },
      workloads: [],
      volumes: null,
      networks: null,
      capabilities: c.port.capabilities(),
      reachable: false,
      readAt: null,
      error: null,
    });
  }

  let running = false;
  let timer: unknown = null;
  let inflight: Promise<void> | null = null;
  const listeners = new Set<RuntimeInventoryListener>();

  const snapshotOf = (s: HostState): RuntimeHostSnapshot => ({
    name: s.entry.port.name,
    kind: s.entry.port.kind,
    vmid: s.entry.vmid,
    capabilities: s.capabilities,
    reachable: s.reachable,
    readAt: s.readAt,
    error: s.error,
    stacks: [...summarize(s.workloads), ...extraStacks(s)],
  });

  /** Volumes or networks no workload of any stack uses live under `ungrouped`. */
  const extraStacks = (s: HostState): RuntimeStackSummary[] => {
    if (s.workloads.some((w) => w.stack === UNGROUPED_STACK)) return [];
    const orphan =
      (s.volumes ?? []).some(
        (v) =>
          !attached(
            s,
            v.mounts.map((m) => m.workloadId),
          ),
      ) || (s.networks ?? []).some((n) => !attached(s, n.workloadIds));
    return orphan
      ? [{ name: UNGROUPED_STACK, workloads: 0, running: 0, notRunning: 0, unhealthy: 0 }]
      : [];
  };

  const attached = (s: HostState, ids: readonly string[]): boolean =>
    ids.some((id) => s.workloads.some((w) => w.id === id));

  const emit = (event: RuntimeInventoryEvent): void => {
    if (event.changes.length === 0) return;
    for (const l of [...listeners]) {
      try {
        l(event);
      } catch {
        // A broken listener must not stop the poll or the other listeners.
      }
    }
  };

  const pollHost = async (s: HostState): Promise<void> => {
    const port = s.entry.port;
    const changes: RuntimeInventoryChange[] = [];
    const wasReachable = s.reachable;
    try {
      const caps = port.capabilities();
      const workloads = await port.listWorkloads();
      // A section the host does not offer (or the relay refuses) is absent, not a failure.
      const optional = async <T>(on: boolean, read: () => Promise<T[]>): Promise<T[] | null> => {
        if (!on) return null;
        try {
          return await read();
        } catch (e) {
          if (isPortError(e, "Unsupported")) return null;
          throw e;
        }
      };
      const volumes = await optional(caps.volumes, () => port.listVolumes());
      const networks = await optional(caps.networks, () => port.listNetworks());
      const before = new Map(s.workloads.map((w) => [w.id, w]));
      const after = new Map(workloads.map((w) => [w.id, w]));
      for (const [id, w] of after) {
        const old = before.get(id);
        if (!old) changes.push({ kind: "workload-added", workload: w });
        else if (signature(old) !== signature(w))
          changes.push({ kind: "workload-changed", workload: w });
      }
      for (const [id, w] of before) {
        if (!after.has(id)) changes.push({ kind: "workload-removed", workload: w });
      }
      s.workloads = workloads;
      s.volumes = volumes;
      s.networks = networks;
      s.capabilities = caps;
      s.reachable = true;
      s.readAt = opts.clock();
      s.error = null;
    } catch (e) {
      s.reachable = false;
      s.error = errText(e);
    }
    if (s.reachable !== wasReachable) {
      changes.push({ kind: "host-reachable", host: port.name, reachable: s.reachable });
    }
    emit({ host: port.name, changes });
  };

  const schedule = (): void => {
    if (timer !== null) clearTimer(timer);
    timer = null;
    if (!running) return;
    timer = setTimer(() => {
      timer = null;
      void refreshNow();
    }, intervalMs);
  };

  const refreshNow = (): Promise<void> => {
    inflight ??= Promise.all([...states.values()].map(pollHost))
      .then(() => undefined)
      .finally(() => {
        inflight = null;
        schedule();
      });
    return inflight;
  };

  return {
    start() {
      if (running) return;
      running = true;
      void refreshNow();
    },
    stop() {
      running = false;
      if (timer !== null) clearTimer(timer);
      timer = null;
    },
    hosts: () => [...states.values()].map(snapshotOf),
    host: (name) => {
      const s = states.get(name);
      return s ? snapshotOf(s) : null;
    },
    stack(host, stack) {
      const s = states.get(host);
      if (!s) return null;
      const workloads = s.workloads.filter((w) => w.stack === stack);
      const ids = new Set(workloads.map((w) => w.id));
      const inStack = (used: readonly string[]): boolean =>
        used.some((id) => ids.has(id)) || (stack === UNGROUPED_STACK && !attached(s, used));
      const volumes = s.volumes?.filter((v) => inStack(v.mounts.map((m) => m.workloadId)));
      const networks = s.networks?.filter((n) => inStack(n.workloadIds));
      const known =
        workloads.length > 0 ||
        (stack === UNGROUPED_STACK && ((volumes?.length ?? 0) > 0 || (networks?.length ?? 0) > 0));
      if (!known) return null;
      return {
        host,
        name: stack,
        vmid: s.entry.vmid,
        reachable: s.reachable,
        readAt: s.readAt,
        error: s.error,
        workloads,
        ...(volumes ? { volumes } : {}),
        ...(networks ? { networks } : {}),
      };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    refreshNow,
    runtimes: () => new Map([...states].map(([name, s]) => [name, s.entry])),
  };
};
