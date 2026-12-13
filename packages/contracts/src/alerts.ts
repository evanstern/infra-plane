// Alerts and silent-failure detectors on the wire (spec 059, ADR-0030): intake bodies, served
// views, the `IP_ALERTS_FILE` config schema and the notifier capability record. Runtime-neutral:
// nothing here names a sender or a notifier product beyond the adapter kind strings.
import { z } from "zod";
import { entityKeySchema, timelineKindSchema } from "./timeline.js";

export const ALERT_STATUSES = ["firing", "resolved"] as const;
export const ALERT_SEVERITIES = ["critical", "warning", "info"] as const;
export const ALERT_RESOLUTIONS = ["sender", "stale"] as const;
export const GROUP_STATES = ["open", "closed"] as const;
export const INTAKE_FORMATS = ["generic", "alertmanager"] as const;
export const NOTIFIER_KINDS = ["gotify", "fake"] as const;
export const DETECTOR_KIND_NAMES = [
  "heartbeat",
  "activity",
  "freshness",
  "expiry",
  "learned",
] as const;
export const NOTIFICATION_REASONS = ["opened", "escalated", "repeat", "resolved", "test"] as const;
export const NOTIFICATION_OUTCOMES = ["sent", "failed"] as const;
export const DETECTOR_STATES = ["up", "down", "silent"] as const;

/** Limits from the contract: alerts per request, and the body size the intake refuses above. */
export const INTAKE_MAX_ALERTS = 100;
export const INTAKE_MAX_BYTES = 256 * 1024;

export const alertStatusSchema = z.enum(ALERT_STATUSES);
export const alertSeveritySchema = z.enum(ALERT_SEVERITIES);
export const alertResolutionSchema = z.enum(ALERT_RESOLUTIONS);
export const groupStateSchema = z.enum(GROUP_STATES);
export const intakeFormatSchema = z.enum(INTAKE_FORMATS);
export const notifierKindSchema = z.enum(NOTIFIER_KINDS);
export const detectorKindNameSchema = z.enum(DETECTOR_KIND_NAMES);
export const notificationReasonSchema = z.enum(NOTIFICATION_REASONS);
export const notificationOutcomeSchema = z.enum(NOTIFICATION_OUTCOMES);
export const detectorStateSchema = z.enum(DETECTOR_STATES);
export type AlertStatus = z.infer<typeof alertStatusSchema>;
export type AlertSeverity = z.infer<typeof alertSeveritySchema>;
export type AlertResolution = z.infer<typeof alertResolutionSchema>;
export type GroupState = z.infer<typeof groupStateSchema>;
export type IntakeFormatKind = z.infer<typeof intakeFormatSchema>;
export type NotifierKind = z.infer<typeof notifierKindSchema>;
export type DetectorKindName = z.infer<typeof detectorKindNameSchema>;
export type NotificationReason = z.infer<typeof notificationReasonSchema>;
export type NotificationOutcome = z.infer<typeof notificationOutcomeSchema>;
export type DetectorState = z.infer<typeof detectorStateSchema>;

const UNIT_SEC = { s: 1, m: 60, h: 3600, d: 86_400 } as const;
const DURATION_RE = /^([1-9][0-9]*)([smhd])$/;

/** `5m`, `2h`, `60s`, `1d` to whole seconds; null for anything else. */
export const parseDurationSec = (s: string): number | null => {
  const m = DURATION_RE.exec(s);
  if (!m) return null;
  return Number(m[1]) * UNIT_SEC[m[2] as keyof typeof UNIT_SEC];
};

export const durationSchema = z
  .string()
  .refine((s) => parseDurationSec(s) !== null, { message: "a duration like 30s, 5m, 2h or 1d" });

// --- Intake wire -----------------------------------------------------------------------------

export const genericAlertSchema = z.object({
  /** The sender's own id; a hash of name and labels stands in when absent. */
  id: z.string().min(1).max(200).optional(),
  status: alertStatusSchema,
  severity: alertSeveritySchema.default("warning"),
  name: z.string().min(1).max(200),
  summary: z.string().max(2000).optional(),
  entity: z.string().optional(),
  labels: z.record(z.string(), z.string()).default({}),
  startedAt: z.string().optional(),
});
export type GenericAlert = z.infer<typeof genericAlertSchema>;

export const genericIntakeBodySchema = z.object({
  alerts: z.array(genericAlertSchema).min(1).max(INTAKE_MAX_ALERTS),
});
export type GenericIntakeBody = z.infer<typeof genericIntakeBodySchema>;

