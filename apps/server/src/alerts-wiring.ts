// Alerts and detectors wiring (spec 059, T015): builds the senders, notifiers, routes and detectors
// the configuration names, the detector service (joined to the health service as the `detectors`
// check source) and the alert service over them. The core sees only the ports. Unset configuration
// builds nothing and the feature is absent everywhere (FR-014). Tokens are read from the
// environment variable each entry names, once, here; they are never logged or put in an error, and
// a variable that is unset refuses by its name only.
import { createAlertmanagerFormat, createGenericFormat } from "@infra-plane/alerts-intake";
import {
  type AlertsConfig,
  alertsConfigSchema,
  type DetectorConfig,
  parseDurationSec,
} from "@infra-plane/contracts";
import {
  type AlertService,
  type BackupService,
  createAlertEventSource,
  createAlertService,
  createAuditEventSource,
  createBackupEventSource,
  createDetectorService,
  createScheduleEventSource,
  createTimelineService,
  type DetectorService,
  detectorHealthSource,
  type EventSource,
  type ExpiryService,
  type HealthService,
  type HeartbeatRecord,
  type NotifierRuntime,
  type RecordStorePort,
  type RouteRuntime,
  type SenderRuntime,
  type TimelineService,
} from "@infra-plane/core";
import { createFakeNotifier, type FakeNotifier } from "@infra-plane/notifier-fake";
import { createGotifyNotifier } from "@infra-plane/notifier-gotify";
import type { Config, Env } from "./config.js";
import { type BuiltHealth, buildHealth, type HealthWiringOptions } from "./health-wiring.js";
import { type BuiltHistory, buildHistory, DEMO_HISTORY_SUBJECT } from "./metrics-history-wiring.js";

/** The demo's sender token (quickstart step 2). Public on purpose: it is a demo credential. */
export const DEMO_SENDER_TOKEN = "demo-token";
export const DEMO_SENDER = "demo";
export const DEMO_NOTIFIER = "demo-push";
/** The demo's second fake notifier: takes the expiry detectors' pushes (spec 065 D9), so the shared `demo-push` count stays the alerts walk's own. */
export const DEMO_EXPIRY_NOTIFIER = "demo-expiry-push";
export const DEMO_HEARTBEAT = "demo-heartbeat";
/** The demo's learned detector (spec 130): on the fake history source, Inbox only. */
export const DEMO_LEARNED = "demo-learned-quiet";

/** The demo's configuration: a fake notifier, one sender, one route and one detector of each kind. */
export const demoAlertsConfig = (): AlertsConfig =>
  alertsConfigSchema.parse({
    senders: [{ name: DEMO_SENDER, format: "generic", tokenEnv: "IP_DEMO_UNUSED" }],
    notifiers: [
      { name: DEMO_NOTIFIER, kind: "fake" },
      { name: DEMO_EXPIRY_NOTIFIER, kind: "fake" },
    ],
    // First match wins. A route cannot match a detector's kind, but the expiry detectors are the
    // only detectors left unplaced (no entity), so: placed alerts take `default`, an unplaced
    // `detectors` alert (an expiry one) takes `demo-expiry`, and anything else falls through.
    routes: [
      {
        name: "default",
        match: { entityPrefix: ["vm:", "node:", "service:", "stack:", "workload:", "share:"] },
        notifiers: [DEMO_NOTIFIER],
        sendResolved: true,
      },
      {
        name: "demo-expiry",
        match: { sender: ["detectors"] },
        notifiers: [DEMO_EXPIRY_NOTIFIER],
        sendResolved: true,
      },
      { name: "demo-fallback", match: {}, notifiers: [DEMO_NOTIFIER], sendResolved: true },
    ],
    detectors: [
      {
        name: DEMO_HEARTBEAT,
        kind: "heartbeat",
        entity: "vm:9003",
        every: "1h",
        token: DEMO_SENDER,
      },
      {
        name: "demo-idle-worker",
        kind: "activity",
        entity: "workload:docker-example-01/demo-shop-web",
        floorPct: 1,
        window: "2m",
      },
      // Spec 130: learned on the fake metrics history (three weeks of a weekly shape). No `push`, so
      // when the control port drops it the Inbox shows it and no notifier is called.
      {
        name: DEMO_LEARNED,
        kind: "learned",
        entity: DEMO_HISTORY_SUBJECT,
        signal: "cpu",
      },
      {
        name: "demo-backup-fresh",
        kind: "freshness",
        entity: "vm:9001",
        event: "backup.run",
        within: "7d",
      },
    ],
  });

