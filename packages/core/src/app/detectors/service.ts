// The detector service (spec 059, FR-006): evaluates the declared detectors through the kind
// registry and offers its results to the health service as a check source named `detectors`, kind
// `detector`. A detector is a check whose source is infra-plane itself, so a failing one reaches
// the Inbox and the notifier exactly as a down check does. The health poll drives it: every read of
// `listChecks` is one evaluation (and, for activity detectors, one sample).
//
// Detector state is not stored (ADR-0007): the last 50 evaluations live in memory. The only record
// is the `heartbeat` (last ping) of a heartbeat detector.
import type { DetectorBaselineView, DetectorConfig, DetectorView } from "@infra-plane/contracts";
import { parseDurationSec } from "@infra-plane/contracts";
import { redactSecrets } from "../../domain/redact.js";
import type { CheckResult, CheckSourcePort, SourceCheck } from "../../ports/check-source.js";
import { PortError } from "../../ports/errors.js";
import type { HistorySignal } from "../../ports/metrics-history.js";
import type { MetricsSourcePort } from "../../ports/metrics-source.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import { AlertsError } from "../alerts/errors.js";
import type { HeartbeatRecord } from "../alerts/types.js";
import type { ExpiryService } from "../expiry/service.js";
import type { CheckSourceConfig } from "../health.js";
import type { PlacementRules } from "../health-placement.js";
import type { RollupHistory } from "../history/rollup.js";
import type { HistoryRouter } from "../history/router.js";
import type { RuntimeInventoryService } from "../runtime-inventory.js";
import type { TimelineService } from "../timeline.js";
import { type ActivitySubject, activitySubjectOf } from "./kinds/activity.js";
import { analyseLearned, learnedSignalOf, learnedSubjectOf } from "./kinds/learned.js";
import { type CpuSample, type DetectorDeps, type DetectorResult, detectorKindOf } from "./kinds.js";

/** The health source name and kind of the detector service. */
export const DETECTORS_SOURCE_NAME = "detectors";

const HISTORY = 50;
/** Samples older than the window by more than this are dropped from the ring. */
const SAMPLE_SLACK_MS = 2 * 60_000;

export interface DetectorServiceOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly detectors: readonly DetectorConfig[];
  /** Container and host load for activity detectors. Optional: without one they are silent. */
  readonly metrics?: readonly MetricsSourcePort[];
  /** Whether a workload runs, for activity detectors. */
  readonly runtime?: Pick<RuntimeInventoryService, "hosts" | "stack">;
  /** The newest event of a kind, for freshness detectors. */
  readonly timeline?: Pick<TimelineService, "list">;
  /**
   * The expiry service (spec 065 D9). With it, one `expiry` detector is declared for every item
   * (a `soon` and an `expired` one) and every tunnel (a `down` one) of the newest reading, so a
   * push goes out once per threshold. They are left unplaced on purpose: an unplaced detector
   * check opens a group of its own, so the soon and the expired threshold each push, where two
   * checks on one entity would share a group and push once.
   */
  readonly expiry?: Pick<ExpiryService, "report">;
  /** The interval the health poll reads at, which each check reports. Default 60. */
  readonly intervalSec?: number;
  /** Time one metrics read may take. Default 10 000 ms. */
  readonly readTimeoutMs?: number;
  /**
   * Spec 130: where `learned` detectors read their hourly history, and the rollup that records the
   * subjects no other instance covers. Without a router a learned detector is silent.
   */
  readonly history?: { readonly router: HistoryRouter; readonly rollup?: RollupHistory };
  /** IANA zone the hour of the week is read in (`IP_TIMEZONE`). Default UTC. */
  readonly timeZone?: string;
}

export interface DetectorService extends CheckSourcePort {
  /** Samples and evaluates every detector now (joining an evaluation in flight). */
  evaluateNow(): Promise<void>;
  /** The last evaluation of every detector, in declaration order. */
  views(): DetectorView[];
  /**
   * Records a heartbeat at the clock's time. Throws `alerts.unknown_sender` for a name that is not
   * a declared heartbeat detector.
   */
  ping(detector: string): Promise<void>;
  /**
   * What authenticates a ping: `{ sender }` is the sender whose token the detector names (null
   * when none), or null altogether when no heartbeat detector has this name.
   */
  heartbeatTarget(detector: string): { readonly sender: string | null } | null;
  /**
   * Whether a failing detector may be pushed to notifiers (spec 130 R5): false for a `learned`
   * detector that does not set `push`. It still opens an Inbox item.
   */
  pushes(detector: string): boolean;
  /** The baseline of a `learned` detector (spec 130), or null for any other name. */
  baseline(detector: string): Promise<DetectorBaselineView | null>;
}

