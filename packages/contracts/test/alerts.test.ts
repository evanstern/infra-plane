import { describe, expect, it } from "vitest";
import {
  alertGroupViewSchema,
  alertsConfigSchema,
  CHECK_KINDS,
  checkKindSchema,
  detectorViewSchema,
  ERROR_CODES,
  genericIntakeBodySchema,
  intakeAcceptedSchema,
  notificationSettingsViewSchema,
  parseDurationSec,
  TIMELINE_KINDS,
} from "../src/index.js";

const config = {
  defaults: { groupWindow: "5m", staleAfter: "2h", repeatAfter: "4h", evaluateEvery: "60s" },
  senders: [{ name: "uptime", format: "generic", tokenEnv: "IP_ALERT_TOKEN_UPTIME" }],
  notifiers: [
    {
      name: "phone",
      kind: "gotify",
      url: "https://gotify.example.internal",
      tokenEnv: "IP_GOTIFY_TOKEN",
    },
  ],
  routes: [
    {
      name: "critical",
      match: { severity: ["critical"] },
      notifiers: ["phone"],
      sendResolved: true,
    },
    { name: "default", match: {}, notifiers: ["phone"], repeatAfter: "12h" },
  ],
  detectors: [
    {
      name: "nightly-backup",
      kind: "freshness",
      entity: "vm:101",
      event: "backup.run",
      within: "26h",
    },
    {
      name: "cron-sync",
      kind: "heartbeat",
      entity: "stack:example/sync",
      every: "1h",
      token: "uptime",
    },
    {
      name: "transcoder",
      kind: "activity",
      entity: "workload:example/transcoder",
      floorPct: 1,
      window: "30m",
    },
  ],
};

describe("durations", () => {
  it("parse s, m, h and d to seconds and refuse the rest", () => {
    expect(parseDurationSec("60s")).toBe(60);
    expect(parseDurationSec("5m")).toBe(300);
    expect(parseDurationSec("2h")).toBe(7200);
    expect(parseDurationSec("1d")).toBe(86_400);
    for (const bad of ["", "5", "m5", "1.5h", "-1m", "0m", "5 m", "5w"]) {
      expect(parseDurationSec(bad), bad).toBeNull();
    }
  });
});

describe("alerts config", () => {
  it("accepts the contract example", () => {
    expect(alertsConfigSchema.safeParse(config).success).toBe(true);
  });

  it("accepts an empty file with defaults filled by the consumer", () => {
    expect(alertsConfigSchema.safeParse({}).success).toBe(true);
  });

  it("refuses a bad duration", () => {
    const bad = { ...config, defaults: { ...config.defaults, groupWindow: "five minutes" } };
    expect(alertsConfigSchema.safeParse(bad).success).toBe(false);
  });

  it("refuses a route naming an unknown notifier", () => {
    const bad = { ...config, routes: [{ name: "x", match: {}, notifiers: ["nope"] }] };
    expect(alertsConfigSchema.safeParse(bad).success).toBe(false);
  });

  it("refuses a heartbeat token naming an unknown sender", () => {
    const bad = {
      ...config,
      detectors: [{ name: "h", kind: "heartbeat", every: "1h", token: "nobody" }],
    };
    expect(alertsConfigSchema.safeParse(bad).success).toBe(false);
  });

  it("refuses duplicate names within a list", () => {
    const bad = { ...config, senders: [...config.senders, ...config.senders] };
    expect(alertsConfigSchema.safeParse(bad).success).toBe(false);
  });

  it("refuses an unknown detector kind, notifier kind and sender format", () => {
    const d = { ...config, detectors: [{ name: "z", kind: "learned" }] };
    expect(alertsConfigSchema.safeParse(d).success).toBe(false);
    const n = {
      ...config,
      notifiers: [{ name: "phone", kind: "pager", url: "https://x.example.internal" }],
    };
    expect(alertsConfigSchema.safeParse(n).success).toBe(false);
    const s = { ...config, senders: [{ name: "uptime", format: "xml", tokenEnv: "T" }] };
    expect(alertsConfigSchema.safeParse(s).success).toBe(false);
  });

  it("refuses a bad entity key and an unknown freshness event kind", () => {
    const e = {
      ...config,
      detectors: [
        { name: "f", kind: "freshness", entity: "host9", event: "backup.run", within: "1h" },
      ],
    };
    expect(alertsConfigSchema.safeParse(e).success).toBe(false);
    const k = {
      ...config,
      detectors: [{ name: "f", kind: "freshness", entity: "vm:1", event: "deploy", within: "1h" }],
    };
    expect(alertsConfigSchema.safeParse(k).success).toBe(false);
  });

  it("refuses an activity detector with neither container nor entity", () => {
    const bad = {
      ...config,
      detectors: [{ name: "a", kind: "activity", floorPct: 1, window: "30m" }],
    };
    expect(alertsConfigSchema.safeParse(bad).success).toBe(false);
  });

  it("carries env var names, never values", () => {
    const parsed = alertsConfigSchema.parse(config);
    expect(parsed.senders[0]?.tokenEnv).toBe("IP_ALERT_TOKEN_UPTIME");
  });
});