export interface AlertsWiringOptions extends HealthWiringOptions {
  readonly store: RecordStorePort;
  /** The backup service, for the Timeline the freshness detectors read. */
  readonly backups: BackupService;
  /** The expiry service (spec 065): its items and tunnels get `expiry` detectors of their own. */
  readonly expiry?: Pick<ExpiryService, "report">;
}

export interface BuiltMonitoring {
  /** Null when no health source, no runtime and no detector is configured. */
  readonly health: BuiltHealth | null;
  /** Null when alerts are not configured: the intake routes answer 404 and the pages hide it. */
  readonly alerts: AlertService | null;
  readonly detectors: DetectorService | null;
  /** The fake notifiers (demo), for the control port. */
  readonly fakeNotifiers: readonly FakeNotifier[];
  /**
   * Demo only: makes a heartbeat detector's last ping old, then re-evaluates, so the detector is
   * down now (quickstart step 5). Null unless alerts are the demo.
   */
  readonly lapseHeartbeat: ((name: string) => Promise<void>) | null;
  /**
   * Demo only: makes the fake metrics history drop (or restore) one subject, then re-evaluates
   * (spec 130). Null unless alerts are the demo and a fake history instance exists.
   */
  readonly dropHistory: ((subject: string, dropped: boolean) => Promise<void>) | null;
  /** The metrics-history instances built for learned detectors; null when there are none. */
  readonly history: BuiltHistory | null;
}

const secretOf = (env: Env, name: string | undefined, what: string): string => {
  const v = name === undefined ? undefined : env[name];
  if (name === undefined || v === undefined || v === "") {
    throw new Error(`${what} credential variable ${name ?? "(unnamed)"} is not set`);
  }
  return v;
};

const ms = (d: string): number => (parseDurationSec(d) ?? 0) * 1000;

interface Parts {
  readonly config: AlertsConfig;
  readonly senders: SenderRuntime[];
  readonly notifiers: NotifierRuntime[];
  readonly routes: RouteRuntime[];
  readonly fakeNotifiers: FakeNotifier[];
}

const partsOf = (config: Config, options: AlertsWiringOptions): Parts | null => {
  const ac = config.alerts;
  if (ac === null) return null;
  const env = options.env ?? process.env;
  const fakeNotifiers: FakeNotifier[] = [];
  const fileConfig = ac.source === "fake" ? demoAlertsConfig() : ac.config;
  const senders = fileConfig.senders.map(
    (s): SenderRuntime => ({
      name: s.name,
      format: s.format === "alertmanager" ? createAlertmanagerFormat() : createGenericFormat(),
      token:
        ac.source === "fake"
          ? DEMO_SENDER_TOKEN
          : secretOf(env, s.tokenEnv, `alert sender ${s.name}`),
      staleAfterMs: s.staleAfter === undefined ? null : ms(s.staleAfter),
    }),
  );
  const notifiers = fileConfig.notifiers.map((n): NotifierRuntime => {
    const linkBase = n.linkBase ?? config.publicUrl;
    if (ac.source === "fake" || n.kind === "fake") {
      const fake = createFakeNotifier({ name: n.name });
      fakeNotifiers.push(fake);
      return { port: fake, linkBase };
    }
    return {
      port: createGotifyNotifier({
        name: n.name,
        baseUrl: n.url as string,
        token: secretOf(env, n.tokenEnv, `notifier ${n.name}`),
      }),
      linkBase,
    };
  });
  const routes = fileConfig.routes.map(
    (r): RouteRuntime => ({
      name: r.name,
      match: r.match,
      notifiers: r.notifiers,
      sendResolved: r.sendResolved,
      repeatAfterMs: r.repeatAfter === undefined ? null : ms(r.repeatAfter),
    }),
  );
  return { config: fileConfig, senders, notifiers, routes, fakeNotifiers };
};

/** The Timeline over the audit and backup sources, and the alerts source when alerts exist. */
export const timelineFor = (
  store: RecordStorePort,
  backups: BackupService,
  alerts: boolean,
): TimelineService => {
  const sources: EventSource[] = [
    createAuditEventSource(store),
    createBackupEventSource(backups),
    createScheduleEventSource(store),
  ];
  if (alerts) sources.push(createAlertEventSource(store));
  return createTimelineService({ sources });
};