interface Evaluated {
  readonly result: DetectorResult;
  readonly at: Date;
}

const learnedConfig = (c: DetectorConfig | undefined) => (c?.kind === "learned" ? c : undefined);

const errText = (e: unknown): string =>
  redactSecrets(e instanceof Error ? e.message : String(e)).slice(0, 200);

export const createDetectorService = (opts: DetectorServiceOptions): DetectorService => {
  const { store, clock } = opts;
  const intervalSec = opts.intervalSec ?? 60;
  const readTimeoutMs = opts.readTimeoutMs ?? 10_000;
  const startedAt = clock();
  const declared = opts.detectors;
  // The declared detectors, then the expiry ones the newest reading adds (spec 065 D9).
  let generated: readonly DetectorConfig[] = [];
  const all = (): readonly DetectorConfig[] =>
    generated.length > 0 ? [...declared, ...generated] : declared;
  const refreshGenerated = async (): Promise<void> => {
    if (!opts.expiry) return;
    const report = await opts.expiry.report().catch(() => null);
    if (!report?.configured) {
      generated = [];
      return;
    }
    const out: DetectorConfig[] = [];
    for (const i of report.items) {
      for (const threshold of ["soon", "expired"] as const) {
        out.push({
          name: `expiry:${i.id}:${threshold}`,
          kind: "expiry",
          subject: i.id,
          threshold,
        });
      }
    }
    for (const t of report.tunnels) {
      out.push({
        name: `expiry:${t.id}:down`,
        kind: "expiry",
        subject: t.id,
        threshold: "down",
      });
    }
    generated = out;
  };

  const timeZone = opts.timeZone ?? "UTC";
  const learned = declared.filter(
    (c): c is Extract<DetectorConfig, { kind: "learned" }> => c.kind === "learned",
  );
  /** The metrics-history instance each learned detector reads (spec 130 R3), by detector name. */
  const serving = new Map<string, string | null>();
  /** Learned cpu subjects the rollup records, from the metrics sources' samples. */
  const rollupTargets = new Map<
    string,
    { readonly key: string; readonly type: string; readonly activity: ActivitySubject | null }
  >();
  for (const c of learned) {
    const subject = learnedSubjectOf(c);
    const signal = learnedSignalOf(c);
    const chosen = subject ? (opts.history?.router.choose(subject.key, signal) ?? null) : null;
    serving.set(c.name, chosen?.name ?? null);
    if (subject && chosen?.kind === "rollup") {
      opts.history?.rollup?.watch(subject.key, signal);
      if (signal === "cpu") {
        rollupTargets.set(subject.key, {
          key: subject.key,
          type: subject.type,
          activity: activitySubjectOf(c),
        });
      }
    }
  }

  const evaluated = new Map<string, Evaluated>();
  const history = new Map<string, CheckResult[]>(declared.map((c) => [c.name, []]));
  const rings = new Map<string, CpuSample[]>();

  // --- sampling ------------------------------------------------------------------------------

  const subjects = (): { subject: ActivitySubject; windowMs: number }[] => {
    const seen = new Map<string, { subject: ActivitySubject; windowMs: number }>();
    for (const c of declared) {
      if (c.kind !== "activity") continue;
      const subject = activitySubjectOf(c);
      if (!subject) continue;
      const windowMs = (parseDurationSec(c.window) ?? 0) * 1000;
      const prev = seen.get(subject.key);
      if (!prev || prev.windowMs < windowMs) seen.set(subject.key, { subject, windowMs });
    }
    return [...seen.values()];
  };

  /** The container name of a workload subject, from the runtime inventory. */
  const workloadOf = (s: ActivitySubject) => {
    const rt = opts.runtime;
    if (!rt) return null;
    for (const h of rt.hosts()) {
      if (h.name !== s.host) continue;
      for (const st of h.stacks) {
        for (const w of rt.stack(h.name, st.name)?.workloads ?? []) {
          if (s.type === "workload" ? w.id === s.name : w.name === s.name) return w;
        }
      }
    }
    return null;
  };

  const sample = async (now: Date): Promise<void> => {
    const wanted = subjects();
    const targets = [...rollupTargets.values()];
    if (wanted.length === 0 && targets.length === 0) return;
    const deadline = (): Date => new Date(clock().getTime() + readTimeoutMs);
    const containers: { host: string; name: string; cpuPct: number | null }[] = [];
    const hosts: { name: string; entity?: string | undefined; cpuPct: number | null }[] = [];
    const isContainerish = (t: string): boolean => t === "container" || t === "workload";
    const needContainers =
      wanted.some((w) => w.subject.type !== "host") || targets.some((t) => isContainerish(t.type));
    const needHosts =
      wanted.some((w) => w.subject.type === "host") || targets.some((t) => !isContainerish(t.type));
    for (const source of opts.metrics ?? []) {
      try {
        if (needContainers && source.capabilities().containers) {
          containers.push(...(await source.listContainers(deadline())));
        }
        if (needHosts) hosts.push(...(await source.listHosts(deadline())));
      } catch {
        // An unreachable source adds nothing; the subject gets an unreported sample below.
      }
    }
    const pctOf = (subject: ActivitySubject): number | null => {
      if (subject.type === "host") {
        return hosts.find((h) => h.name === subject.name)?.cpuPct ?? null;
      }
      const name = subject.type === "workload" ? (workloadOf(subject)?.name ?? null) : subject.name;
      return name === null
        ? null
        : (containers.find((c) => c.host === subject.host && c.name === name)?.cpuPct ?? null);
    };
    for (const t of targets) {
      const a = t.activity;
      const pct = a !== null ? pctOf(a) : (hosts.find((h) => h.entity === t.key)?.cpuPct ?? null);
      await opts.history?.rollup?.observe(t.key, "cpu", now, pct).catch(() => undefined);
    }
    for (const { subject, windowMs } of wanted) {
      const pct = pctOf(subject);
      const ring = (rings.get(subject.key) ?? []).filter(
        (s) => now.getTime() - s.at.getTime() <= windowMs + SAMPLE_SLACK_MS,
      );
      ring.push({ at: now, pct });
      rings.set(subject.key, ring);
    }
  };

  // --- evaluation ----------------------------------------------------------------------------

  const depsAt = (now: Date): DetectorDeps => ({
    now,
    startedAt,
    timeZone,
    async history(subjectKey, signal: HistorySignal, from, to) {
      if (!opts.history) {
        return { ok: false, source: null, reason: "No metrics history is configured" };
      }
      return opts.history.router.read(subjectKey, signal, from, to);
    },
    async lastPing(name) {
      const rec = await store.get<HeartbeatRecord>("heartbeat", name);
      return rec ? new Date(rec.lastPingAt) : null;
    },
    samples: (key) => rings.get(key) ?? [],
    workloadState(key) {
      const subject = [...declared]
        .map((c) => (c.kind === "activity" || c.kind === "learned" ? activitySubjectOf(c) : null))
        .find((s) => s?.key === key);
      if (!subject) return "unknown";
      const w = workloadOf(subject);
      if (!w) return "unknown";
      return w.state === "running" ? "running" : "not-running";
    },
    async expiry() {
      if (!opts.expiry) return null;
      const report = await opts.expiry.report().catch(() => null);
      return report?.configured ? report : null;
    },
    async newestEvent(kind, entity) {
      if (!opts.timeline) return { at: null, unreachable: true };
      try {
        const page = await opts.timeline.list({ kind, entity, limit: 1 });
        const newest = page.events[0];
        return {
          at: newest ? new Date(newest.at) : null,
          unreachable: page.unreachable.length > 0,
        };
      } catch {
        return { at: null, unreachable: true };
      }
    },
  });

  const evaluateAll = async (): Promise<void> => {
    const now = clock();
    await refreshGenerated();
    await sample(now);
    const deps = depsAt(now);
    for (const config of all()) {
      let result: DetectorResult;
      try {
        result = await detectorKindOf(config).evaluate(config as never, deps);
      } catch (e) {
        result = { state: "silent", reason: `Could not be evaluated: ${errText(e)}`, since: null };
      }
      evaluated.set(config.name, { result, at: now });
      // A silent detector adds no result: the health service then ages it to silent by itself,
      // and `views()` carries the reason.
      if (result.state === "silent") continue;
      const ok = result.state === "up";
      const list = history.get(config.name) ?? [];
      list.unshift({
        at: now,
        success: ok,
        durationMs: null,
        failedConditions: ok ? [] : [result.reason],
        error: null,
      });
      list.length = Math.min(list.length, HISTORY);
      history.set(config.name, list);
    }
  };

  let inflight: Promise<void> | null = null;
  const evaluateNow = (): Promise<void> => {
    inflight ??= evaluateAll().finally(() => {
      inflight = null;
    });
    return inflight;
  };

  // --- the service ---------------------------------------------------------------------------

  const heartbeatConfig = (name: string) =>
    declared.find((c) => c.name === name && c.kind === "heartbeat") as
      | Extract<DetectorConfig, { kind: "heartbeat" }>
      | undefined;

  let pings: Promise<unknown> = Promise.resolve();

  return {
    name: DETECTORS_SOURCE_NAME,
    kind: "detector",
    capabilities: () => ({ conditions: true, interval: true, history: true }),

    async listChecks(deadline) {
      if (deadline.getTime() <= clock().getTime()) {
        throw new PortError("Unreachable", "the deadline has passed");
      }
      await evaluateNow();
      return all().map(
        (c): SourceCheck => ({
          id: c.name,
          group: null,
          name: c.name,
          kind: "detector",
          intervalSec,
          results: [...(history.get(c.name) ?? [])],
        }),
      );
    },

    evaluateNow,

    views() {
      return all().map((c): DetectorView => {
        const e = evaluated.get(c.name);
        return {
          name: c.name,
          kind: c.kind,
          entity: (c.entity ?? null) as DetectorView["entity"],
          params: detectorKindOf(c).params(c as never),
          state: e?.result.state ?? "silent",
          since: e?.result.since?.toISOString() ?? null,
          reason: e?.result.reason ?? "Not evaluated yet",
          ...(c.kind === "learned"
            ? { historySource: e?.result.source ?? serving.get(c.name) ?? null }
            : {}),
        };
      });
    },

    ping(name) {
      if (!heartbeatConfig(name)) {
        return Promise.reject(new AlertsError("alerts.unknown_sender", "No such heartbeat."));
      }
      const run = pings.then(async () => {
        const now = clock();
        const existing = await store.get<HeartbeatRecord>("heartbeat", name);
        const next: HeartbeatRecord = {
          id: name,
          version: existing ? existing.version + 1 : 1,
          createdAt: existing?.createdAt ?? now,
          lastPingAt: now.toISOString(),
          pings: (existing?.pings ?? 0) + 1,
        };
        if (existing) await store.compareAndSet("heartbeat", name, existing.version, next);
        else await store.put("heartbeat", next);
      });
      pings = run.catch(() => undefined);
      return run;
    },

    heartbeatTarget(name) {
      const c = heartbeatConfig(name);
      return c ? { sender: c.token ?? null } : null;
    },

    pushes(name) {
      const c = learnedConfig(declared.find((d) => d.name === name));
      return c === undefined || c.push;
    },

    async baseline(name) {
      const c = learnedConfig(declared.find((d) => d.name === name));
      if (!c) return null;
      const now = clock();
      const a = await analyseLearned(c, depsAt(now));
      return {
        detector: c.name,
        state: a.result.state,
        reason: a.result.reason,
        params: detectorKindOf(c).params(c as never),
        ...a.baseline,
        source: a.baseline.source ?? serving.get(c.name) ?? null,
      };
    },
  };
};

/**
 * How the detector service joins the health service: a check source named `detectors`. Returns
 * null when there are no detectors, so a deployment without any adds no source and the health
 * service behaves exactly as before. One failing evaluation is enough to be down (a detector
 * already encodes its own window), and each detector sits on the entity it declares.
 */
export const detectorHealthSource = (
  service: DetectorService,
  detectors: readonly DetectorConfig[],
  /** Spec 065: true when the service declares expiry detectors of its own, so the source is wanted with none declared. */
  withExpiry = false,
): CheckSourceConfig | null => {
  if (detectors.length === 0 && !withExpiry) return null;
  const overrides: Record<string, string> = {};
  for (const d of detectors) if (d.entity !== undefined) overrides[d.name] = d.entity;
  const placement: PlacementRules = { group: "ignore", name: "ignore", overrides };
  return { port: service, placement, thresholds: { downAfter: 1 } };
};
