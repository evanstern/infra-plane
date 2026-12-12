// Service-catalog operations (spec 046, ADR-0022, ADR-0028): list_services, get_service and
// get_coverage read; update_service is a `record` write, operator only. They need a configured
// catalog (`requires`), so with none they are left out of every tool set (ADR-0022 point 4).
// update_service is deliberately absent from the agent tool set (OPERATOR_ONLY_OPERATIONS): an
// agent key never offers it, and the catalog service refuses a non-operator actor regardless.

import { catalogNameSchema, catalogPutRequestSchema } from "@infra-plane/contracts";
import { z } from "zod";
import { GateError, isGateError } from "../../domain/plan.js";
import { filterServices } from "../authz/filters.js";
import { toCatalogRecord } from "../catalog-record.js";
import { defineOperation } from "./registry.js";
import { type OperationServices, refusalOf } from "./types.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;
const CONFIGURED = { port: "catalog", feature: "configured" } as const;
const WRITABLE = { port: "catalog", feature: "write" } as const;

const catalogOf = (services: OperationServices) => {
  if (!services.catalog)
    throw new GateError("catalog.read_only", "No service catalog is configured.");
  return services.catalog;
};

const gated = async <T>(fn: () => Promise<T> | T): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (isGateError(err)) throw refusalOf(err);
    throw err;
  }
};

export const listServices = defineOperation({
  id: "list_services",
  description:
    "Lists the services in the service catalog: purpose, placement, docs, backup expectation and " +
    "version of each, plus entries that could not be read and why. `readAt` is the last good " +
    "read; `unreachable` says why a newer read failed (the list is then the last good one).",
  input: z.object({}),
  effect: "read",
  requires: CONFIGURED,
  hints: READ_ONLY,
  scopeFilter: async (r, allow) => ({
    ...r,
    entries: await filterServices(r.entries as readonly { name: string }[], allow),
  }),
  run: ({ services }) =>
    gated(async () => {
      const s = await catalogOf(services).list();
      return {
        entries: s.entries.map(toCatalogRecord),
        unreadable: s.unreadable.map((u) => ({ ...u })),
        readAt: s.readAt === null ? null : s.readAt.toISOString(),
        unreachable: s.unreachable,
      };
    }),
});

export const getService = defineOperation({
  id: "get_service",
  description: "Reads one service from the service catalog by name.",
  input: z.object({ name: catalogNameSchema.describe("The service name, for example shop.") }),
  effect: "read",
  requires: CONFIGURED,
  hints: READ_ONLY,
  audit: { target: (a) => ({ service: a.name }) },
  run: ({ services }, { name }) =>
    gated(async () => {
      const entry = await catalogOf(services).get(name);
      if (!entry) throw new GateError("catalog.not_found", "That service is not in the catalog.");
      return { ...toCatalogRecord(entry) };
    }),
});

export const getCoverage = defineOperation({
  id: "get_coverage",
  description:
    "Reads the coverage matrix: one row per catalogued service, one cell per column (Monitored, " +
    "Backed up, Restore-tested, Documented, Image-pinned, Log-capped) that has a source " +
    "configured. A cell is covered, a gap or not applicable, or carries its source's own state. " +
    "Rows with the most gaps come first.",
  input: z.object({}),
  effect: "read",
  requires: CONFIGURED,
  hints: READ_ONLY,
  run: ({ services }) =>
    gated(async () => {
      catalogOf(services);
      if (!services.coverage) return { columns: [], rows: [], sources: [] };
      return { ...(await services.coverage.get()) };
    }),
});

export const updateService = defineOperation({
  id: "update_service",
  description:
    "Creates or updates one service in the service catalog (a record write; the operator " +
    "confirms it). Send every field; `expectedVersion` is the version that was read, or null " +
    "to create. Refused when the version is stale (catalog.conflict).",
  input: catalogPutRequestSchema.extend({ name: catalogNameSchema }),
  effect: "record",
  requires: WRITABLE,
  hints: { readOnly: false, destructive: false, idempotent: false },
  audit: { target: (a) => ({ service: a.name }) },
  run: ({ services, actor }, { name, expectedVersion, ...fields }) =>
    gated(async () => ({
      ...toCatalogRecord(
        await catalogOf(services).put(actor, { name, ...fields }, expectedVersion),
      ),
    })),
});
