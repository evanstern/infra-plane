// Read-only host hygiene operations (spec 048 D7, ADR-0022): get_host_hygiene (one entity) and
// list_host_hygiene (the report rows and the key table across hosts). They serve the same bodies as
// GET /api/hygiene/:entity and GET /api/hygiene, and exist only when hygiene is configured, so
// otherwise they are left out of every tool set (ADR-0022 point 4). There are no writes.
import { hostEntitySchema } from "@infra-plane/contracts";
import { z } from "zod";
import { GateError, isGateError } from "../../domain/plan.js";
import { defineOperation } from "./registry.js";
import { type OperationServices, refusalOf } from "./types.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;
const REQUIRES = { port: "hygiene", feature: "hosts" } as const;

const hygieneOf = (services: OperationServices) => {
  if (!services.hygiene)
    throw new GateError("unsupported", "No host hygiene source is configured.");
  return services.hygiene;
};

const gated = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (isGateError(err)) throw refusalOf(err);
    throw err;
  }
};

export const getHostHygiene = defineOperation({
  id: "get_host_hygiene",
  description:
    "Reads the hygiene of one host (a VM or a node): its state (security updates, reboot " +
    "required, updates pending, up to date, or not collected), pending updates with names and " +
    "versions, the reboot flag, login accounts and authorized SSH keys by fingerprint, and what " +
    "could not be read. Key bodies and password hashes are never included.",
  input: z.object({
    entity: hostEntitySchema.describe(
      "The host entity: vm:<vmid> or node:<name>, for example vm:9002.",
    ),
  }),
  effect: "read",
  requires: REQUIRES,
  hints: READ_ONLY,
  audit: { target: (a) => ({ entity: a.entity }) },
  run: ({ services }, { entity }) =>
    gated(async () => ({ ...(await hygieneOf(services).entity(entity)) })),
});

export const listHostHygiene = defineOperation({
  id: "list_host_hygiene",
  description:
    "Lists the hygiene of every host: one row each with its state, pending and security update " +
    "counts, reboot flag, account and key counts and when it was last collected (worst first), " +
    "and the key table across hosts: each SSH key by fingerprint with the hosts and accounts " +
    "that hold it, most hosts first.",
  input: z.object({}),
  effect: "read",
  requires: REQUIRES,
  hints: READ_ONLY,
  run: ({ services }) => gated(async () => ({ ...(await hygieneOf(services).report()) })),
});
