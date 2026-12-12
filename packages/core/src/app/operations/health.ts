// Read-only health operations (spec 045, ADR-0022): get_health_report and get_entity_health. They
// serve the same bodies as GET /api/health/report and GET /api/health/entities/:key. They need the
// health service, which exists when a health source or a runtime host is configured, so otherwise
// they are left out of every tool set (ADR-0022 point 4).
import { healthReportQuerySchema } from "@infra-plane/contracts";
import { z } from "zod";
import { GateError, isGateError } from "../../domain/plan.js";
import { defineOperation } from "./registry.js";
import { type OperationServices, refusalOf } from "./types.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;
const REQUIRES = { port: "health", feature: "sources" } as const;

const healthOf = (services: OperationServices) => {
  if (!services.health)
    throw new GateError("unsupported", "No health source or runtime host is configured.");
  return services.health;
};

const gated = <T>(fn: () => T): T => {
  try {
    return fn();
  } catch (err) {
    if (isGateError(err)) throw refusalOf(err);
    throw err;
  }
};

export const getHealthReport = defineOperation({
  id: "get_health_report",
  description:
    "Reads the health report: every check (monitor checks and container health checks) with its " +
    "state (up, down, flapping, silent), where it sits, and its recent history, worst first; the " +
    "findings (checks that need attention, disk pressure, uncapped logs); host metrics; and every " +
    "source with its last read time and error. `state` keeps only checks in that state; " +
    "`findingsOnly` leaves out the checks and metrics.",
  input: z.object({
    state: healthReportQuerySchema.shape.state.describe(
      "Only checks in this state: up, down, flapping or silent.",
    ),
    findingsOnly: healthReportQuerySchema.shape.findingsOnly.describe(
      "True to return only the findings and the sources.",
    ),
  }),
  effect: "read",
  requires: REQUIRES,
  hints: READ_ONLY,
  run: async ({ services }, { state, findingsOnly }) =>
    gated(() => ({
      ...healthOf(services).report({
        ...(state !== undefined ? { state } : {}),
        ...(findingsOnly !== undefined ? { findingsOnly } : {}),
      }),
    })),
});

export const getEntityHealth = defineOperation({
  id: "get_entity_health",
  description:
    "Reads the health of one entity and everything below it: its checks, findings and host " +
    "metrics, and `worst`, the worst check state (down, flapping, silent, up) or null when it has " +
    "none. The entity is a key such as vm:<vmid>, host:<name>, stack:<host>/<stack> or " +
    "workload:<host>/<id>.",
  input: z.object({
    entity: z
      .string()
      .min(1)
      .describe("The entity key, for example stack:docker-example-01/shop or vm:9001."),
  }),
  effect: "read",
  requires: REQUIRES,
  hints: READ_ONLY,
  audit: { target: (a) => ({ entity: a.entity }) },
  run: async ({ services }, { entity }) => gated(() => ({ ...healthOf(services).entity(entity) })),
});
