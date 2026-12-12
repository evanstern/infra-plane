// Secret inventory on the wire (spec 057): names, folders, times, states. No schema here has a
// value field and every object is strict, so a value that reaches a parser is refused, not passed.
import { z } from "zod";

/** The state of a secret, worst first (spec 057). */
export const SECRET_STATES = [
  "overdue",
  "due",
  "unmanaged",
  "unknown",
  "no-rule",
  "fresh",
] as const;
export const secretStateSchema = z.enum(SECRET_STATES);
export type SecretState = z.infer<typeof secretStateSchema>;

/** A secret is `due` within this many days of its rotation rule. */
export const SECRET_DUE_DAYS = 14;
/** A secret name is shown truncated to this many characters. */
export const SECRET_NAME_DISPLAY_MAX = 40;

export const SECRET_FINDINGS = ["inline-value"] as const;
export const secretFindingSchema = z.enum(SECRET_FINDINGS);
export type SecretFinding = z.infer<typeof secretFindingSchema>;

export const SECRET_REF_VIA = ["env", "env-file", "compose-secret", "mount"] as const;

/** A name a stack uses to get a secret. Never the value. */
export const secretRefSchema = z
  .object({
    sourceId: z.string(),
    host: z.string(),
    stack: z.string(),
    unit: z.string().nullable(),
    name: z.string(),
    via: z.enum(SECRET_REF_VIA),
    inlineValue: z.boolean(),
  })
  .strict();
export type SecretRef = z.infer<typeof secretRefSchema>;

/** An entry in a secrets manager: name, folder, times. Never the value. */
export const secretMetaSchema = z
  .object({
    sourceId: z.string(),
    name: z.string(),
    folder: z.string().nullable(),
    createdAt: z.string().nullable(),
    revisedAt: z.string().nullable(),
  })
  .strict();
export type SecretMeta = z.infer<typeof secretMetaSchema>;

export const secretRuleSchema = z
  .object({
    match: z.string(),
    rotateEveryDays: z.number().int().positive(),
    runbook: z.string().nullable(),
  })
  .strict();
export type SecretRule = z.infer<typeof secretRuleSchema>;

export const SECRET_ISSUE_CODES = ["unreadable", "unsupported", "partial"] as const;
/** A problem a source reports while listing. The message carries no value. */
export const secretSourceIssueSchema = z
  .object({ code: z.enum(SECRET_ISSUE_CODES), message: z.string() })
  .strict();
export type SecretSourceIssue = z.infer<typeof secretSourceIssueSchema>;

export const secretRowSchema = z
  .object({
    key: z.string(),
    name: z.string(),
    entry: secretMetaSchema.nullable(),
    refs: z.array(secretRefSchema),
    ageDays: z.number().int().nullable(),
    rule: secretRuleSchema.nullable(),
    state: secretStateSchema,
    findings: z.array(secretFindingSchema),
  })
  .strict();
export type SecretRow = z.infer<typeof secretRowSchema>;

export const secretSourceStatusSchema = z
  .object({
    id: z.string(),
    kind: z.string(),
    reachable: z.boolean(),
    readAt: z.string().nullable(),
    error: z.string().nullable(),
  })
  .strict();
export type SecretSourceStatus = z.infer<typeof secretSourceStatusSchema>;

export const secretInventorySchema = z
  .object({
    rows: z.array(secretRowSchema),
    sources: z.array(secretSourceStatusSchema),
    readAt: z.string(),
  })
  .strict();
export type SecretInventory = z.infer<typeof secretInventorySchema>;
