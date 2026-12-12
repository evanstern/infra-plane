// Host hygiene views on the wire (spec 048): the per-entity view and the report the API and the
// operations serve. They are built from the stored facts and carry the same strict facts schema,
// so no key body and no password hash can appear in them.
import { z } from "zod";
import { hostEntitySchema, hostErrorWordSchema, hostFactsSchema } from "./host-hygiene.js";

/** The hygiene state of a host, worst first (spec 048 D5). */
export const HYGIENE_STATES = ["security", "reboot", "updates", "current", "unknown"] as const;
export const hygieneStateSchema = z.enum(HYGIENE_STATES);
export type HygieneState = z.infer<typeof hygieneStateSchema>;

/** Facts older than this show as not collected (spec 048 D5). */
export const HYGIENE_STALE_DAYS = 3;
/** How many collections are kept for each target (spec 048 D4). */
export const HYGIENE_RETENTION = 30;

/** The latest collection attempt of a target, whether or not it worked. */
export const hygieneAttemptSchema = z
  .object({
    at: z.string(),
    /** null when the collection worked. */
    error: hostErrorWordSchema.nullable(),
  })
  .strict();
export type HygieneAttempt = z.infer<typeof hygieneAttemptSchema>;

/** One host: its state, and the facts of its latest good collection. */
export const hygieneEntityViewSchema = z
  .object({
    /** False when the deployment has no hygiene source; the rest is then empty. */
    configured: z.boolean(),
    entity: hostEntitySchema,
    /** The inventory name of the VM or node; null when the entity is not in the inventory. */
    name: z.string().nullable(),
    state: hygieneStateSchema,
    /** The facts of the latest good collection; null when there has been none. */
    facts: hostFactsSchema.nullable(),
    lastAttempt: hygieneAttemptSchema.nullable(),
    /**
     * True when the host has a patch account (spec 063), so "Plan security updates" can be offered.
     * Absent from a service that has no host-actions port; read as false.
     */
    patchable: z.boolean().optional(),
  })
  .strict();
export type HygieneEntityView = z.infer<typeof hygieneEntityViewSchema>;

/** One row of the report: a host with its state and the counts. */
export const hygieneRowSchema = z
  .object({
    entity: hostEntitySchema,
    name: z.string().nullable(),
    state: hygieneStateSchema,
    collectedAt: z.string().nullable(),
    updates: z
      .object({ pending: z.number().int(), security: z.number().int() })
      .strict()
      .nullable(),
    reboot: z.object({ required: z.boolean(), reason: z.string().nullable() }).strict().nullable(),
    accounts: z.number().int().nullable(),
    keys: z.number().int().nullable(),
    lastAttempt: hygieneAttemptSchema.nullable(),
    /** True when the host has a patch account (spec 063); absent reads as false. */
    patchable: z.boolean().optional(),
  })
  .strict();
export type HygieneRow = z.infer<typeof hygieneRowSchema>;

/** One SSH key (by fingerprint) and the hosts and accounts that hold it. */
export const hygieneKeyRowSchema = z
  .object({
    fingerprint: z.string(),
    type: z.string(),
    comment: z.string(),
    hostCount: z.number().int(),
    hosts: z.array(
      z
        .object({
          entity: hostEntitySchema,
          name: z.string().nullable(),
          accounts: z.array(z.string()),
        })
        .strict(),
    ),
  })
  .strict();
export type HygieneKeyRow = z.infer<typeof hygieneKeyRowSchema>;

/** The host section of the Hygiene report: a row per target, and the key table across hosts. */
export const hygieneReportSchema = z
  .object({
    configured: z.boolean(),
    rows: z.array(hygieneRowSchema),
    /** Sorted by host count, most hosts first. */
    keys: z.array(hygieneKeyRowSchema),
  })
  .strict();
export type HygieneReportView = z.infer<typeof hygieneReportSchema>;