export const intakeAcceptedSchema = z.object({
  accepted: z.array(z.object({ fingerprint: z.string(), groupId: z.string() })),
});
export type IntakeAccepted = z.infer<typeof intakeAcceptedSchema>;

// --- Served views ----------------------------------------------------------------------------

export const alertSummarySchema = z.object({
  id: z.string(),
  sender: z.string(),
  name: z.string(),
  status: alertStatusSchema,
  severity: alertSeveritySchema,
  summary: z.string().nullable(),
  count: z.number().int().nonnegative(),
  firstSeen: z.string(),
  lastSeen: z.string(),
});
export type AlertSummaryView = z.infer<typeof alertSummarySchema>;

export const alertGroupViewSchema = z.object({
  id: z.string(),
  key: z.string(),
  entity: entityKeySchema.nullable(),
  state: groupStateSchema,
  severity: alertSeveritySchema,
  openedAt: z.string(),
  closedAt: z.string().nullable(),
  lastNotifiedAt: z.string().nullable(),
  alerts: z.array(alertSummarySchema),
  checks: z.array(z.object({ id: z.string(), name: z.string(), state: z.string() })),
  /** The route that matched, or null when none did. */
  route: z.string().nullable(),
  /** Last delivery per notifier. */
  deliveries: z.array(
    z.object({ notifier: z.string(), outcome: notificationOutcomeSchema, at: z.string() }),
  ),
});
export type AlertGroupView = z.infer<typeof alertGroupViewSchema>;

export const alertGroupsQuerySchema = z.object({
  state: groupStateSchema.optional(),
  entity: z.string().optional(),
});
export type AlertGroupsQuery = z.infer<typeof alertGroupsQuerySchema>;

export const detectorViewSchema = z.object({
  name: z.string(),
  kind: detectorKindNameSchema,
  entity: entityKeySchema.nullable(),
  /** The declared parameters, never a secret. */
  params: z.record(z.string(), z.unknown()),
  state: detectorStateSchema,
  since: z.string().nullable(),
  reason: z.string(),
  /** Spec 130: the metrics-history instance serving a `learned` detector; absent for other kinds. */
  historySource: z.string().nullable().optional(),
});
export type DetectorView = z.infer<typeof detectorViewSchema>;

/** One hour of a learned detector's last day against its baseline (spec 130). */
export const detectorBaselineHourSchema = z.object({
  /** Start of the hour, ISO. */
  hour: z.string(),
  value: z.number().nullable(),
  baseline: z.number().nullable(),
});
export type DetectorBaselineHour = z.infer<typeof detectorBaselineHourSchema>;

/** The baseline of one learned detector (spec 130): by hour of the week, the last hours, state. */
export const detectorBaselineViewSchema = z.object({
  detector: z.string(),
  state: detectorStateSchema,
  reason: z.string(),
  /** The metrics-history instance that serves it; null when none could be chosen. */
  source: z.string().nullable(),
  /** `cpu`, or `events:<timeline kind>`. */
  signal: z.string(),
  /** `%` for cpu, `per hour` for events. */
  unit: z.string(),
  timeZone: z.string(),
  params: z.record(z.string(), z.unknown()),
  /** Whole days of history seen and needed; set while the detector is still collecting. */
  collecting: z.object({ haveDays: z.number(), needDays: z.number() }).nullable(),
  /** The median per hour of the week, 0 to 167 from Monday 00:00 in `timeZone`. */
  byHourOfWeek: z.array(z.object({ weekHour: z.number().int(), value: z.number().nullable() })),
  /** The last 24 completed hours, oldest first. */
  recent: z.array(detectorBaselineHourSchema),
});
export type DetectorBaselineView = z.infer<typeof detectorBaselineViewSchema>;

export const notifierCapabilitiesSchema = z.object({
  actions: z.boolean(),
  priority: z.boolean(),
  markdown: z.boolean(),
});
export type NotifierCapabilitiesView = z.infer<typeof notifierCapabilitiesSchema>;

export const routeMatchSchema = z.object({
  severity: z.array(alertSeveritySchema).optional(),
  /** Entity key prefixes, for example `vm:` or `stack:example/`. */
  entityPrefix: z.array(z.string()).optional(),
  sender: z.array(z.string()).optional(),
});
export type RouteMatch = z.infer<typeof routeMatchSchema>;

