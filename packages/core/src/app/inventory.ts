// Inventory service (T047, research R8): one shared poll of the hypervisor port, a cache of the
// last good read with `confirmedAt`, diff events for subscribers, and the staleness rule (FR-006).
//
// The poll runs every `activeIntervalMs` while at least one subscriber listens and every
// `idleIntervalMs` otherwise. The cache is stale after `staleAfterFailures` consecutive failed
// polls, or when the last good read is `staleAfterMs` old. A good read clears both.
import type { HvNode, HypervisorPort, Vm } from "../ports/hypervisor.js";

export interface InventorySnapshot {
  readonly nodes: readonly HvNode[];
  readonly vms: readonly Vm[];
  /** Time of the last good read; null before the first one. */
  readonly confirmedAt: Date | null;
  /** True when the data can no longer be trusted: actions must stay hidden. */
  readonly stale: boolean;
}

export type InventoryChange =
  | { readonly kind: "node-added" | "node-removed" | "node-changed"; readonly node: HvNode }
  | { readonly kind: "vm-added" | "vm-removed" | "vm-changed"; readonly vm: Vm }
  | { readonly kind: "stale"; readonly stale: boolean };

export interface InventoryEvent {
  readonly snapshot: InventorySnapshot;
  /** Never empty: an event exists only when something changed. */
  readonly changes: readonly InventoryChange[];
}

export type InventoryListener = (event: InventoryEvent) => void;

export interface InventoryService {
  /** Starts the poll loop (and an immediate first poll). Idempotent. */
  start(): void;
  /** Stops the loop. Subscribers stay registered. */
  stop(): void;
  snapshot(): InventorySnapshot;
  /** The first call of an idle service switches the poll to the active interval. */
  subscribe(listener: InventoryListener): () => void;
  /** Polls now (joining a poll already in flight) and resolves when the cache is updated. */
  refreshNow(): Promise<void>;
}

export interface InventoryOptions {
  readonly clock: () => Date;
  readonly setTimer?: (fn: () => void, ms: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
  readonly activeIntervalMs?: number;
  readonly idleIntervalMs?: number;
  readonly staleAfterFailures?: number;
  readonly staleAfterMs?: number;
}

const vmKey = (vm: Vm): string => `${vm.ref.node}/${vm.ref.vmid}`;

/** VMs compare by content; `observedAt` moves on every read and is not a change. */
const vmSignature = (vm: Vm): string => JSON.stringify({ ...vm, observedAt: null });

const diffBy = <T>(
  before: readonly T[],
  after: readonly T[],
  key: (t: T) => string,
  signature: (t: T) => string,
): { added: T[]; removed: T[]; changed: T[] } => {
  const prev = new Map(before.map((t) => [key(t), t]));
  const next = new Map(after.map((t) => [key(t), t]));
  const added: T[] = [];
  const changed: T[] = [];
  for (const [k, t] of next) {
    const old = prev.get(k);
    if (!old) added.push(t);
    else if (signature(old) !== signature(t)) changed.push(t);
  }
  const removed = [...prev].filter(([k]) => !next.has(k)).map(([, t]) => t);
  return { added, removed, changed };
};

export const createInventoryService = (
  hv: HypervisorPort,
  opts: InventoryOptions,
): InventoryService => {
  const activeMs = opts.activeIntervalMs ?? 5000;
  const idleMs = opts.idleIntervalMs ?? 60000;
  const maxFailures = opts.staleAfterFailures ?? 3;
  const staleAfterMs = opts.staleAfterMs ?? 20000;
  const setTimer =
    opts.setTimer ??
    ((fn, ms) => {
      const handle = setTimeout(fn, ms);
      handle.unref();
      return handle;
    });
  const clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h as NodeJS.Timeout));

  let nodes: readonly HvNode[] = [];
  let vms: readonly Vm[] = [];
  let confirmedAt: Date | null = null;
  let failures = 0;
  let lastPollAt: number | null = null;
  let lastStale = true;
  let running = false;
  let timer: unknown = null;
  let inflight: Promise<void> | null = null;
  const listeners = new Set<InventoryListener>();

  const isStale = (): boolean =>
    confirmedAt === null ||
    failures >= maxFailures ||
    opts.clock().getTime() - confirmedAt.getTime() >= staleAfterMs;

  const snapshot = (): InventorySnapshot => ({ nodes, vms, confirmedAt, stale: isStale() });

  const emit = (changes: InventoryChange[]): void => {
    if (changes.length === 0) return;
    const event: InventoryEvent = { snapshot: snapshot(), changes };
    for (const l of [...listeners]) {
      try {
        l(event);
      } catch {
        // A broken listener must not stop the poll or the other listeners.
      }
    }
  };

  const intervalMs = (): number => (listeners.size > 0 ? activeMs : idleMs);

  const schedule = (): void => {
    if (timer !== null) clearTimer(timer);
    timer = null;
    if (!running) return;
    const elapsed = lastPollAt === null ? Infinity : opts.clock().getTime() - lastPollAt;
    const delay = Math.max(0, intervalMs() - elapsed);
    timer = setTimer(() => {
      timer = null;
      void refreshNow();
    }, delay);
  };

  const poll = async (): Promise<void> => {
    const changes: InventoryChange[] = [];
    try {
      const [newNodes, newVms] = await Promise.all([hv.listNodes(), hv.listVms()]);
      const n = diffBy(
        nodes,
        newNodes,
        (x) => x.id,
        (x) => JSON.stringify(x),
      );
      const v = diffBy(vms, newVms, vmKey, vmSignature);
      for (const node of n.added) changes.push({ kind: "node-added", node });
      for (const node of n.removed) changes.push({ kind: "node-removed", node });
      for (const node of n.changed) changes.push({ kind: "node-changed", node });
      for (const vm of v.added) changes.push({ kind: "vm-added", vm });
      for (const vm of v.removed) changes.push({ kind: "vm-removed", vm });
      for (const vm of v.changed) changes.push({ kind: "vm-changed", vm });
      nodes = newNodes;
      vms = newVms;
      confirmedAt = opts.clock();
      failures = 0;
    } catch {
      failures += 1;
    }
    lastPollAt = opts.clock().getTime();
    const stale = isStale();
    if (stale !== lastStale) {
      lastStale = stale;
      changes.push({ kind: "stale", stale });
    }
    emit(changes);
  };

  const refreshNow = (): Promise<void> => {
    inflight ??= poll().finally(() => {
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
    snapshot,
    subscribe(listener) {
      listeners.add(listener);
      if (listeners.size === 1 && inflight === null) schedule();
      return () => {
        if (!listeners.delete(listener)) return;
        if (listeners.size === 0 && inflight === null) schedule();
      };
    },
    refreshNow,
  };
};
