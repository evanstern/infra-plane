// Host hygiene on the wire (spec 048, ADR-0029): what a host reports about its patches, reboot
// flag, login accounts and authorized SSH keys. Runtime-neutral: nothing here names a transport.
// The schemas are strict and carry no field for a key body or a password hash, so neither can
// travel through a record, an API response or a log line built from these types.
import { z } from "zod";

/** Why a collection failed. Exactly one word per failure; adapters map every vendor error to it. */
export const HOST_ERROR_WORDS = [
  "unreachable",
  "unauthorized",
  "host-key-mismatch",
  "timeout",
  "unsupported",
] as const;
export const hostErrorWordSchema = z.enum(HOST_ERROR_WORDS);
export type HostErrorWord = z.infer<typeof hostErrorWordSchema>;

export const HOST_PACKAGE_MANAGERS = ["apt", "dnf", "unknown"] as const;
export const hostPackageManagerSchema = z.enum(HOST_PACKAGE_MANAGERS);
export type HostPackageManager = z.infer<typeof hostPackageManagerSchema>;

/** The parts of the facts that can be reported as not readable. */
export const HOST_FACT_PARTS = [
  "os",
  "updates",
  "reboot",
  "accounts",
  "passwords",
  "keys",
] as const;
export const hostFactPartSchema = z.enum(HOST_FACT_PARTS);
export type HostFactPart = z.infer<typeof hostFactPartSchema>;

/** At most this many pending updates are listed by name; the counts are always complete. */
export const MAX_HOST_UPDATES = 200;

/** `vm:<vmid>` or `node:<name>`: the inventory entity a host is placed on. */
export const HOST_ENTITY_PATTERN = /^(vm:[1-9][0-9]*|node:[A-Za-z0-9][A-Za-z0-9_.-]*)$/;
export const hostEntitySchema = z
  .string()
  .regex(HOST_ENTITY_PATTERN, "must be vm:<vmid> or node:<name>");

/** An OpenSSH SHA-256 fingerprint: `SHA256:` and 43 base64 characters without padding. */
export const SSH_FINGERPRINT_PATTERN = /^SHA256:[A-Za-z0-9+/]{43}$/;

export const hostUpdateSchema = z
  .object({
    name: z.string(),
    version: z.string(),
    security: z.boolean(),
  })
  .strict();
export type HostUpdate = z.infer<typeof hostUpdateSchema>;

export const hostAccountSchema = z
  .object({
    name: z.string(),
    uid: z.number().int().nonnegative(),
    shell: z.string(),
    /** Whether a password is set; null when the shadow file could not be read. Never the hash. */
    passwordSet: z.boolean().nullable(),
  })
  .strict();
export type HostAccount = z.infer<typeof hostAccountSchema>;

export const hostKeySchema = z
  .object({
    fingerprint: z.string().regex(SSH_FINGERPRINT_PATTERN),
    type: z.string(),
    comment: z.string(),
    /** The accounts on this host whose authorized_keys hold the key. */
    accounts: z.array(z.string()).min(1),
  })
  .strict();
export type HostKey = z.infer<typeof hostKeySchema>;

export const hostUnreadableSchema = z
  .object({
    part: hostFactPartSchema,
    /** One sentence, no secrets. */
    reason: z.string(),
  })
  .strict();
export type HostUnreadable = z.infer<typeof hostUnreadableSchema>;

export const hostFactsSchema = z
  .object({
    entity: hostEntitySchema,
    /** ISO time of the collection. */
    collectedAt: z.string(),
    os: z
      .object({
        family: z.string(),
        version: z.string().nullable(),
        name: z.string().nullable(),
      })
      .strict()
      .nullable(),
    packageManager: hostPackageManagerSchema,
    updates: z
      .object({
        pending: z.number().int().nonnegative(),
        security: z.number().int().nonnegative(),
        /** Security updates first, then by name; at most `MAX_HOST_UPDATES`. */
        items: z.array(hostUpdateSchema).max(MAX_HOST_UPDATES),
        truncated: z.boolean(),
      })
      .strict()
      .nullable(),
    reboot: z
      .object({
        required: z.boolean(),
        reason: z.string().nullable(),
      })
      .strict()
      .nullable(),
    accounts: z.array(hostAccountSchema).nullable(),
    keys: z.array(hostKeySchema).nullable(),
    /** Every part that is null above, or only partly filled, says why here. */
    unreadable: z.array(hostUnreadableSchema),
  })
  .strict();
export type HostFacts = z.infer<typeof hostFactsSchema>;

// ---- Patching (spec 063, ADR-0042) ------------------------------------------------------------

/** What a patch upgrades: every pending package, or the ones from a security origin. */
export const HOST_PATCH_SCOPES = ["all", "security"] as const;
export const hostPatchScopeSchema = z.enum(HOST_PATCH_SCOPES);
export type HostPatchScope = z.infer<typeof hostPatchScopeSchema>;

/** At most this many output lines of a patch run are kept, each cut to `MAX_PATCH_LINE_LENGTH`. */
export const MAX_PATCH_OUTPUT_LINES = 40;
export const MAX_PATCH_LINE_LENGTH = 300;

/** One package a patch changed. `from` is null for a package the patch newly installed. */
export const hostPatchedPackageSchema = z
  .object({
    name: z.string(),
    from: z.string().nullable(),
    to: z.string(),
  })
  .strict();
export type HostPatchedPackage = z.infer<typeof hostPatchedPackageSchema>;

/**
 * What a patch run answers. `outcome` is "failed" when the package manager failed (its exit status
 * is not 0), which can still have changed some packages. At most `MAX_HOST_UPDATES` changed packages
 * are listed; `changedCount` is the whole count.
 */
export const hostPatchResultSchema = z
  .object({
    outcome: z.enum(["succeeded", "failed"]),
    scope: hostPatchScopeSchema,
    packageManager: hostPackageManagerSchema,
    exitStatus: z.number().int(),
    changed: z.array(hostPatchedPackageSchema).max(MAX_HOST_UPDATES),
    changedCount: z.number().int().nonnegative(),
    rebootRequired: z.boolean(),
    /** The last lines of the package manager's own output, bounded and redacted. */
    output: z.array(z.string().max(MAX_PATCH_LINE_LENGTH)).max(MAX_PATCH_OUTPUT_LINES),
  })
  .strict();
export type HostPatchResult = z.infer<typeof hostPatchResultSchema>;