export const notificationSettingsViewSchema = z.object({
  notifiers: z.array(
    z.object({
      name: z.string(),
      kind: z.string(),
      capabilities: notifierCapabilitiesSchema,
      lastDelivery: z.object({ outcome: notificationOutcomeSchema, at: z.string() }).nullable(),
    }),
  ),
  routes: z.array(
    z.object({
      name: z.string(),
      match: routeMatchSchema,
      notifiers: z.array(z.string()),
      sendResolved: z.boolean(),
      repeatAfter: z.string().nullable(),
    }),
  ),
  senders: z.array(
    z.object({ name: z.string(), format: z.string(), lastAlertAt: z.string().nullable() }),
  ),
  detectors: z.array(detectorViewSchema),
  defaults: z.object({
    groupWindow: z.string(),
    staleAfter: z.string(),
    repeatAfter: z.string(),
    evaluateEvery: z.string(),
  }),
});
export type NotificationSettingsView = z.infer<typeof notificationSettingsViewSchema>;

/** The answer of "Send a test": the push is recorded either way; `error` is a port error code. */
export const testSendResultSchema = z.object({
  outcome: notificationOutcomeSchema,
  error: z.string().nullable(),
});
export type TestSendResult = z.infer<typeof testSendResultSchema>;

// --- Deployment file (`IP_ALERTS_FILE`) ------------------------------------------------------

const name = z.string().min(1).max(64);

export const alertsDefaultsSchema = z.object({
  groupWindow: durationSchema.default("5m"),
  staleAfter: durationSchema.default("2h"),
  repeatAfter: durationSchema.default("4h"),
  evaluateEvery: durationSchema.default("60s"),
});
export type AlertsDefaults = z.infer<typeof alertsDefaultsSchema>;

export const senderConfigSchema = z.object({
  name,
  format: intakeFormatSchema,
  /** The environment variable holding the bearer token (values live in a vault). */
  tokenEnv: z.string().min(1),
  staleAfter: durationSchema.optional(),
});
export type SenderConfig = z.infer<typeof senderConfigSchema>;

export const notifierConfigSchema = z.object({
  name,
  kind: notifierKindSchema,
  url: z.string().optional(),
  tokenEnv: z.string().optional(),
  /** The public origin of infra-plane, used for the push's links. */
  linkBase: z.string().optional(),
});
export type NotifierConfig = z.infer<typeof notifierConfigSchema>;

export const routeConfigSchema = z.object({
  name,
  match: routeMatchSchema,
  notifiers: z.array(z.string()).min(1),
  sendResolved: z.boolean().default(false),
  repeatAfter: durationSchema.optional(),
});
export type RouteConfig = z.infer<typeof routeConfigSchema>;

const detectorBase = { name, entity: entityKeySchema.optional() };

export const heartbeatDetectorSchema = z.object({
  ...detectorBase,
  kind: z.literal("heartbeat"),
  every: durationSchema,
  grace: durationSchema.optional(),
  /** The name of the sender whose token authenticates the pings. */
  token: z.string().optional(),
});
export const activityDetectorSchema = z
  .object({
    ...detectorBase,
    kind: z.literal("activity"),
    /** `<host>/<name>` of a runtime container; or `host` for a host; or the entity alone. */
    container: z.string().optional(),
    host: z.string().optional(),
    metric: z.literal("cpu").default("cpu"),
    floorPct: z.number().min(0).max(100),
    window: durationSchema,
  })
  .refine((d) => d.container !== undefined || d.host !== undefined || d.entity !== undefined, {
    message: "an activity detector needs a container, a host or an entity",
  });
export const freshnessDetectorSchema = z.object({
  ...detectorBase,
  kind: z.literal("freshness"),
  entity: entityKeySchema,
  /** The Timeline kind whose newest event must be recent. */
  event: timelineKindSchema,
  within: durationSchema,
});
/**
 * `expiry { subject, threshold }` (spec 065 D9): one threshold of one expiry item or tunnel. The
 * expiry service declares these itself, one per item and threshold, so a push goes out once per
 * threshold; a file may also declare one by hand. `subject` is an item or tunnel id from the
 * Expiry report.
 */
