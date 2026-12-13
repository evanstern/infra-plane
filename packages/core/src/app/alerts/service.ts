// The alert service (spec 059, FR-004, FR-005): reads a sender's alerts through its format, places
// and dedupes them, groups them per entity, folds down health checks into groups, resolves what a
// sender stopped repeating, and routes groups to notifiers through the delivery queue. Alerts and
// groups are infra-plane's own records (ADR-0011). Intake never waits for a notifier.
//
// Every state change runs one at a time (a promise chain), so a batch and the evaluation loop never
// interleave their read-modify-write of a group. Time and timers are injected.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type {
  AlertGroupsQuery,
  AlertGroupView,
  DetectorView,
  IntakeAccepted,
  NotificationOutcome,
  NotificationSettingsView,
} from "@infra-plane/contracts";
import { newId } from "../../domain/ids.js";
import type { Disposition } from "../../domain/inbox.js";
import { redactSecrets } from "../../domain/redact.js";
import type { IntakeAlert } from "../../ports/alert-intake.js";
import { isPortError } from "../../ports/errors.js";
import type { RecordStorePort, RecordType, StoredRecord } from "../../ports/record-store.js";
import type { HealthService } from "../health.js";
import {
  DEFAULT_PLACEMENT,
  type PlacementRules,
  type PlacementWorld,
  placementWorldOf,
} from "../health-placement.js";
import { createDeliveryQueue, type DeliveryQueue, type DeliveryQueueOptions } from "./delivery.js";
import { AlertsError } from "./errors.js";
import {
  checkGroupKey,
  checkSeverity,
  DETECTORS_SOURCE,
  type DownCheck,
  foldChecks,
  groupKeyOf,
  groupSeverityOf,
  isDetectorCheck,
  openGroupByKey,
} from "./grouping.js";
import { placeAlert } from "./placement.js";
import { buildNotification, decideNotification, isSuppressed, matchRoute } from "./routing.js";
import {
  type AlertDefaultsRuntime,
  type AlertGroupRecord,
  type AlertRecord,
  alertGroupItemId,
  DEFAULT_ALERT_DEFAULTS,
  type NotificationRecord,
  type NotifierRuntime,
  type RouteRuntime,
  type SenderRuntime,
} from "./types.js";

const PAGE = 100;
const MAX_PAGES = 50;
const GROUP_LIST_MAX = 200;

/** What the settings view needs of the detector service. */
export interface DetectorViewsSource {
  views(): readonly DetectorView[];
  /** False for a detector that opens an Inbox item but is not pushed (spec 130 R5). Default true. */
  pushes?(detector: string): boolean;
}

export interface AlertServiceOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly senders?: readonly SenderRuntime[];
  readonly notifiers?: readonly NotifierRuntime[];
  readonly routes?: readonly RouteRuntime[];
  readonly defaults?: Partial<AlertDefaultsRuntime>;
  /** Down checks fold into groups; without it only alerts group. */
  readonly health?: Pick<HealthService, "report">;
  /** Runtime hosts and VMs, to place `instance` and `host` labels. Both optional. */
  readonly runtime?: Parameters<typeof placementWorldOf>[0];
  readonly vms?: Parameters<typeof placementWorldOf>[1];
  readonly placement?: PlacementRules;
  readonly detectors?: DetectorViewsSource;
  readonly newId?: () => string;
  readonly setTimer?: (fn: () => void, ms: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
  /** Delivery timing overrides; tests shorten them. */
  readonly delivery?: Pick<
    DeliveryQueueOptions,
    "backoffMs" | "maxAttempts" | "deadlineMs" | "setTimer" | "clearTimer"
  >;
}

export interface TestSendResult {
  readonly outcome: NotificationOutcome;
  /** The port error code of a failed send, or null. */
  readonly error: string | null;
}

