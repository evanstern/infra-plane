// The host-housekeeping service (ADR-0093, spec 110): reads the configured housekeeping instances
// on one interval, keeps the last read of each node, turns the facts into checks (updates, each
// physical disk, the firewall) and serves them as a `CheckSourcePort` the health service joins, and
// as a view the node Overview reads. Nothing about a host is stored (ADR-0007): every view is
// computed from the last reads. The one write, the package-list refresh, runs only through the
// write gate; this service only hands the gate the port and a fresh read.
import {
  type HousekeepingCheckState,
  type HousekeepingCheckView,
  type HousekeepingDiskView,
  MAX_HOUSEKEEPING_UPDATES,
  type NodeHousekeepingView,
} from "@infra-plane/contracts";
import { redactSecrets } from "../../domain/redact.js";
import type { CheckResult, CheckSourcePort, SourceCheck } from "../../ports/check-source.js";
import { isPortError } from "../../ports/errors.js";
import type {
  HostHousekeepingPort,
  HousekeepingDisk,
  HousekeepingFirewall,
  PendingUpdates,
} from "../../ports/host-housekeeping.js";

export const HOUSEKEEPING_SOURCE_NAME = "housekeeping";

const DAY_MS = 86_400_000;
const MAX_RESULTS = 50;

export interface HousekeepingServiceOptions {
  readonly clock: () => Date;
  readonly instances: readonly HostHousekeepingPort[];
  /** A disk at or above this percent of rated life used is degraded. Default 80. */
  readonly wearoutPct?: number;
  /** A security update pending longer than this many days makes the updates check degraded. Default 7. */
  readonly securityGraceDays?: number;
  /** Poll interval. Default 60 000 ms. */
  readonly intervalMs?: number;
  /** Time one read may take. Default 15 000 ms. */
  readonly readTimeoutMs?: number;
  readonly setTimer?: (fn: () => void, ms: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
}

export interface HousekeepingService {
  /** Starts the poll loop (and an immediate first poll). Idempotent. */
  start(): void;
  stop(): void;
  /** Reads every instance now (joining a read in flight). */
  refreshNow(): Promise<void>;
  /** Every node the instances reported, by instance then node. */
  nodes(): NodeHousekeepingView[];
  /** One node, or null when no instance reported it. */
  node(node: string): NodeHousekeepingView | null;
  checkSource(): CheckSourcePort;
  /** The port that serves a node, reading once if no node is known yet; null when none does. */
  portFor(node: string): Promise<{ readonly port: HostHousekeepingPort } | null>;
  /** A fresh read of one node's pending updates, folded into the cached view. */
  readPending(node: string, deadline: Date): Promise<PendingUpdates>;
  /** Reads one node again now (after a refresh of its package lists). Never throws. */
  rereadNode(node: string): Promise<void>;
}

interface Part<T> {
  value: T | null;
  at: Date | null;
  /** A port error code, or null when the last read succeeded. */
  error: string | null;
  /** The reason a refused read gave (a `Forbidden` message naming the missing right), or null. */
  reason: string | null;
}

interface NodeState {
  readonly port: HostHousekeepingPort;
  readonly node: string;
  readonly updates: Part<PendingUpdates>;
  readonly disks: Part<HousekeepingDisk[]>;
  readonly firewall: Part<HousekeepingFirewall>;
}

const part = <T>(): Part<T> => ({ value: null, at: null, error: null, reason: null });

const errCode = (e: unknown): string => (isPortError(e) ? e.code : "Unreachable");

/**
 * The message of a refused read: an adapter that knows why it was refused says so (it names the
 * missing right). Other errors keep only their code, as their messages can carry transport detail.
 */
const errReason = (e: unknown): string | null =>
  isPortError(e, "Forbidden") && e.message !== "" ? e.message : null;

/** `<what> could not be read: <reason>` when the adapter gave one, else `... (<code>)`. */
const unreadable = (what: string, p: { error: string | null; reason: string | null }): string =>
  p.reason !== null
    ? `${what} could not be read: ${p.reason}`
    : `${what} could not be read (${p.error ?? "not read yet"})`;

/** `/dev/sda` is `sda`; a device with more slashes keeps them as `!`, so the id has one `/` per level. */
const deviceSlug = (device: string): string => device.replace(/^\/dev\//, "").replaceAll("/", "!");

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;

export const createHousekeepingService = (
  opts: HousekeepingServiceOptions,
): HousekeepingService => {
  const clock = opts.clock;
  const wearoutLimit = opts.wearoutPct ?? 80;
  const graceDays = opts.securityGraceDays ?? 7;
  const intervalMs = opts.intervalMs ?? 60_000;
  const readTimeoutMs = opts.readTimeoutMs ?? 15_000;
  const setTimer =
    opts.setTimer ??
    ((fn, ms) => {
      const handle = setTimeout(fn, ms);
      handle.unref();
      return handle;
    });
  const clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h as NodeJS.Timeout));