export const expiryDetectorSchema = z.object({
  ...detectorBase,
  kind: z.literal("expiry"),
  subject: z.string().min(1),
  /** `soon`: inside the soon window; `expired`: past `notAfter`; `down`: a tunnel not seen. */
  threshold: z.enum(["soon", "expired", "down"]),
});
/**
 * `learned { container | host | entity, signal, weeks, dropPct, sustain, minHistory, floorPct,
 * push }` (spec 130, ADR-0121): the subject is much quieter than it usually is at this hour of the
 * week. `signal` is `cpu` or `events` (then `event` names the Timeline kind and `entity` the
 * Timeline entity). Silent until `minHistory` of history exists; Inbox only unless `push`.
 */
export const learnedDetectorSchema = z
  .object({
    ...detectorBase,
    kind: z.literal("learned"),
    container: z.string().optional(),
    host: z.string().optional(),
    signal: z.enum(["cpu", "events"]).default("cpu"),
    /** The Timeline kind counted per hour, for `signal: events`. */
    event: timelineKindSchema.optional(),
    /** Past weeks the baseline takes its median over. */
    weeks: z.number().int().min(1).max(12).default(4),
    /** A drop is each sustained hour under this percent of its baseline. */
    dropPct: z.number().gt(0).lt(100).default(25),
    /** How long the drop must last: whole hours, 1h to 24h. */
    sustain: durationSchema.default("2h"),
    /** History needed before the detector judges. */
    minHistory: durationSchema.default("14d"),
    /** A baseline hour below this (percent CPU, or events an hour) is too quiet to judge. */
    floorPct: z.number().min(0).default(0.5),
    /** Push to the routes' notifiers; false: the Inbox item only. */
    push: z.boolean().default(false),
  })
  .superRefine((d, ctx) => {
    if (d.container === undefined && d.host === undefined && d.entity === undefined) {
      ctx.addIssue({
        code: "custom",
        message: "a learned detector needs a container, a host or an entity",
      });
    }
    if (d.signal === "events") {
      if (d.event === undefined) {
        ctx.addIssue({ code: "custom", path: ["event"], message: "signal events needs an event" });
      }
      if (d.entity === undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["entity"],
          message: "signal events needs an entity",
        });
      }
    }
    const sustain = parseDurationSec(d.sustain);
    if (sustain === null || sustain % 3600 !== 0 || sustain < 3600 || sustain > 86_400) {
      ctx.addIssue({
        code: "custom",
        path: ["sustain"],
        message: "a whole number of hours from 1h to 24h",
      });
    }
    const min = parseDurationSec(d.minHistory);
    if (min !== null && min > d.weeks * 7 * 86_400) {
      ctx.addIssue({
        code: "custom",
        path: ["minHistory"],
        message: "must not be longer than the weeks the baseline reads",
      });
    }
  });
export const detectorConfigSchema = z.union([
  heartbeatDetectorSchema,
  activityDetectorSchema,
  freshnessDetectorSchema,
  expiryDetectorSchema,
  learnedDetectorSchema,
]);
export type DetectorConfig = z.infer<typeof detectorConfigSchema>;

const uniqueNames = (items: readonly { name: string }[]): boolean =>
  new Set(items.map((i) => i.name)).size === items.length;

export const alertsConfigSchema = z
  .object({
    defaults: alertsDefaultsSchema.default(() => alertsDefaultsSchema.parse({})),
    senders: z.array(senderConfigSchema).default([]),
    notifiers: z.array(notifierConfigSchema).default([]),
    routes: z.array(routeConfigSchema).default([]),
    detectors: z.array(detectorConfigSchema).default([]),
  })
  .superRefine((c, ctx) => {
    for (const key of ["senders", "notifiers", "routes", "detectors"] as const) {
      if (!uniqueNames(c[key])) {
        ctx.addIssue({ code: "custom", path: [key], message: "names must be unique" });
      }
    }
    const notifiers = new Set(c.notifiers.map((n) => n.name));
    c.routes.forEach((r, i) => {
      for (const n of r.notifiers) {
        if (!notifiers.has(n)) {
          ctx.addIssue({
            code: "custom",
            path: ["routes", i, "notifiers"],
            message: `unknown notifier "${n}"`,
          });
        }
      }
    });
    const senders = new Set(c.senders.map((s) => s.name));
    c.detectors.forEach((d, i) => {
      if (d.kind === "heartbeat" && d.token !== undefined && !senders.has(d.token)) {
        ctx.addIssue({
          code: "custom",
          path: ["detectors", i, "token"],
          message: `unknown sender "${d.token}"`,
        });
      }
    });
  });
export type AlertsConfig = z.infer<typeof alertsConfigSchema>;
