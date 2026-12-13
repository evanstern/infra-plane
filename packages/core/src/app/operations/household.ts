// Household status note operations (spec 133, ADR-0126): `set_status_note` and `clear_status_note`
// write the short line the household status page shows for a service. Both are `record` writes an
// operator makes, stay out of every agent set (OPERATOR_ONLY_OPERATIONS) and are audited as
// changes. The note is the operator's own words; the household page shows it and nothing else
// internal. There is deliberately no read operation: an agent has no need of this page.
import { catalogNameSchema, statusNoteInputSchema } from "@infra-plane/contracts";
import { z } from "zod";
import { GateError, isGateError } from "../../domain/plan.js";
import { defineOperation } from "./registry.js";
import { type OperationServices, refusalOf } from "./types.js";

const CONFIGURED = { port: "statusNotes", feature: "configured" } as const;
const service = catalogNameSchema.describe("The catalog service name, for example shop.");

const notesOf = (services: OperationServices) => {
  if (!services.statusNotes) throw new GateError("unsupported", "Status notes are not available.");
  return services.statusNotes;
};

const gated = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (isGateError(err)) throw refusalOf(err);
    throw err;
  }
};

export const setStatusNote = defineOperation({
  id: "set_status_note",
  description:
    "Sets the short note the household status page shows for a service, for example 'Back after " +
    "the update tonight' (a record write; the operator confirms it). Plain words, up to 280 " +
    "characters; `expiresAt` is an ISO time after which the note stops showing. Replaces any " +
    "note already on the service. Never put a host, address or error text in it.",
  input: statusNoteInputSchema.extend({ service }),
  effect: "record",
  requires: CONFIGURED,
  hints: { readOnly: false, destructive: false, idempotent: true },
  audit: { target: (a) => ({ service: a.service }) },
  run: ({ services, actor }, { service: name, ...input }) =>
    gated(async () => ({ ...(await notesOf(services).set(actor, name, input)) })),
});

export const clearStatusNote = defineOperation({
  id: "clear_status_note",
  description:
    "Clears the note on a service so the household status page stops showing it (a record " +
    "write; the operator confirms it). Returns the note that was there, or null.",
  input: z.object({ service }),
  effect: "record",
  requires: CONFIGURED,
  hints: { readOnly: false, destructive: false, idempotent: true },
  audit: { target: (a) => ({ service: a.service }) },
  run: ({ services, actor }, { service: name }) =>
    gated(async () => ({ cleared: await notesOf(services).clear(actor, name) })),
});