  const names = new Set<string>();
  for (const port of opts.instances) {
    if (names.has(port.instance)) {
      throw new Error(`duplicate housekeeping instance name: ${port.instance}`);
    }
    names.add(port.instance);
  }

  const states = new Map<string, NodeState>();
  const stateKey = (instance: string, node: string): string => `${instance}/${node}`;
  /** When each pending security package (name and version) was first seen, by node. In memory. */
  const securitySeen = new Map<string, Map<string, Date>>();
  /** Check results by check id, newest first. */
  const results = new Map<string, CheckResult[]>();
  const record = (id: string, r: CheckResult): void => {
    const list = results.get(id) ?? [];
    list.unshift(r);
    if (list.length > MAX_RESULTS) list.length = MAX_RESULTS;
    results.set(id, list);
  };

  // ---- evaluation ---------------------------------------------------------------------------

  const securitySince = (s: NodeState): Date | null => {
    const seen = securitySeen.get(stateKey(s.port.instance, s.node));
    if (!seen || seen.size === 0) return null;
    return [...seen.values()].reduce((a, b) => (a.getTime() <= b.getTime() ? a : b));
  };

  interface Evaluated {
    readonly id: string;
    readonly name: string;
    readonly state: HousekeepingCheckState;
    readonly detail: string;
    readonly at: Date | null;
  }

  const evaluate = (s: NodeState): Evaluated[] => {
    const base = `housekeeping:${s.port.instance}/${s.node}`;
    const caps = s.port.capabilities();
    const out: Evaluated[] = [];

    if (caps.updates) {
      const id = `${base}/updates`;
      const u = s.updates;
      if (u.error !== null || u.value === null) {
        out.push({
          id,
          name: "updates",
          state: "unknown",
          detail: unreadable("the pending updates", u),
          at: u.at,
        });
      } else {
        const pending = u.value.packages.length;
        const security = u.value.packages.filter((p) => p.security).length;
        const since = securitySince(s);
        const late =
          security > 0 &&
          since !== null &&
          clock().getTime() - since.getTime() > graceDays * DAY_MS;
        out.push({
          id,
          name: "updates",
          state: late ? "degraded" : "up",
          detail: late
            ? `${plural(security, "security update")} pending for more than ${plural(graceDays, "day")} (${pending} pending)`
            : `${pending} pending (${security} security)`,
          at: u.at,
        });
      }
    }

    if (caps.disks) {
      const d = s.disks;
      if (d.error !== null || d.value === null) {
        // No disk is known, so there is no per-disk check to mark unknown.
        for (const prev of diskIdsOf(s)) {
          out.push({
            id: prev,
            name: `disk ${prev.split("/disk/")[1] ?? ""}`,
            state: "unknown",
            detail: unreadable("the disks", d),
            at: d.at,
          });
        }
      } else {
        for (const disk of d.value) {
          const { state, detail } = diskState(disk);
          out.push({
            id: `${base}/disk/${deviceSlug(disk.device)}`,
            name: `disk ${disk.device}`,
            state,
            detail,
            at: d.at,
          });
        }
      }
    }

    if (caps.firewall) {
      const id = `${base}/firewall`;
      const f = s.firewall;
      if (f.error !== null || f.value === null) {
        out.push({
          id,
          name: "firewall",
          state: "unknown",
          detail: unreadable("the firewall state", f),
          at: f.at,
        });
      } else {
        const off: string[] = [];
        if (f.value.cluster === false) off.push("cluster");
        if (f.value.node === false) off.push("node");
        out.push({
          id,
          name: "firewall",
          state: off.length > 0 ? "degraded" : "up",
          detail:
            off.length > 0
              ? `the ${off.join(" and ")} firewall is off`
              : `firewall on (cluster ${onOff(f.value.cluster)}, node ${onOff(f.value.node)})`,
          at: f.at,
        });
      }
    }
    return out;
  };

  const onOff = (v: boolean | null): string => (v === null ? "unknown" : v ? "on" : "off");

