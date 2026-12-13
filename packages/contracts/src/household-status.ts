// The household status page on the wire (spec 133, ADR-0126): the services a household member
// uses, each in one of four plain states, with a reason only when an operator wrote one. The view
// carries no host, address, VM id, check name or error text; the schema has no field for them.
import { z } from "zod";

/** The four words a household member sees. `unknown` means no checks, or checks gone silent. */
export const HOUSEHOLD_STATES = ["working", "slow", "not-working", "unknown"] as const;
export const householdStateSchema = z.enum(HOUSEHOLD_STATES);
export type HouseholdState = z.infer<typeof householdStateSchema>;

/** The words shown for each state; the page never shows colour alone. */
export const HOUSEHOLD_STATE_LABELS: Readonly<Record<HouseholdState, string>> = {
  working: "Working",
  slow: "Slow",
  "not-working": "Not working",
  unknown: "Unknown",
};

export const HOUSEHOLD_NOTE_MAX = 280;
export const HOUSEHOLD_NAME_MAX = 80;
export const HOUSEHOLD_DESCRIPTION_MAX = 200;

/** The `household` block of a catalog entry: whether the service is listed, and how it is named. */
export const householdBlockSchema = z.strictObject({
  show: z.boolean(),
  /** A friendly name; the catalog display name or the service name when absent. */
  name: z.string().trim().min(1).max(HOUSEHOLD_NAME_MAX).optional(),
  description: z.string().trim().min(1).max(HOUSEHOLD_DESCRIPTION_MAX).optional(),
});
export type HouseholdBlock = z.infer<typeof householdBlockSchema>;

const noteText = z
  .string()
  .trim()
  .min(1, "must not be empty")
  .max(HOUSEHOLD_NOTE_MAX, `must be at most ${HOUSEHOLD_NOTE_MAX} characters`)
  // biome-ignore lint/suspicious/noControlCharactersInRegex: refusing control characters is the point
  .refine((s) => !/[\u0000-\u001f]/.test(s), "must be a single line");

/** `PUT /api/services/:name/status-note` and the `set_status_note` operation (minus the name). */
export const statusNoteInputSchema = z.strictObject({
  text: noteText,
  /** When the note stops showing; null or absent: until an operator clears it. */
  expiresAt: z.iso.datetime({ offset: true }).nullable().optional(),
});
export type StatusNoteInput = z.infer<typeof statusNoteInputSchema>;

/** An operator's note on a service, as the service page shows it. */
export const statusNoteSchema = z.object({
  /** A catalog service name (the pattern of `catalogNameSchema`, kept here to avoid an import cycle). */
  service: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
  text: z.string(),
  expiresAt: z.string().nullable(),
  setBy: z.string(),
  setAt: z.string(),
  /** True once `expiresAt` has passed; an expired note is kept but never shown to the household. */
  expired: z.boolean(),
});
export type StatusNoteView = z.infer<typeof statusNoteSchema>;

/** `GET /api/services/:name/status-note`: the note, or null. */
export const statusNoteResponseSchema = z.object({ note: statusNoteSchema.nullable() });
export type StatusNoteResponse = z.infer<typeof statusNoteResponseSchema>;

/** `DELETE /api/services/:name/status-note`: the note that was cleared, or null when there was none. */
export const statusNoteClearedSchema = z.object({ cleared: statusNoteSchema.nullable() });
export type StatusNoteCleared = z.infer<typeof statusNoteClearedSchema>;

export const HOUSEHOLD_REASON_KINDS = ["note", "incident"] as const;
export const householdReasonSchema = z.strictObject({
  kind: z.enum(HOUSEHOLD_REASON_KINDS),
  text: z.string(),
});
export type HouseholdReason = z.infer<typeof householdReasonSchema>;

export const householdServiceSchema = z.strictObject({
  /** The catalog service name. */
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  state: householdStateSchema,
  reason: householdReasonSchema.nullable(),
  /** When the state began, when the checks say; null when they do not. */
  since: z.string().nullable(),
});
export type HouseholdService = z.infer<typeof householdServiceSchema>;

/** `GET /api/household/status`. */
export const householdStatusSchema = z.strictObject({
  services: z.array(householdServiceSchema),
  readAt: z.string(),
});
export type HouseholdStatusView = z.infer<typeof householdStatusSchema>;
