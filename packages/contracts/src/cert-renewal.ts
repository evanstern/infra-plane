// Certificate renewal on the wire (spec 111, ADR-0094): the plan action `cert.renew`, its target and
// fingerprint, the renewal entries an operator declares in a file, and what a renewal run returns.
// A renewal entry names which expiry item it covers, which host-access entity and account run the
// commands, the renew argv, an optional reload argv and a time budget. Argv lists are run without a
// shell; nothing here holds a credential.
import { z } from "zod";
import { HOST_ENTITY_PATTERN } from "./host-hygiene.js";

/** The plan action of a certificate renewal; it appears last in PLAN_ACTIONS. */
export const CERT_RENEW_ACTIONS = ["cert.renew"] as const;
export const isCertRenewPlanAction = (action: string): boolean =>
  (CERT_RENEW_ACTIONS as readonly string[]).includes(action);

/** Characters kept of a step's output (spec 111 R1). */
export const CERT_RENEWAL_OUTPUT_TAIL_MAX = 2_048;
export const CERT_RENEWAL_TIMEOUT_DEFAULT_SEC = 120;
export const CERT_RENEWAL_TIMEOUT_MAX_SEC = 600;
/** Longest argv list, and longest single argument, an entry may hold. */
export const CERT_RENEWAL_ARGV_MAX_ITEMS = 32;
export const CERT_RENEWAL_ARG_MAX_CHARS = 1_000;

const argvSchema = z
  .array(z.string().min(1).max(CERT_RENEWAL_ARG_MAX_CHARS))
  .min(1)
  .max(CERT_RENEWAL_ARGV_MAX_ITEMS)
  .refine((a) => a.every((s) => !s.includes("\0")), "an argument cannot contain a NUL byte");

/** The accounts a renewal may run as: the host's runbook account (spec 119). */
export const CERT_RENEWAL_ACCOUNTS = ["runbook"] as const;

/** One renewal entry of `IP_CERT_RENEWAL_FILE`. */
export const certRenewalEntrySchema = z
  .object({
    id: z
      .string()
      .min(1)
      .max(64)
      .regex(/^[a-z0-9][a-z0-9._-]*$/, "id is lowercase letters, digits, dot, dash or underscore"),
    /** The expiry item id (as the expiry report lists it) this entry renews. */
    item: z.string().min(1).max(300),
    /** A host-access entity: `vm:<vmid>` or `node:<name>`. */
    host: z.string().regex(HOST_ENTITY_PATTERN, "host must be vm:<vmid> or node:<name>"),
    account: z.enum(CERT_RENEWAL_ACCOUNTS),
    renew: argvSchema,
    reload: argvSchema.optional(),
    timeoutSec: z.number().int().min(1).max(CERT_RENEWAL_TIMEOUT_MAX_SEC).optional(),
  })
  .strict();
export type CertRenewalEntry = z.infer<typeof certRenewalEntrySchema>;

export const certRenewalFileSchema = z
  .object({ entries: z.array(certRenewalEntrySchema).max(200) })
  .strict()
  .superRefine((file, ctx) => {
    const ids = new Set<string>();
    const items = new Set<string>();
    file.entries.forEach((e, n) => {
      if (ids.has(e.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["entries", n, "id"],
          message: `duplicate id ${e.id}`,
        });
      }
      ids.add(e.id);
      if (items.has(e.item)) {
        ctx.addIssue({
          code: "custom",
          path: ["entries", n, "item"],
          message: `two entries renew the item ${e.item}`,
        });
      }
      items.add(e.item);
    });
  });
export type CertRenewalFile = z.infer<typeof certRenewalFileSchema>;

/** A renewal entry as `list_cert_renewals` and the expiry report show it. */
export const certRenewalTargetViewSchema = z.object({
  id: z.string(),
  item: z.string(),
  host: z.string(),
  account: z.string(),
  renew: z.string(),
  reload: z.string().nullable(),
  timeoutSec: z.number().int(),
  /** The adapter kind: `command` or `fake`. */
  kind: z.string(),
});
export type CertRenewalTargetView = z.infer<typeof certRenewalTargetViewSchema>;

export const certRenewalListViewSchema = z.object({
  configured: z.boolean(),
  renewals: z.array(certRenewalTargetViewSchema),
});
export type CertRenewalListView = z.infer<typeof certRenewalListViewSchema>;

/** What one step of a renewal returned: its exit code and the redacted tail of its output. */
export const certRenewalStepSchema = z
  .object({
    name: z.enum(["renew", "reload"]),
    exitCode: z.number().int(),
    outputTail: z.string().max(CERT_RENEWAL_OUTPUT_TAIL_MAX),
  })
  .strict();
export type CertRenewalStep = z.infer<typeof certRenewalStepSchema>;

export const certRenewalResultSchema = z.object({ steps: z.array(certRenewalStepSchema) }).strict();
export type CertRenewalResult = z.infer<typeof certRenewalResultSchema>;

/** `params` of a `cert.renew` plan: the expiry item to renew. */
export const certRenewParamsSchema = z.object({ item: z.string().min(1).max(300) }).strict();
export type CertRenewParams = z.infer<typeof certRenewParamsSchema>;

/**
 * The plan target of `cert.renew`: the renewal entry, the expiry item it covers, the host entity and
 * account. `name` is the certificate's subject; `vmid` is the VM id for `vm:` hosts, else null.
 */
export const certRenewalPlanTargetSchema = z.object({
  kind: z.literal("cert-renewal"),
  renewalId: z.string(),
  item: z.string(),
  entity: z.string(),
  account: z.string(),
  name: z.string(),
  vmid: z.number().int().nullable(),
});
export type CertRenewalPlanTarget = z.infer<typeof certRenewalPlanTargetSchema>;

/**
 * The fingerprint of a `cert.renew` plan: the item's not-after at plan time, a hash of the renew and
 * reload argv lists, the timeout, the account and the per-target counter. Drift on any refuses apply.
 */
export const certRenewalFingerprintSchema = z.object({
  notAfter: z.string(),
  commandsSha256: z.string(),
  timeoutSec: z.number(),
  account: z.string(),
  targetCounter: z.number(),
});
export type CertRenewalFingerprint = z.infer<typeof certRenewalFingerprintSchema>;