export interface AlertService {
  /** Starts the evaluation loop (and an immediate first evaluation). Idempotent. */
  start(): void;
  stop(): void;
  /** Stale resolution, check folding and routing now; joins one in flight. */
  evaluateNow(): Promise<void>;
  /** Constant-time token check. Throws `alerts.unknown_sender` for a sender not configured. */
  authenticate(sender: string, token: string | null | undefined): boolean;
  /**
   * Reads, places and stores one sender's payload. Throws `alerts.unknown_sender` and
   * `alerts.bad_payload` (naming the field); stores nothing on either.
   */
  ingest(sender: string, body: unknown): Promise<IntakeAccepted>;
  groups(query?: AlertGroupsQuery): Promise<AlertGroupView[]>;
  /** Throws `alerts.unknown_group`. */
  group(id: string): Promise<AlertGroupView>;
  settings(): Promise<NotificationSettingsView>;
  /** One test push, not retried; throws `alerts.unknown_notifier`. The caller audits it. */
  testNotifier(name: string): Promise<TestSendResult>;
  /**
   * Calls `listener` for every new group, after it is stored (spec 066 D4: an open incident takes
   * a group on its entity). A listener that throws never stops intake.
   */
  onGroupOpened(listener: (group: AlertGroupRecord) => Promise<void> | void): void;
  /** Resolves when no delivery attempt is running (for tests and shutdown). */
  idle(): Promise<void>;
}

const sha = (s: string): Buffer => createHash("sha256").update(s).digest();

/** 14400000 to `4h`, 90000 to `90s`: the file's own duration spelling. */
export const formatDuration = (ms: number): string => {
  const s = Math.round(ms / 1000);
  for (const [unit, size] of [
    ["d", 86_400],
    ["h", 3600],
    ["m", 60],
  ] as const) {
    if (s % size === 0 && s >= size) return `${s / size}${unit}`;
  }
  return `${s}s`;
};

const iso = (d: Date): string => d.toISOString();