describe("generic intake body", () => {
  const alert = {
    id: "disk-full",
    status: "firing",
    severity: "critical",
    name: "Disk almost full",
    summary: "92% used",
    entity: "vm:101",
    labels: { mount: "/" },
    startedAt: "2026-12-11T10:00:00Z",
  };

  it("accepts the documented payload and applies defaults", () => {
    expect(genericIntakeBodySchema.safeParse({ alerts: [alert] }).success).toBe(true);
    const min = genericIntakeBodySchema.parse({ alerts: [{ name: "x", status: "firing" }] });
    expect(min.alerts[0]?.severity).toBe("warning");
  });

  it("bounds the request at 100 alerts and refuses an empty one", () => {
    expect(genericIntakeBodySchema.safeParse({ alerts: [] }).success).toBe(false);
    const many = Array.from({ length: 101 }, (_, i) => ({ ...alert, id: `a${i}` }));
    expect(genericIntakeBodySchema.safeParse({ alerts: many }).success).toBe(false);
  });

  it("refuses an unknown status or severity", () => {
    expect(
      genericIntakeBodySchema.safeParse({ alerts: [{ ...alert, status: "weird" }] }).success,
    ).toBe(false);
    expect(
      genericIntakeBodySchema.safeParse({ alerts: [{ ...alert, severity: "meh" }] }).success,
    ).toBe(false);
  });
});

describe("served views", () => {
  it("round-trip intake answer, group, detector and settings", () => {
    const accepted = { accepted: [{ fingerprint: "uptime:disk-full", groupId: "g1" }] };
    expect(intakeAcceptedSchema.parse(accepted)).toEqual(accepted);
    const group = {
      id: "g1",
      key: "vm:101",
      entity: "vm:101",
      state: "open",
      severity: "critical",
      openedAt: "2026-12-11T10:00:00.000Z",
      closedAt: null,
      lastNotifiedAt: null,
      alerts: [
        {
          id: "uptime:disk-full:1",
          sender: "uptime",
          name: "Disk almost full",
          status: "firing",
          severity: "critical",
          summary: "92% used",
          count: 3,
          firstSeen: "2026-12-11T10:00:00.000Z",
          lastSeen: "2026-12-11T10:05:00.000Z",
        },
      ],
      checks: [{ id: "gatus-example:web_shop", name: "shop", state: "down" }],
      route: "critical",
      deliveries: [{ notifier: "phone", outcome: "sent", at: "2026-12-11T10:00:01.000Z" }],
    };
    expect(alertGroupViewSchema.parse(group)).toEqual(group);
    const detector = {
      name: "cron-sync",
      kind: "heartbeat",
      entity: "stack:example/sync",
      params: { every: "1h" },
      state: "down",
      since: "2026-12-11T10:00:00.000Z",
      reason: "No heartbeat since 09:00",
    };
    expect(detectorViewSchema.parse(detector)).toEqual(detector);
    const settings = {
      notifiers: [
        {
          name: "phone",
          kind: "gotify",
          capabilities: { actions: false, priority: true, markdown: true },
          lastDelivery: null,
        },
      ],
      routes: [
        {
          name: "default",
          match: {},
          notifiers: ["phone"],
          sendResolved: false,
          repeatAfter: "12h",
        },
      ],
      senders: [{ name: "uptime", format: "generic", lastAlertAt: null }],
      detectors: [detector],
      defaults: config.defaults,
    };
    expect(notificationSettingsViewSchema.parse(settings)).toEqual(settings);
  });
});

describe("registry and kinds", () => {
  it("registers the alert codes with the contract statuses", () => {
    const want: Record<string, number> = {
      "alerts.bad_token": 401,
      "alerts.bad_payload": 400,
      "alerts.unknown_sender": 404,
      "alerts.too_large": 413,
      "alerts.rate_limited": 429,
      "alerts.unknown_group": 404,
      "alerts.unknown_notifier": 404,
    };
    for (const [code, status] of Object.entries(want)) {
      const entry = (ERROR_CODES as Record<string, { status: number }>)[code];
      expect(entry?.status, code).toBe(status);
    }
    expect(ERROR_CODES["alerts.rate_limited"].retryable).toBe(true);
  });

  it("adds the timeline kinds and the detector check kind", () => {
    for (const k of ["alert.fired", "alert.resolved", "notification.sent"]) {
      expect(TIMELINE_KINDS as readonly string[]).toContain(k);
    }
    expect(CHECK_KINDS as readonly string[]).toContain("detector");
    expect(checkKindSchema.safeParse("detector").success).toBe(true);
  });
});
