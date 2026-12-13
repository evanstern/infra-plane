// Metrics-history wiring (spec 130, ADR-0121): builds the instances `IP_HISTORY` names and the
// router the learned detectors read through. The core sees only the port. With nothing configured
// the demo gets its fake instance and a deployment with a learned detector gets the rollup only,
// so a learned detector always has a source. Credentials are read once from the environment
// variables the health sources name and never logged or put in an error.
import {
  createHistoryRouter,
  createHypervisorHistory,
  createRollupHistory,
  type EventTimesReader,
  type HistoryRouter,
  type HypervisorPort,
  type MetricsHistoryPort,
  type RecordStorePort,
  type RollupHistory,
  type TimelineService,
} from "@infra-plane/core";
import { createFakeMetricsHistory, type FakeMetricsHistory } from "@infra-plane/health-fake";
import { createBeszelMetricsHistory } from "@infra-plane/metrics-beszel";
import type { Config, Env, HistoryInstanceConfig } from "./config.js";

/** The demo's fake history serves this VM; the demo's learned detector watches it. */
export const DEMO_HISTORY_SUBJECT = "vm:9002";
export const DEMO_HISTORY_INSTANCE = "demo-history";

export interface HistoryWiringOptions {
  readonly clock: () => Date;
  readonly store: RecordStorePort;
  readonly hypervisor?: HypervisorPort | undefined;
  /** The Timeline the rollup counts events from. */
  readonly timeline: Pick<TimelineService, "list">;
  readonly env?: Env | undefined;
  /** Whether any learned detector is declared. */
  readonly learned: boolean;
}

export interface BuiltHistory {
  readonly router: HistoryRouter;
  /** Null when no `rollup` instance is configured. */
  readonly rollup: RollupHistory | null;
  /** The fake instances, for the demo control port. */
  readonly fakes: readonly FakeMetricsHistory[];
}

const EVENT_PAGES = 20;

/** Reads Timeline event times of a kind and entity in a window; null when a source was unreadable. */
export const timelineEventTimes =
  (timeline: Pick<TimelineService, "list">): EventTimesReader =>
  async (kind, entity, from, to) => {
    const out: Date[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < EVENT_PAGES; page++) {
      let res: Awaited<ReturnType<TimelineService["list"]>>;
      try {
        res = await timeline.list({
          kind,
          entity,
          from: from.toISOString(),
          to: to.toISOString(),
          limit: 200,
          ...(cursor !== undefined ? { cursor } : {}),
        });
      } catch {
        return null;
      }
      if (res.unreachable.length > 0) return null;
      for (const e of res.events) out.push(new Date(e.at));
      if (res.nextCursor === null) return out;
      cursor = res.nextCursor;
    }
    return null;
  };

const secretOf = (env: Env, name: string | undefined, what: string): string => {
  const v = name === undefined ? undefined : env[name];
  if (name === undefined || v === undefined || v === "") {
    throw new Error(`${what} credential variable ${name ?? "(unnamed)"} is not set`);
  }
  return v;
};

export const buildHistory = (
  config: Config,
  options: HistoryWiringOptions,
): BuiltHistory | null => {
  const demo = config.alerts?.source === "fake";
  let wanted: readonly HistoryInstanceConfig[] = config.metricsHistory.instances;
  if (wanted.length === 0) {
    if (demo) wanted = [{ name: DEMO_HISTORY_INSTANCE, kind: "fake" }];
    else if (options.learned) wanted = [{ name: "rollup", kind: "rollup" }];
    else return null;
  }
  const env = options.env ?? process.env;
  const instances: MetricsHistoryPort[] = [];
  const fakes: FakeMetricsHistory[] = [];
  let rollup: RollupHistory | null = null;
  for (const w of wanted) {
    if (w.kind === "hypervisor") {
      if (!options.hypervisor) {
        throw new Error(`IP_HISTORY: ${w.name}: kind hypervisor needs a configured hypervisor`);
      }
      instances.push(
        createHypervisorHistory({
          name: w.name,
          hypervisor: options.hypervisor,
          clock: options.clock,
        }),
      );
    } else if (w.kind === "beszel") {
      const sources = config.health?.source === "file" ? config.health.sources : [];
      const s = sources.find(
        (x) => x.kind === "beszel" && (w.source === undefined || x.name === w.source),
      );
      if (!s || s.url === undefined) {
        throw new Error(`IP_HISTORY: ${w.name}: no beszel source in IP_HEALTH_SOURCES_FILE`);
      }
      instances.push(
        createBeszelMetricsHistory({
          name: w.name,
          baseUrl: s.url,
          identity: secretOf(env, s.identityEnv, `history instance ${w.name}`),
          password: secretOf(env, s.passwordEnv, `history instance ${w.name}`),
          clock: options.clock,
        }),
      );
    } else if (w.kind === "rollup") {
      rollup = createRollupHistory({
        name: w.name,
        store: options.store,
        clock: options.clock,
        retentionDays: config.metricsHistory.rollupDays,
        events: timelineEventTimes(options.timeline),
      });
      instances.push(rollup);
    } else {
      const fake = createFakeMetricsHistory({
        name: w.name,
        clock: options.clock,
        subjects: [DEMO_HISTORY_SUBJECT],
      });
      fakes.push(fake);
      instances.push(fake);
    }
  }
  return { router: createHistoryRouter({ instances, clock: options.clock }), rollup, fakes };
};