export const createAlertService = (opts: AlertServiceOptions): AlertService => {
  const { store, clock } = opts;
  const defaults: AlertDefaultsRuntime = { ...DEFAULT_ALERT_DEFAULTS, ...(opts.defaults ?? {}) };
  const senders = new Map((opts.senders ?? []).map((s) => [s.name, s]));
  const notifierRuntimes = new Map((opts.notifiers ?? []).map((n) => [n.port.name, n]));
  const routes = opts.routes ?? [];
  const placement = opts.placement ?? DEFAULT_PLACEMENT;
  const newGroupId = opts.newId ?? ((): string => `g${randomBytes(5).toString("hex")}`);
  const setTimer =
    opts.setTimer ??
    ((fn, ms) => {
      const handle = setTimeout(fn, ms);
      handle.unref();
      return handle;
    });
  const clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h as NodeJS.Timeout));

  const queue: DeliveryQueue = createDeliveryQueue({
    store,
    clock,
    notifiers: new Map([...notifierRuntimes].map(([name, n]) => [name, n.port])),
    ...(opts.delivery ?? {}),
  });

  const groupListeners: ((group: AlertGroupRecord) => Promise<void> | void)[] = [];

  // --- records -------------------------------------------------------------------------------

  const queryAll = async <T extends StoredRecord>(
    type: RecordType,
    where: Record<string, string | number | boolean | null>,
  ): Promise<T[]> => {
    const out: T[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await store.query<T>(
        type,
        { where },
        { limit: PAGE, ...(cursor !== undefined ? { cursor } : {}) },
      );
      out.push(...res.items);
      if (res.nextCursor === null) break;
      cursor = res.nextCursor;
    }
    return out;
  };

  const update = async <T extends StoredRecord>(
    type: RecordType,
    rec: T,
    change: Partial<T>,
  ): Promise<T> => {
    const next = { ...rec, ...change, version: rec.version + 1 } as T;
    await store.compareAndSet(type, rec.id, rec.version, next);
    return next;
  };

  // --- serial execution ----------------------------------------------------------------------

  let tail: Promise<unknown> = Promise.resolve();
  const serial = <R>(fn: () => Promise<R>): Promise<R> => {
    const run = tail.then(fn, fn);
    tail = run.catch(() => undefined);
    return run;
  };

  /** The down checks the last evaluation saw. */
  let downNow: readonly DownCheck[] = [];

  // --- groups --------------------------------------------------------------------------------

  const worldNow = (): PlacementWorld => placementWorldOf(opts.runtime, opts.vms);

  const openGroups = (): Promise<AlertGroupRecord[]> =>
    queryAll<AlertGroupRecord>("alert-group", { state: "open" });

  const createGroup = async (
    now: Date,
    init: Pick<AlertGroupRecord, "key" | "entity" | "severity"> &
      Partial<Pick<AlertGroupRecord, "memberAlerts" | "memberChecks" | "source">>,
  ): Promise<AlertGroupRecord> => {
    const g: AlertGroupRecord = {
      id: newGroupId(),
      version: 1,
      createdAt: now,
      key: init.key,
      entity: init.entity,
      state: "open",
      severity: init.severity,
      memberAlerts: init.memberAlerts ?? [],
      memberChecks: init.memberChecks ?? [],
      openedAt: iso(now),
      closedAt: null,
      lastNotifiedAt: null,
      notifiedSeverity: null,
      ...(init.source ? { source: init.source } : {}),
    };
    await store.put("alert-group", g);
    for (const listener of groupListeners) {
      try {
        await listener(g);
      } catch {
        // A listener never stops intake.
      }
    }
    return g;
  };

  // --- intake --------------------------------------------------------------------------------

  const applyAlert = async (
    sender: SenderRuntime,
    a: IntakeAlert,
    world: PlacementWorld,
    now: Date,
    touched: Set<string>,
  ): Promise<{ fingerprint: string; groupId: string }> => {
    const fp = `${sender.name}:${a.fingerprint}`;
    const records = await queryAll<AlertRecord>("alert", { fingerprint: fp });
    const open = records.find((r) => r.status === "firing");

    if (open) {
      touched.add(open.groupId);
      if (a.status === "resolved") {
        await update<AlertRecord>("alert", open, {
          status: "resolved",
          resolution: "sender",
          resolvedAt: iso(now),
          lastSeen: iso(now),
        });
      } else {
        await update<AlertRecord>("alert", open, {
          lastSeen: iso(now),
          count: open.count + 1,
          severity: a.severity,
          summary: a.summary ?? open.summary,
          labels: a.labels,
        });
      }
      return { fingerprint: a.fingerprint, groupId: open.groupId };
    }

    if (a.status === "resolved") {
      // Resolving what is not open changes nothing.
      const last = [...records].sort((x, y) => (x.lastSeen < y.lastSeen ? 1 : -1))[0];
      return { fingerprint: a.fingerprint, groupId: last?.groupId ?? "" };
    }

    const entity = placeAlert(world, { entityHint: a.entityHint, labels: a.labels }, placement);
    const key = groupKeyOf(entity, sender.name, a.name);
    const group =
      openGroupByKey(await openGroups(), key) ??
      (await createGroup(now, { key, entity, severity: a.severity }));
    const id = `${fp}:${records.length + 1}`;
    const rec: AlertRecord = {
      id,
      version: 1,
      createdAt: now,
      fingerprint: fp,
      sender: sender.name,
      name: a.name,
      status: "firing",
      resolution: null,
      severity: a.severity,
      summary: a.summary,
      labels: a.labels,
      entity,
      firstSeen: iso(now),
      lastSeen: iso(now),
      resolvedAt: null,
      count: 1,
      senderStartedAt: a.startedAt ? iso(a.startedAt) : null,
      groupId: group.id,
    };
    await store.put("alert", rec);
    await update<AlertGroupRecord>("alert-group", group, {
      memberAlerts: [...group.memberAlerts, id],
    });
    touched.add(group.id);
    return { fingerprint: a.fingerprint, groupId: group.id };
  };

  // --- reconcile: severity, closing and pushes ------------------------------------------------

  const dispositionOf = async (g: AlertGroupRecord): Promise<Disposition | null> =>
    store.get<Disposition>("inbox-disposition", alertGroupItemId(g.id));

  const reconcile = async (groupId: string, now: Date): Promise<void> => {
    const stored = await store.get<AlertGroupRecord>("alert-group", groupId);
    if (!stored) return;
    let g = stored;
    const members = await Promise.all(
      g.memberAlerts.map((id) => store.get<AlertRecord>("alert", id)),
    );
    const alerts = members.filter((m): m is AlertRecord => m !== null);
    const firing = alerts.filter((m) => m.status === "firing");
    const downSet = new Set(downNow.map((c) => c.id));
    const downMembers = downNow.filter((c) => g.memberChecks.includes(c.id) && downSet.has(c.id));

    if (g.state === "open") {
      const severity = groupSeverityOf(firing, downMembers);
      if (severity === null) {
        g = await update<AlertGroupRecord>("alert-group", g, {
          state: "closed",
          closedAt: iso(now),
        });
      } else if (severity !== g.severity) {
        g = await update<AlertGroupRecord>("alert-group", g, { severity });
      }
    }

    const senderNames = [
      ...new Set([
        ...alerts.map((a) => a.sender),
        ...(g.source === "detector" ||
        g.memberChecks.some((c) => c.startsWith(`${DETECTORS_SOURCE}:`))
          ? [DETECTORS_SOURCE]
          : []),
      ]),
    ];
    const route = matchRoute(routes, {
      severity: g.severity,
      entity: g.entity,
      senders: senderNames,
    });
    if (!route) return;
    // Spec 130 R5: a group made only of detector checks whose detectors are Inbox-only (a learned
    // detector without `push`) keeps its Inbox item and is never pushed.
    if (firing.length === 0 && g.memberChecks.length > 0 && opts.detectors?.pushes) {
      const prefix = `${DETECTORS_SOURCE}:`;
      const quiet = g.memberChecks.every(
        (id) => id.startsWith(prefix) && !opts.detectors?.pushes?.(id.slice(prefix.length)),
      );
      if (quiet) return;
    }
    const suppressed = isSuppressed(g, await dispositionOf(g), now);
    const reason = decideNotification({ group: g, route, now, defaults, suppressed });
    if (reason === null) return;

    const targets = route.notifiers.filter((n) => notifierRuntimes.has(n));
    if (targets.length === 0) return;
    const report = opts.health?.report({});
    const checks = g.memberChecks.map((id) => {
      const c = report?.checks.find((x) => x.id === id);
      return { name: c?.name ?? id, state: c?.state ?? "down" };
    });
    for (const name of targets) {
      const n = notifierRuntimes.get(name) as NotifierRuntime;
      queue.enqueue({
        groupId: g.id,
        notifier: name,
        route: route.name,
        reason,
        notification: buildNotification({
          group: g,
          alerts: reason === "resolved" ? alerts : firing,
          checks: reason === "resolved" ? [] : checks,
          linkBase: (n.linkBase ?? "").replace(/\/+$/, ""),
          reason,
        }),
      });
    }
    await update<AlertGroupRecord>(
      "alert-group",
      g,
      reason === "resolved"
        ? { resolvedNotifiedAt: iso(now) }
        : { lastNotifiedAt: iso(now), notifiedSeverity: g.severity },
    );
  };

  // --- evaluation ----------------------------------------------------------------------------

  const resolveStale = async (now: Date, touched: Set<string>): Promise<void> => {
    for (const a of await queryAll<AlertRecord>("alert", { status: "firing" })) {
      const after = senders.get(a.sender)?.staleAfterMs ?? defaults.staleAfterMs;
      if (now.getTime() - Date.parse(a.lastSeen) < after) continue;
      await update<AlertRecord>("alert", a, {
        status: "resolved",
        resolution: "stale",
        resolvedAt: iso(now),
      });
      touched.add(a.groupId);
    }
  };

  const foldHealth = async (now: Date, touched: Set<string>): Promise<void> => {
    if (!opts.health) return;
    downNow = opts.health
      .report({ state: "down" })
      .checks.filter((c) => c.state === "down")
      .map((c) => ({ id: c.id, source: c.source, name: c.name, entity: c.entity }));
    const groups = await openGroups();
    const fold = foldChecks(groups, downNow);
    for (const [id, memberChecks] of fold.members) {
      const g = groups.find((x) => x.id === id);
      if (!g) continue;
      await update<AlertGroupRecord>("alert-group", g, { memberChecks: [...memberChecks] });
      touched.add(id);
    }
    for (const c of fold.toOpen) {
      const key = checkGroupKey(c);
      if (key === null) continue;
      const g = await createGroup(now, {
        key,
        entity: c.entity,
        severity: checkSeverity(c),
        memberChecks: [c.id],
        source: isDetectorCheck(c) ? "detector" : undefined,
      } as Parameters<typeof createGroup>[1]);
      touched.add(g.id);
    }
  };

  const evaluate = (): Promise<void> =>
    serial(async () => {
      const now = clock();
      const touched = new Set<string>();
      await resolveStale(now, touched);
      await foldHealth(now, touched);
      for (const g of await openGroups()) touched.add(g.id);
      for (const id of touched) await reconcile(id, now);
    });

  let running = false;
  let timer: unknown = null;
  let inflight: Promise<void> | null = null;

  const schedule = (): void => {
    if (timer !== null) clearTimer(timer);
    timer = null;
    if (!running) return;
    timer = setTimer(() => {
      timer = null;
      void evaluateNow();
    }, defaults.evaluateEveryMs);
  };

  const evaluateNow = (): Promise<void> => {
    inflight ??= evaluate()
      .catch(() => undefined)
      .finally(() => {
        inflight = null;
        schedule();
      });
    return inflight;
  };

  // --- views ---------------------------------------------------------------------------------

  const groupView = async (g: AlertGroupRecord): Promise<AlertGroupView> => {
    const alerts = (
      await Promise.all(g.memberAlerts.map((id) => store.get<AlertRecord>("alert", id)))
    ).filter((a): a is AlertRecord => a !== null);
    const report = opts.health?.report({});
    const senderNames = [...new Set(alerts.map((a) => a.sender))];
    const route = matchRoute(routes, {
      severity: g.severity,
      entity: g.entity,
      senders: g.source === "detector" ? [...senderNames, DETECTORS_SOURCE] : senderNames,
    });
    const sent = await queryAll<NotificationRecord>("notification", { groupId: g.id });
    const last = new Map<string, NotificationRecord>();
    for (const n of sent) {
      const prev = last.get(n.notifier);
      if (!prev || prev.at < n.at) last.set(n.notifier, n);
    }
    return {
      id: g.id,
      key: g.key,
      entity: g.entity as AlertGroupView["entity"],
      state: g.state,
      severity: g.severity,
      openedAt: g.openedAt,
      closedAt: g.closedAt,
      lastNotifiedAt: g.lastNotifiedAt,
      alerts: alerts.map((a) => ({
        id: a.id,
        sender: a.sender,
        name: a.name,
        status: a.status,
        severity: a.severity,
        summary: a.summary,
        count: a.count,
        firstSeen: a.firstSeen,
        lastSeen: a.lastSeen,
      })),
      checks: g.memberChecks.map((id) => {
        const c = report?.checks.find((x) => x.id === id);
        return { id, name: c?.name ?? id, state: c?.state ?? "unknown" };
      }),
      route: route?.name ?? null,
      deliveries: [...last.values()].map((n) => ({
        notifier: n.notifier,
        outcome: n.outcome,
        at: n.at,
      })),
    };
  };

  const lastDelivery = async (
    notifier: string,
  ): Promise<{ outcome: NotificationOutcome; at: string } | null> => {
    const all = await queryAll<NotificationRecord>("notification", { notifier });
    const newest = all.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))[0];
    return newest ? { outcome: newest.outcome, at: newest.at } : null;
  };

  const lastAlertAt = async (sender: string): Promise<string | null> => {
    const all = await queryAll<AlertRecord>("alert", { sender });
    return all.reduce<string | null>(
      (m, a) => (m === null || a.lastSeen > m ? a.lastSeen : m),
      null,
    );
  };

  // --- the service ---------------------------------------------------------------------------

  return {
    start() {
      if (running) return;
      running = true;
      void evaluateNow();
    },
    stop() {
      running = false;
      if (timer !== null) clearTimer(timer);
      timer = null;
      queue.stop();
    },
    evaluateNow,

    authenticate(name, token) {
      const sender = senders.get(name);
      if (!sender) throw new AlertsError("alerts.unknown_sender", "That sender is not configured.");
      if (typeof token !== "string" || token === "" || sender.token === "") return false;
      return timingSafeEqual(sha(token), sha(sender.token));
    },

    async ingest(name, body) {
      const sender = senders.get(name);
      if (!sender) throw new AlertsError("alerts.unknown_sender", "That sender is not configured.");
      let parsed: IntakeAlert[];
      try {
        parsed = sender.format.parse(body);
      } catch (e) {
        if (isPortError(e, "Invalid")) {
          throw new AlertsError("alerts.bad_payload", redactSecrets(e.message).slice(0, 300));
        }
        throw e;
      }
      return serial(async () => {
        const now = clock();
        const world = worldNow();
        const touched = new Set<string>();
        const accepted: { fingerprint: string; groupId: string }[] = [];
        for (const a of parsed) accepted.push(await applyAlert(sender, a, world, now, touched));
        for (const id of touched) await reconcile(id, now);
        return { accepted };
      });
    },

    async groups(query) {
      const where: Record<string, string> = {};
      if (query?.state) where.state = query.state;
      if (query?.entity) where.entity = query.entity;
      const all = await queryAll<AlertGroupRecord>("alert-group", where);
      all.sort((a, b) => (a.openedAt < b.openedAt ? 1 : a.openedAt > b.openedAt ? -1 : 0));
      return Promise.all(all.slice(0, GROUP_LIST_MAX).map(groupView));
    },

    async group(id) {
      const g = await store.get<AlertGroupRecord>("alert-group", id);
      if (!g) throw new AlertsError("alerts.unknown_group", "That alert group was not found.");
      return groupView(g);
    },

    async settings() {
      return {
        notifiers: await Promise.all(
          [...notifierRuntimes.values()].map(async (n) => ({
            name: n.port.name,
            kind: n.port.kind,
            capabilities: n.port.capabilities(),
            lastDelivery: await lastDelivery(n.port.name),
          })),
        ),
        routes: routes.map((r) => ({
          name: r.name,
          match: r.match,
          notifiers: [...r.notifiers],
          sendResolved: r.sendResolved,
          repeatAfter: r.repeatAfterMs === null ? null : formatDuration(r.repeatAfterMs),
        })),
        senders: await Promise.all(
          [...senders.values()].map(async (s) => ({
            name: s.name,
            format: s.format.kind,
            lastAlertAt: await lastAlertAt(s.name),
          })),
        ),
        detectors: [...(opts.detectors?.views() ?? [])],
        defaults: {
          groupWindow: formatDuration(defaults.groupWindowMs),
          staleAfter: formatDuration(defaults.staleAfterMs),
          repeatAfter: formatDuration(defaults.repeatAfterMs),
          evaluateEvery: formatDuration(defaults.evaluateEveryMs),
        },
      };
    },

    async testNotifier(name) {
      const n = notifierRuntimes.get(name);
      if (!n) throw new AlertsError("alerts.unknown_notifier", "That notifier is not configured.");
      const now = clock();
      let outcome: NotificationOutcome = "sent";
      let error: string | null = null;
      try {
        await n.port.send(
          {
            title: "Test notification",
            body: "This is a test push from infra-plane.",
            severity: "info",
            url: `${(n.linkBase ?? "").replace(/\/+$/, "")}/settings`,
            resolved: false,
            actions: [],
            groupId: "test",
          },
          new Date(now.getTime() + 10_000),
        );
      } catch (e) {
        outcome = "failed";
        error = isPortError(e) ? e.code : "Unreachable";
      }
      const rec: NotificationRecord = {
        id: newId("notification"),
        version: 1,
        createdAt: now,
        groupId: "test",
        notifier: name,
        route: "",
        attempt: 1,
        reason: "test",
        outcome,
        error,
        at: iso(now),
      };
      await store.put("notification", rec);
      return { outcome, error };
    },

    onGroupOpened(listener) {
      groupListeners.push(listener);
    },

    idle: () => queue.idle(),
  };
};