  /** Disk ids a node had before a failed read, so each goes unknown instead of vanishing. */
  const knownDisks = new Map<string, string[]>();
  const diskIdsOf = (s: NodeState): string[] =>
    knownDisks.get(stateKey(s.port.instance, s.node)) ?? [];

  const diskState = (disk: HousekeepingDisk): { state: HousekeepingCheckState; detail: string } => {
    if (disk.smart === "failed") {
      return { state: "down", detail: `${disk.device} reports a failed SMART state` };
    }
    if (disk.wearoutPct !== null && disk.wearoutPct >= wearoutLimit) {
      return {
        state: "degraded",
        detail: `${disk.device} has used ${disk.wearoutPct}% of its rated life (limit ${wearoutLimit}%)`,
      };
    }
    const wear = disk.wearoutPct === null ? "wearout not reported" : `${disk.wearoutPct}% worn`;
    const smart = disk.smart === "passed" ? "SMART passed" : "SMART state not reported";
    return { state: "up", detail: `${disk.device}: ${smart}, ${wear}` };
  };

  // ---- reads --------------------------------------------------------------------------------

  const noteSecurity = (s: NodeState, u: PendingUpdates): void => {
    const key = stateKey(s.port.instance, s.node);
    const prev = securitySeen.get(key) ?? new Map<string, Date>();
    const next = new Map<string, Date>();
    for (const p of u.packages) {
      if (!p.security) continue;
      const k = `${p.name}\t${p.newVersion}`;
      next.set(k, prev.get(k) ?? u.at);
    }
    securitySeen.set(key, next);
  };

  const readPart = async <T>(
    p: Part<T>,
    enabled: boolean,
    read: () => Promise<T>,
    at: (v: T) => Date,
  ): Promise<void> => {
    if (!enabled) return;
    try {
      const v = await read();
      p.value = v;
      p.at = at(v);
      p.error = null;
      p.reason = null;
    } catch (e) {
      p.error = errCode(e);
      p.reason = errReason(e);
      p.at = clock();
    }
  };

  const pollNode = async (s: NodeState): Promise<void> => {
    const deadline = new Date(clock().getTime() + readTimeoutMs);
    const caps = s.port.capabilities();
    await Promise.all([
      readPart(
        s.updates,
        caps.updates,
        () => s.port.pendingUpdates(s.node, deadline),
        (v) => v.at,
      ),
      readPart(
        s.disks,
        caps.disks,
        () => s.port.disks(s.node, deadline),
        () => clock(),
      ),
      readPart(
        s.firewall,
        caps.firewall,
        () => s.port.firewall(s.node, deadline),
        (v) => v.at,
      ),
    ]);
    if (s.updates.value !== null && s.updates.error === null) noteSecurity(s, s.updates.value);
    const key = stateKey(s.port.instance, s.node);
    if (s.disks.value !== null && s.disks.error === null) {
      knownDisks.set(
        key,
        s.disks.value.map(
          (d) => `housekeeping:${s.port.instance}/${s.node}/disk/${deviceSlug(d.device)}`,
        ),
      );
    }
    for (const e of evaluate(s)) {
      // A part that could not be read is no result at all: the check goes silent in time and the
      // view says why. A degraded or down state is a failing result the health service counts.
      if (e.state === "unknown" || e.at === null) continue;
      record(e.id, {
        at: e.at,
        success: e.state === "up",
        durationMs: null,
        failedConditions: [],
        error: e.state === "up" ? null : `${e.state}: ${e.detail}`,
      });
    }
  };

  const pollInstance = async (port: HostHousekeepingPort): Promise<void> => {
    let nodes: string[];
    try {
      nodes = await port.listNodes(new Date(clock().getTime() + readTimeoutMs));
    } catch {
      // The nodes last seen stay; their parts go unknown on the next failing read.
      for (const s of states.values()) {
        if (s.port !== port) continue;
        for (const p of [s.updates, s.disks, s.firewall]) {
          p.error = "Unreachable";
          p.reason = null;
          p.at = clock();
        }
      }
      return;
    }
    for (const node of nodes) {
      const key = stateKey(port.instance, node);
      let s = states.get(key);
      if (!s) {
        s = { port, node, updates: part(), disks: part(), firewall: part() };
        states.set(key, s);
      }
      await pollNode(s);
    }
  };

  let inFlight: Promise<void> | null = null;
  const refreshNow = (): Promise<void> => {
    inFlight ??= (async () => {
      for (const port of opts.instances) await pollInstance(port);
    })().finally(() => {
      inFlight = null;
    });
    return inFlight;
  };