/**
 * The health service, the detector service and the alert service for the configuration. The
 * detector service joins the health service as a check source, so a failing detector reaches the
 * Inbox and the notifier like a down check (FR-006); the alert service reads the health report to
 * fold down checks into groups.
 */
export const buildMonitoring = (config: Config, options: AlertsWiringOptions): BuiltMonitoring => {
  const parts = partsOf(config, options);
  const hc = config.health;
  let detectors: DetectorService | null = null;
  const declared: readonly DetectorConfig[] = parts?.config.detectors ?? [];
  // Spec 130: the metrics-history instances learned detectors read, over the same Timeline.
  const learned = declared.some((d) => d.kind === "learned");
  const timeline = parts ? timelineFor(options.store, options.backups, true) : null;
  const history =
    parts && timeline && learned
      ? buildHistory(config, {
          clock: options.clock,
          store: options.store,
          hypervisor: options.hypervisor,
          timeline,
          env: options.env,
          learned,
        })
      : null;
  const health =
    buildHealth(config, {
      ...options,
      ...(parts && (declared.length > 0 || options.expiry)
        ? {
            extraCheckSource: (metrics) => {
              detectors = createDetectorService({
                store: options.store,
                clock: options.clock,
                detectors: declared,
                ...(options.expiry ? { expiry: options.expiry } : {}),
                metrics,
                ...(options.runtime ? { runtime: options.runtime } : {}),
                timeline: timeline ?? timelineFor(options.store, options.backups, true),
                intervalSec: hc?.pollSeconds ?? 60,
                timeZone: config.timeZone,
                ...(history
                  ? {
                      history: {
                        router: history.router,
                        ...(history.rollup ? { rollup: history.rollup } : {}),
                      },
                    }
                  : {}),
              });
              return detectorHealthSource(detectors, declared, options.expiry !== undefined);
            },
          }
        : {}),
    }) ?? null;
  if (!parts) {
    return {
      health,
      alerts: null,
      detectors: null,
      fakeNotifiers: [],
      lapseHeartbeat: null,
      dropHistory: null,
      history: null,
    };
  }
  // A deployment with alerts but no detector still serves `list_detectors` (an empty list).
  const detectorService =
    detectors ??
    createDetectorService({
      store: options.store,
      clock: options.clock,
      detectors: [],
      ...(options.expiry ? { expiry: options.expiry } : {}),
    });
  const d = parts.config.defaults;
  const alerts = createAlertService({
    store: options.store,
    clock: options.clock,
    senders: parts.senders,
    notifiers: parts.notifiers,
    routes: parts.routes,
    defaults: {
      groupWindowMs: ms(d.groupWindow),
      staleAfterMs: ms(d.staleAfter),
      repeatAfterMs: ms(d.repeatAfter),
      evaluateEveryMs: ms(d.evaluateEvery),
    },
    ...(health ? { health: health.service } : {}),
    ...(options.runtime ? { runtime: options.runtime } : {}),
    ...(options.vms ? { vms: options.vms } : {}),
    detectors: detectorService,
  });
  const demo = config.alerts?.source === "fake";
  const lapseHeartbeat = demo
    ? async (name: string): Promise<void> => {
        // The last ping becomes three days old; the next evaluation reports the detector down.
        const now = options.clock();
        const old = new Date(now.getTime() - 3 * 86_400_000).toISOString();
        const store = options.store;
        const existing = await store.get<HeartbeatRecord>("heartbeat", name);
        const next: HeartbeatRecord = {
          id: name,
          version: existing ? existing.version + 1 : 1,
          createdAt: existing?.createdAt ?? now,
          lastPingAt: old,
          pings: existing?.pings ?? 1,
        };
        if (existing) await store.compareAndSet("heartbeat", name, existing.version, next);
        else await store.put("heartbeat", next);
        await health?.service.refreshNow();
        await alerts.evaluateNow();
      }
    : null;
  const fake = history?.fakes[0];
  const dropHistory =
    demo && fake
      ? async (subject: string, dropped: boolean): Promise<void> => {
          if (dropped) fake.drop(subject);
          else fake.restore(subject);
          history.router.invalidate();
          await health?.service.refreshNow();
          await alerts.evaluateNow();
        }
      : null;
  return {
    health,
    alerts,
    detectors: detectorService,
    fakeNotifiers: parts.fakeNotifiers,
    lapseHeartbeat,
    dropHistory,
    history,
  };
};

export type { HealthService };
