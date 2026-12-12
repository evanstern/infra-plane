// The read-only secret inventory operation (spec 057, ADR-0022): list_secrets serves the same
// bodies as GET /api/secrets. It returns names, folders, ages, rules and states, and nothing that
// could be a value: no operation reads one, so a request for a value has nothing to answer from
// and is refused (SPEC 9.2). It needs the secrets service, which exists when a secret source is
// configured, so otherwise it is left out of every tool set (ADR-0022 point 4).
import { z } from "zod";
import { GateError, isGateError } from "../../domain/plan.js";
import { defineOperation } from "./registry.js";
import { type OperationServices, refusalOf } from "./types.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;
const REQUIRES = { port: "secrets", feature: "sources" } as const;

const secretsOf = (services: OperationServices) => {
  if (!services.secrets) throw new GateError("unsupported", "No secret source is configured.");
  return services.secrets;
};

export const listSecrets = defineOperation({
  id: "list_secrets",
  description:
    "Lists the secrets the estate uses, by name only: where each is referenced (stacks and units), " +
    "its entry in the secrets manager (folder, created and revised times), its age in days, its " +
    "rotation rule and runbook, and its state (overdue, due, unmanaged, unknown, no-rule, fresh), " +
    "worst first, with findings (inline-value: a value written in a compose file) and every source " +
    "with its last read. With entity (a stack as host/stack, or a catalog service name) it lists " +
    "that entity's secrets. It can never return a secret's value: nothing reads one.",
  input: z.object({
    entity: z
      .string()
      .min(1)
      .optional()
      .describe("A stack (host/stack) or a catalog service name; omit for every secret."),
  }),
  effect: "read",
  requires: REQUIRES,
  hints: READ_ONLY,
  audit: { target: (a) => (a.entity !== undefined ? { entity: a.entity } : null) },
  run: async ({ services }, { entity }) => {
    try {
      const secrets = secretsOf(services);
      return {
        ...(entity === undefined ? await secrets.inventory() : await secrets.forEntity(entity)),
      };
    } catch (err) {
      if (isGateError(err)) throw refusalOf(err);
      throw err;
    }
  },
});