  let running = false;
  let timer: unknown = null;
  const schedule = (): void => {
    if (!running) return;
    timer = setTimer(() => {
      void refreshNow().finally(schedule);
    }, intervalMs);
  };

  // ---- views --------------------------------------------------------------------------------

  const viewOf = (s: NodeState): NodeHousekeepingView => {
    const evaluated = evaluate(s);
    const stateById = new Map(evaluated.map((e) => [e.id, e]));
    const base = `housekeeping:${s.port.instance}/${s.node}`;
    const u = s.updates.value;
    const sorted = u ? [...u.packages].sort((a, b) => a.name.localeCompare(b.name)) : [];
    const since = securitySince(s);
    const readAts = [s.updates, s.disks, s.firewall]
      .filter((p) => p.error === null && p.at !== null)
      .map((p) => (p.at as Date).getTime());
    const checks: HousekeepingCheckView[] = evaluated.map((e) => ({
      id: e.id,
      name: e.name,
      state: e.state,
      detail: redactSecrets(e.detail),
    }));
    const disks: HousekeepingDiskView[] | null =
      s.disks.value === null
        ? null
        : s.disks.value.map((d) => ({
            device: d.device,
            model: d.model,
            kind: d.kind,
            sizeBytes: d.sizeBytes,
            smart: d.smart,
            wearoutPct: d.wearoutPct,
            state: stateById.get(`${base}/disk/${deviceSlug(d.device)}`)?.state ?? "unknown",
          }));
    return {
      instance: s.port.instance,
      node: s.node,
      readAt: readAts.length === 0 ? null : new Date(Math.max(...readAts)).toISOString(),
      updates: u
        ? {
            pending: u.packages.length,
            security: u.packages.filter((p) => p.security).length,
            packages: sorted.slice(0, MAX_HOUSEKEEPING_UPDATES).map((p) => ({ ...p })),
            truncated: sorted.length > MAX_HOUSEKEEPING_UPDATES,
            securitySince: since?.toISOString() ?? null,
          }
        : null,
      disks,
      firewall: s.firewall.value
        ? { cluster: s.firewall.value.cluster, node: s.firewall.value.node }
        : null,
      checks,
      canRefresh: s.port.capabilities().refreshUpdates,
      wearoutPct: wearoutLimit,
      securityGraceDays: graceDays,
    };
  };

  const sortedStates = (): NodeState[] =>
    [...states.values()].sort(
      (a, b) => a.port.instance.localeCompare(b.port.instance) || a.node.localeCompare(b.node),
    );

  // ---- the check source ---------------------------------------------------------------------

  const intervalSec = Math.round(intervalMs / 1000);
  const checkSource: CheckSourcePort = {
    name: HOUSEKEEPING_SOURCE_NAME,
    kind: "housekeeping",
    capabilities: () => ({ conditions: false, interval: true, history: true }),
    listChecks: async (): Promise<SourceCheck[]> =>
      sortedStates().flatMap((s) =>
        evaluate(s).map((e) => ({
          id: e.id,
          group: `${s.port.instance}/${s.node}`,
          name: e.name,
          kind: "other" as const,
          intervalSec,
          results: [...(results.get(e.id) ?? [])],
          entity: `node:${s.node}`,
        })),
      ),
  };

  const findState = (node: string): NodeState | undefined =>
    sortedStates().find((s) => s.node === node);

  return {
    start() {
      if (running) return;
      running = true;
      void refreshNow().finally(schedule);
    },
    stop() {
      running = false;
      if (timer !== null) clearTimer(timer);
      timer = null;
    },
    refreshNow,
    nodes: () => sortedStates().map(viewOf),
    node(node) {
      const s = findState(node);
      return s ? viewOf(s) : null;
    },
    checkSource: () => checkSource,

    async portFor(node) {
      let s = findState(node);
      if (!s) {
        await refreshNow();
        s = findState(node);
      }
      return s ? { port: s.port } : null;
    },

    async readPending(node, deadline) {
      const s = findState(node);
      if (!s) throw new Error(`no housekeeping node ${node}`);
      const u = await s.port.pendingUpdates(node, deadline);
      s.updates.value = u;
      s.updates.at = u.at;
      s.updates.error = null;
      s.updates.reason = null;
      noteSecurity(s, u);
      return u;
    },

    async rereadNode(node) {
      const s = findState(node);
      if (!s) return;
      try {
        await pollNode(s);
      } catch {
        // a read that fails here is the next poll's to report
      }
    },
  };
};
