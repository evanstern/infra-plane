// Health service (spec 045, FR-005 to FR-007): polls the configured check and metrics sources on
// one interval, joins the container health the runtime inventory already holds, keeps the last good
// read of every source with `readAt` and a redacted `error`, and serves the report and per-entity
// views. Nothing is stored (ADR-0007): a view is computed from the last reads each time it is
// asked, so a check's state ages with the clock (a monitor that stops reporting goes silent) while
// an unreachable source's checks keep the state they had at its last good read (FR-006).
import type {
  CheckKind,
  CheckState,
  EntityHealthView,
  FindingView,
  HealthCheckView,
  HealthReportQuery,
  HealthReportView,
  HealthSourceStatus,
  HostStatus,
  MetricsSampleView,
} from "@infra-plane/contracts";
import { GateError } from "../domain/plan.js";
import { redactSecrets } from "../domain/redact.js";
import type { CheckResult, CheckSourcePort, SourceCheck } from "../ports/check-source.js";
import type { Vm } from "../ports/hypervisor.js";
import type { HostSample, MetricsSourcePort } from "../ports/metrics-source.js";
import type { Workload } from "../ports/workload-runtime.js";
import {
  DEFAULT_PLACEMENT,
  isWithin,
  type PlacementRules,
  type PlacementWorld,
  parentOf,
  parseHealthEntityKey,
  placeCheck,
  placeHost,
  workloadKey,
} from "./health-placement.js";
import {
  containerState,
  diskFinding,
  evaluateCheck,
  type HealthThresholds,
  logsUncappedFinding,
  resolveThresholds,
  sourceCheckFindings,
} from "./health-rules.js";
import type { RuntimeInventoryService } from "./runtime-inventory.js";

export interface HealthSourceOptions {
  /** Default: group is a runtime host, name is a stack on it. */
  readonly placement?: PlacementRules;
  readonly thresholds?: Partial<HealthThresholds>;
}

export interface CheckSourceConfig extends HealthSourceOptions {
  readonly port: CheckSourcePort;
}

export interface MetricsSourceConfig extends HealthSourceOptions {
  readonly port: MetricsSourcePort;
}

export interface HealthSources {
  readonly checkSources?: readonly CheckSourceConfig[];
  readonly metricsSources?: readonly MetricsSourceConfig[];
}

