// Dependency operations (spec 055, ADR-0022): get_dependencies and get_blast_radius, both reads.
// They need the dependency service (`requires`), which exists whenever the hypervisor does. A bad
// or unknown entity is a refusal carrying its registry code, as on the HTTP routes.
import {
  blastRadiusSchema,
  dependenciesResponseSchema,
  planActionSchema,
} from "@infra-plane/contracts";
import { z } from "zod";
import { GateError, isGateError } from "../../domain/plan.js";
import { defineOperation } from "./registry.js";
import { type OperationServices, refusalOf } from "./types.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;
const OFFERED = { port: "dependencies", feature: "graph" } as const;

const dependenciesOf = (services: OperationServices) => {
  if (!services.dependencies) {
    throw new GateError("dependencies.not_found", "The dependency map is not available.");
  }
  return services.dependencies;
};

const gated = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (isGateError(err)) throw refusalOf(err);
    throw err;
  }
};

const entityInput = z
  .string()
  .min(1)
  .describe(
    "An entity key: vm:<vmid>, node:<name>, host:<name>, stack:<host>/<stack>, workload:<host>/<id> or service:<name>.",
  );

export const getDependencies = defineOperation({
  id: "get_dependencies",
  description:
    "Reads what an entity needs and what needs it: the runtime host a VM carries, the stacks " +
    "that share a volume or a network, the services placed on a stack and the links an operator " +
    "declared between services. Each edge says whether it was discovered or declared. `missing` " +
    "names a source that could not be read, so the answer may be incomplete.",
  input: z.object({ entity: entityInput }),
  output: dependenciesResponseSchema,
  effect: "read",
  requires: OFFERED,
  hints: READ_ONLY,
  audit: { target: (a) => ({ entity: a.entity }) },
  evidence: { target: (a) => `dependencies of ${a.entity}` },
  run: ({ services }, { entity }) => gated(() => dependenciesOf(services).dependencies(entity)),
});

export const getBlastRadius = defineOperation({
  id: "get_blast_radius",
  description:
    "Reads what an action on an entity would take with it: every entity that needs it, directly " +
    "or through another, with the relation it was reached by, the hop count and a sentence on what " +
    "happens to it, then how many entities are not touched. Without `action` the entity is taken " +
    "as gone (unavailable). `complete` is false when a source could not be read; `missing` says which.",
  input: z.object({
    entity: entityInput,
    // A patch takes nothing with it (a reboot it needs is its own plan), so there is nothing to ask.
    action: planActionSchema
      .exclude(["host.patch"])
      .optional()
      .describe("A plan action, for example vm.reboot."),
  }),
  output: blastRadiusSchema,
  effect: "read",
  requires: OFFERED,
  hints: READ_ONLY,
  audit: { target: (a) => ({ entity: a.entity }) },
  evidence: { target: (a) => `blast radius of ${a.entity}` },
  run: ({ services }, { entity, action }) =>
    gated(() => dependenciesOf(services).blastRadius(entity, action)),
});
