// Read operations over alerts and detectors (spec 059, FR-008, ADR-0022): list_alert_groups,
// get_alert_group and list_detectors. They serve the bodies of GET /api/alerts/groups,
// /groups/:id and /detectors. Each needs its service, which exists only when `IP_ALERTS_FILE` (or
// the demo) configures alerts, so otherwise they are left out of every tool set (ADR-0022 point 4).
// "Send a test" has no operation on purpose: it is an operator-only HTTP action.
import {
  alertGroupsQuerySchema,
  alertGroupViewSchema,
  detectorBaselineViewSchema,
  detectorStateSchema,
  detectorViewSchema,
} from "@infra-plane/contracts";
import { z } from "zod";
import { GateError, isGateError } from "../../domain/plan.js";
import { AlertsError, isAlertsError } from "../alerts/errors.js";
import { defineOperation } from "./registry.js";
import { type OperationServices, refusalOf } from "./types.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;

const gated = async <T>(fn: () => T | Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (isGateError(err) || isAlertsError(err)) throw refusalOf(err);
    throw err;
  }
};

const alertsOf = (services: OperationServices) => {
  if (!services.alerts) throw new GateError("unsupported", "Alerts are not configured.");
  return services.alerts;
};

const detectorsOf = (services: OperationServices) => {
  if (!services.detectors) throw new GateError("unsupported", "No detectors are configured.");
  return services.detectors;
};

export const listAlertGroups = defineOperation({
  id: "list_alert_groups",
  description:
    "Lists alert groups, newest first: the alerts on one entity (or from one sender with the " +
    "same name) that are one problem, with each group's severity, state (open or closed), " +
    "member alerts, member health checks that are down, the route that matched and the last " +
    "delivery per notifier. `state` keeps open or closed groups; `entity` keeps one entity key.",
  input: z.object({
    state: alertGroupsQuerySchema.shape.state.describe(
      "Only groups in this state: open or closed.",
    ),
    entity: alertGroupsQuerySchema.shape.entity.describe("Only groups on this entity key."),
  }),
  output: z.object({ groups: z.array(alertGroupViewSchema) }),
  effect: "read",
  requires: { port: "alerts", feature: "groups" },
  hints: READ_ONLY,
  evidence: { target: (a) => (a.entity ? `alert groups on ${a.entity}` : "alert groups") },
  run: async ({ services }, { state, entity }) =>
    gated(async () => ({
      groups: await alertsOf(services).groups({
        ...(state !== undefined ? { state } : {}),
        ...(entity !== undefined ? { entity } : {}),
      }),
    })),
});

export const getAlertGroup = defineOperation({
  id: "get_alert_group",
  description:
    "Reads one alert group by id: its alerts (sender, name, count, first and last seen), member " +
    "checks, severity, when it opened, closed and was last pushed, and the delivery outcomes.",
  input: z.object({
    id: z.string().min(1).describe("The alert group id, from list_alert_groups."),
  }),
  output: alertGroupViewSchema,
  effect: "read",
  requires: { port: "alerts", feature: "groups" },
  hints: READ_ONLY,
  audit: { target: (a) => ({ id: a.id }) },
  evidence: { target: (a) => `alert group ${a.id}` },
  run: async ({ services }, { id }) => gated(() => alertsOf(services).group(id)),
});

export const listDetectors = defineOperation({
  id: "list_detectors",
  description:
    "Lists the declared silent-failure detectors (heartbeat, activity, freshness, expiry, learned) with their " +
    "parameters, state (up, down, silent), since when, and the reason in plain words. `entity` " +
    "keeps detectors on one entity key; `state` keeps detectors in that state.",
  input: z.object({
    entity: z.string().optional().describe("Only detectors on this entity key."),
    state: detectorStateSchema
      .optional()
      .describe("Only detectors in this state: up, down or silent."),
  }),
  output: z.object({ detectors: z.array(detectorViewSchema) }),
  effect: "read",
  requires: { port: "detectors", feature: "list" },
  hints: READ_ONLY,
  evidence: { target: (a) => (a.entity ? `detectors on ${a.entity}` : "detectors") },
  run: async ({ services }, { entity, state }) =>
    gated(() => ({
      detectors: detectorsOf(services)
        .views()
        .filter(
          (d) =>
            (entity === undefined || d.entity === entity) &&
            (state === undefined || d.state === state),
        ),
    })),
});

export const getDetectorBaseline = defineOperation({
  id: "get_detector_baseline",
  description:
    "Reads the learned baseline of one `learned` detector (spec 130): the median activity for " +
    "each hour of the week (0 is Monday 00:00 in the stated time zone), the last 24 completed " +
    "hours against their baseline, the metrics-history source that serves it, the detector's " +
    "state and reason, and how many days of history it has while it is still collecting. Names " +
    "come from list_detectors.",
  input: z.object({
    detector: z.string().min(1).describe("The name of a learned detector, from list_detectors."),
  }),
  output: detectorBaselineViewSchema,
  effect: "read",
  requires: { port: "detectors", feature: "list" },
  hints: READ_ONLY,
  audit: { target: (a) => ({ detector: a.detector }) },
  evidence: { target: (a) => `baseline of detector ${a.detector}` },
  run: async ({ services }, { detector }) =>
    gated(async () => {
      const view = await detectorsOf(services).baseline(detector);
      if (!view)
        throw new AlertsError("alerts.unknown_detector", `No learned detector named ${detector}.`);
      return view;
    }),
});