export interface HealthServiceOptions {
  readonly clock: () => Date;
  /** Container health, VM placement and workload log caps; absent when no runtime is configured. */
  readonly runtime?: RuntimeInventoryService;
  /** The VMs of the hypervisor, for placing checks and hosts by VM name. */
  readonly vms?: { snapshot(): { readonly vms: readonly Vm[] } };
  readonly setTimer?: (fn: () => void, ms: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
  /** Default 60 000 ms. */
  readonly intervalMs?: number;
  /** Time one source read may take. Default 10 000 ms. */
  readonly readTimeoutMs?: number;
}

export interface HealthService {
  /** Starts the poll loop (and an immediate first poll). Idempotent. */
  start(): void;
  stop(): void;
  /** Polls every source now (joining a poll in flight) and resolves when the state is updated. */
  refreshNow(): Promise<void>;
  report(query?: HealthReportQuery): HealthReportView;
  /** Throws a GateError `health.bad_entity` for a key that is not an entity key. */
  entity(key: string): EntityHealthView;
  /** The worst state of every entity that has a check, rolled up to its ancestors. */
  worstByEntity(): ReadonlyMap<string, CheckState>;
}

interface SourceState<P, D> {
  readonly port: P;
  readonly rules: PlacementRules;
  readonly thresholds: HealthThresholds;
  data: D | null;
  reachable: boolean;
  readAt: Date | null;
  error: string | null;
}

const STATE_RANK: Readonly<Record<CheckState, number>> = {
  down: 0,
  flapping: 1,
  silent: 2,
  up: 3,
};

/** The worse of two states. */
const worse = (a: CheckState, b: CheckState): CheckState =>
  STATE_RANK[a] <= STATE_RANK[b] ? a : b;

const errText = (e: unknown): string =>
  redactSecrets(e instanceof Error ? e.message : String(e)).slice(0, 500);

const compareChecks = (a: HealthCheckView, b: HealthCheckView): number =>
  STATE_RANK[a.state] - STATE_RANK[b.state] ||
  (a.entity === b.entity
    ? 0
    : a.entity === null
      ? 1
      : b.entity === null
        ? -1
        : a.entity < b.entity
          ? -1
          : 1) ||
  a.name.localeCompare(b.name) ||
  a.id.localeCompare(b.id);

const messageOf = (r: CheckResult): string | null => {
  if (r.success) return null;
  const text = r.error ?? (r.failedConditions.length > 0 ? r.failedConditions.join("; ") : null);
  return text === null ? null : redactSecrets(text).slice(0, 300);
};

interface Computed {
  readonly checks: HealthCheckView[];
  readonly findings: FindingView[];
  readonly metrics: MetricsSampleView[];
  readonly sources: HealthSourceStatus[];
  readonly world: PlacementWorld;
  /** Extra entities of a check (`SourceCheck.alsoEntities`), by served check id. */
  readonly also: ReadonlyMap<string, readonly string[]>;
}

export const createHealthService = (
  sources: HealthSources,
  opts: HealthServiceOptions,
): HealthService => {
  const intervalMs = opts.intervalMs ?? 60_000;
  const readTimeoutMs = opts.readTimeoutMs ?? 10_000;
  const setTimer =
    opts.setTimer ??
    ((fn, ms) => {
      const handle = setTimeout(fn, ms);
      handle.unref();
      return handle;
    });
  const clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h as NodeJS.Timeout));

  const names = new Set<string>();
  const claim = (name: string): void => {
    if (names.has(name)) throw new Error(`duplicate health source name: ${name}`);
    names.add(name);
  };
  const mk = <P, D>(port: P, o: HealthSourceOptions): SourceState<P, D> => ({
    port,
    rules: o.placement ?? DEFAULT_PLACEMENT,
    thresholds: resolveThresholds(o.thresholds),
    data: null,
    reachable: false,
    readAt: null,
    error: null,
  });
  const checkStates = (sources.checkSources ?? []).map((c) => {
    claim(c.port.name);
    return mk<CheckSourcePort, SourceCheck[]>(c.port, c);
  });
  const metricsStates = (sources.metricsSources ?? []).map((c) => {
    claim(c.port.name);
    return mk<MetricsSourcePort, HostSample[]>(c.port, c);
  });

  let running = false;
  let timer: unknown = null;
  let inflight: Promise<void> | null = null;

  const poll = async <P extends { readonly name: string }, D>(
    s: SourceState<P, D>,
    read: (deadline: Date) => Promise<D>,
  ): Promise<void> => {
    try {
      const deadline = new Date(opts.clock().getTime() + readTimeoutMs);
      s.data = await read(deadline);
      s.reachable = true;
      s.readAt = opts.clock();
      s.error = null;
    } catch (e) {
      // The last good data stays; only the reachability and the reason change.
      s.reachable = false;
      s.error = errText(e);
    }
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
    inflight ??= Promise.all([
      ...checkStates.map((s) => poll(s, (d) => s.port.listChecks(d))),
      ...metricsStates.map((s) => poll(s, (d) => s.port.listHosts(d))),
    ])
      .then(() => undefined)
      .finally(() => {
        inflight = null;
        schedule();
      });
    return inflight;
  };

  const worldNow = (): PlacementWorld => {
    const rt = opts.runtime;
    const hosts = rt?.hosts() ?? [];
    const stacks: { host: string; name: string }[] = [];
    const workloads: { host: string; id: string; name: string; stack: string }[] = [];
    for (const h of hosts) {
      for (const s of h.stacks) {
        stacks.push({ host: h.name, name: s.name });
        for (const w of rt?.stack(h.name, s.name)?.workloads ?? []) {
          workloads.push({ host: h.name, id: w.id, name: w.name, stack: w.stack });
        }
      }
    }
    return {
      vms: (opts.vms?.snapshot().vms ?? []).map((v) => ({ vmid: v.ref.vmid, name: v.name })),
      hosts: hosts.map((h) => ({ name: h.name, vmid: h.vmid })),
      stacks,
      workloads,
    };
  };

  const compute = (): Computed => {
    const world = worldNow();
    const checks: HealthCheckView[] = [];
    const findings: FindingView[] = [];
    const metrics: MetricsSampleView[] = [];
    const status: HealthSourceStatus[] = [];
    const also = new Map<string, readonly string[]>();
    const now = opts.clock();

    for (const s of checkStates) {
      status.push({
        name: s.port.name,
        kind: s.port.kind,
        reachable: s.reachable,
        readAt: s.readAt?.toISOString() ?? null,
        error: s.error,
      });
      if (!s.data || !s.readAt) continue;
      // An unreachable source keeps the states it had when it was last read.
      const at = s.reachable ? now : s.readAt;
      for (const c of s.data) {
        const entity =
          c.entity !== undefined
            ? c.entity
            : placeCheck(world, s.rules, { group: c.group, name: c.name });
        const evaluated = evaluateCheck(c.results, c.intervalSec, at, s.thresholds);
        const id = `${s.port.name}:${c.id}`;
        if (c.alsoEntities && c.alsoEntities.length > 0) also.set(id, c.alsoEntities);
        const newest = c.results[0];
        checks.push({
          id,
          source: s.port.name,
          name: c.name,
          group: c.group,
          entity,
          kind: c.kind as CheckKind,
          intervalSec: c.intervalSec,
          state: evaluated.state,
          since: evaluated.since?.toISOString() ?? null,
          last: newest
            ? {
                at: newest.at.toISOString(),
                success: newest.success,
                durationMs: newest.durationMs,
                message: messageOf(newest),
              }
            : null,
          history: c.results
            .slice(0, 50)
            .map((r) => ({ at: r.at.toISOString(), success: r.success })),
        });
        findings.push(
          ...sourceCheckFindings({
            check: c,
            checkId: id,
            entity,
            state: evaluated.state,
            now: at,
            thresholds: s.thresholds,
          }),
        );
      }
    }

    for (const s of metricsStates) {
      status.push({
        name: s.port.name,
        kind: s.port.kind,
        reachable: s.reachable,
        readAt: s.readAt?.toISOString() ?? null,
        error: s.error,
      });
      for (const h of s.data ?? []) {
        const entity = placeHost(world, s.rules, h.name);
        metrics.push({
          entity,
          name: h.name,
          status: h.status as HostStatus,
          cpuPct: h.cpuPct,
          memPct: h.memPct,
          diskPct: h.diskPct,
          at: h.at.toISOString(),
          source: s.port.name,
        });
        const f = diskFinding({
          source: s.port.name,
          name: h.name,
          entity,
          diskPct: h.diskPct,
          thresholds: s.thresholds,
        });
        if (f) findings.push(f);
      }
    }

    for (const h of opts.runtime?.hosts() ?? []) {
      status.push({
        name: `runtime:${h.name}`,
        kind: h.kind,
        reachable: h.reachable,
        readAt: h.readAt?.toISOString() ?? null,
        error: h.error,
      });
      for (const st of h.stacks) {
        for (const w of opts.runtime?.stack(h.name, st.name)?.workloads ?? []) {
          const check = containerCheck(w);
          if (check) checks.push(check);
          const f = logsUncappedFinding(w, check?.id ?? null);
          if (f) findings.push(f);
        }
      }
    }

    checks.sort(compareChecks);
    return { checks, findings, metrics, sources: status, world, also };
  };

  const containerCheck = (w: Workload): HealthCheckView | null => {
    if (w.health === null) return null; // No healthcheck, no check (R5).
    const { state, note } = containerState(w.health);
    return {
      id: `runtime:${w.host}/${w.id}`,
      source: "runtime",
      name: w.name,
      group: w.stack,
      entity: workloadKey(w.host, w.id),
      kind: "container",
      intervalSec: null,
      state,
      since: null,
      last: {
        at: w.observedAt.toISOString(),
        success: state === "up",
        durationMs: null,
        message: note,
      },
      history: [{ at: w.observedAt.toISOString(), success: state === "up" }],
    };
  };

  const rollUp = (c: Computed): Map<string, CheckState> => {
    const worst = new Map<string, CheckState>();
    for (const check of c.checks) {
      for (const start of [check.entity, ...(c.also.get(check.id) ?? [])]) {
        let at: string | null = start;
        for (let depth = 0; at !== null && depth < 8; depth++) {
          const prev = worst.get(at);
          worst.set(at, prev === undefined ? check.state : worse(prev, check.state));
          at = parentOf(c.world, at);
        }
      }
    }
    return worst;
  };

  const strip = (c: Computed): HealthReportView => ({
    checks: c.checks,
    findings: c.findings,
    metrics: c.metrics,
    sources: c.sources,
  });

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
    refreshNow,
    report(query) {
      const c = compute();
      const report = strip(c);
      if (query?.findingsOnly) return { ...report, checks: [], metrics: [] };
      if (query?.state)
        return { ...report, checks: report.checks.filter((x) => x.state === query.state) };
      return report;
    },
    entity(key) {
      if (parseHealthEntityKey(key) === null) {
        throw new GateError("health.bad_entity", "That is not a valid entity key.");
      }
      const c = compute();
      const within = (entity: string | null): boolean =>
        entity !== null && isWithin(c.world, entity, key);
      const checks = c.checks.filter(
        (x) => within(x.entity) || (c.also.get(x.id) ?? []).some((e) => within(e)),
      );
      return {
        checks,
        findings: c.findings.filter((x) => within(x.entity)),
        metrics: c.metrics.filter((x) => within(x.entity)),
        sources: c.sources,
        worst: checks.reduce<CheckState | null>(
          (acc, x) => (acc === null ? x.state : worse(acc, x.state)),
          null,
        ),
      };
    },
    worstByEntity: () => rollUp(compute()),
  };
};
