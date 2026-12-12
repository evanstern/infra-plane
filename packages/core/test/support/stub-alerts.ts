// In-test pieces of the alert service: a generic-shaped intake format, a recording notifier and a
// stub health report. Core tests cannot import adapter packages.
import type { HealthCheckView, HealthReportQuery, HealthReportView } from "@infra-plane/contracts";
import type { AlertIntakeFormat, IntakeAlert } from "../../src/ports/alert-intake.js";
import { PortError, type PortErrorCode } from "../../src/ports/errors.js";
import type { Notification, NotifierPort } from "../../src/ports/notifier.js";

/** Body `{ alerts: [{ id, status, severity?, name, summary?, entity?, labels? }] }`. */
export const stubFormat: AlertIntakeFormat = {
  kind: "generic",
  parse(body) {
    const list = (body as { alerts?: unknown })?.alerts;
    if (!Array.isArray(list)) throw new PortError("Invalid", "alerts: must be an array");
    return list.map((raw, i): IntakeAlert => {
      const a = raw as Record<string, unknown>;
      if (typeof a.name !== "string") throw new PortError("Invalid", `alerts[${i}].name: required`);
      return {
        fingerprint: String(a.id ?? a.name),
        name: a.name,
        status: a.status === "resolved" ? "resolved" : "firing",
        severity: (a.severity as IntakeAlert["severity"]) ?? "warning",
        summary: typeof a.summary === "string" ? a.summary : null,
        labels: (a.labels as Record<string, string>) ?? {},
        startedAt: null,
        entityHint: typeof a.entity === "string" ? a.entity : null,
      };
    });
  },
};

export interface StubNotifier extends NotifierPort {
  sent: Notification[];
  failWith: PortErrorCode | null;
  /** Never answers, like a hung notifier. */
  hang: boolean;
}

export const createStubNotifier = (name = "phone"): StubNotifier => {
  const n: StubNotifier = {
    name,
    kind: "stub",
    sent: [],
    failWith: null,
    hang: false,
    capabilities: () => ({ actions: true, priority: true, markdown: true }),
    send: async (notification) => {
      if (n.hang) return new Promise<never>(() => undefined);
      if (n.failWith) throw new PortError(n.failWith, "stub failure token=abc123");
      n.sent.push(notification);
      return { providerId: String(n.sent.length) };
    },
  };
  return n;
};

export interface StubHealth {
  checks: HealthCheckView[];
  report(query?: HealthReportQuery): HealthReportView;
}

export const downCheck = (
  id: string,
  entity: string | null,
  source = "gatus",
  state: HealthCheckView["state"] = "down",
): HealthCheckView => ({
  id: `${source}:${id}`,
  source,
  name: id,
  group: null,
  entity,
  kind: source === "detectors" ? "detector" : "http",
  intervalSec: 60,
  state,
  since: null,
  last: null,
  history: [],
});

export const createStubHealth = (checks: HealthCheckView[] = []): StubHealth => {
  const h: StubHealth = {
    checks,
    report: (query) => ({
      checks: query?.state ? h.checks.filter((c) => c.state === query.state) : h.checks,
      findings: [],
      metrics: [],
      sources: [],
    }),
  };
  return h;
};
