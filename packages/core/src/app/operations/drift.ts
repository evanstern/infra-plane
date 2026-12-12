// The read-only drift operation (spec 056, ADR-0022): get_drift serves the same bodies as
// GET /api/drift and GET /api/drift/:host/:stack. It needs the drift service, which exists when a
// desired-state source is configured, so otherwise it is left out of every tool set (ADR-0022
// point 4).
import { z } from "zod";
import { GateError, isGateError } from "../../domain/plan.js";
import { defineOperation } from "./registry.js";
import { type OperationServices, refusalOf } from "./types.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;
const REQUIRES = { port: "drift", feature: "sources" } as const;

const driftOf = (services: OperationServices) => {
  if (!services.drift) throw new GateError("unsupported", "No desired-state source is configured.");
  return services.drift;
};

export const getDrift = defineOperation({
  id: "get_drift",
  description:
    "Reads desired vs actual: what the declared sources (an infrastructure repository, the service " +
    "catalog) say each stack should be, what is on each host's disk when a source reads it, and " +
    "what runs. With no arguments it lists every stack worst first, each with a state per column " +
    "(in-sync, drifted, missing, unknown) and its findings (undeclared, not-running, image-differs, " +
    "unit-missing, unit-extra, host-differs, on-host-differs, conflicting-declarations, " +
    "unresolved-variable), plus every source with its last read and any file it could not read. " +
    "With host and stack it reads that one stack, with its per-unit images.",
  input: z.object({
    host: z.string().min(1).optional().describe("The runtime host's name; with stack, one stack."),
    stack: z.string().min(1).optional().describe("The stack's name; with host, one stack."),
  }),
  effect: "read",
  requires: REQUIRES,
  hints: READ_ONLY,
  audit: {
    target: (a) =>
      a.host !== undefined && a.stack !== undefined ? { host: a.host, stack: a.stack } : null,
  },
  run: async ({ services }, { host, stack }) => {
    try {
      const drift = driftOf(services);
      if (host === undefined && stack === undefined) return { ...(await drift.report()) };
      if (host === undefined || stack === undefined) {
        throw new GateError("bad-input", "Give both host and stack, or neither.");
      }
      const row = await drift.stack(host, stack);
      if (!row)
        throw new GateError(
          "drift.not_found",
          "No desired-state source or runtime knows that stack.",
        );
      return { ...row };
    } catch (err) {
      if (isGateError(err)) throw refusalOf(err);
      throw err;
    }
  },
});
