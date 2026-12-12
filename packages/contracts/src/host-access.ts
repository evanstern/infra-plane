// Host access on the wire (spec 064, ADR-0043): how infra-plane logs in to each host, edited in the
// app and layered over the hygiene hosts file. A key is only ever named, never held: `keyRef`
// says which environment variable (or, later, which secret-source entry) carries the private key,
// and nothing here has a field that could hold a key value. The known-hosts lines are public.
import { z } from "zod";
import { HOST_ENTITY_PATTERN, hostErrorWordSchema } from "./host-hygiene.js";

/**
 * Where a key is named from. Only "env" exists today. To add a kind (a secret-source adapter,
 * for example): append it here, teach `createHostAccessService`'s key reader in packages/core
 * (`HostKeyReader`) and the wiring in apps/server/src/host-wiring.ts to resolve it, and add the
 * tests that prove no value leaves the resolver. The record and wire schemas need no other change.
 */
export const HOST_KEY_REF_KINDS = ["env"] as const;
export const hostKeyRefKindSchema = z.enum(HOST_KEY_REF_KINDS);
export type HostKeyRefKind = z.infer<typeof hostKeyRefKindSchema>;

/** The name of an environment variable that holds a key: upper case, digits and underscores. */
export const HOST_KEY_NAME_PATTERN = /^[A-Z_][A-Z0-9_]*$/;
export const hostKeyNameSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(HOST_KEY_NAME_PATTERN, "must look like an environment variable name, for example IP_KEY");

/** A reference to a key, as the app writes it. */
export const hostKeyRefSchema = z
  .object({ kind: hostKeyRefKindSchema, name: hostKeyNameSchema })
  .strict();
export type HostKeyRef = z.infer<typeof hostKeyRefSchema>;

/** A reference as a view shows it: a name taken from the hosts file may be lower case. */
export const hostKeyRefViewSchema = z
  .object({ kind: hostKeyRefKindSchema, name: z.string().min(1) })
  .strict();
export type HostKeyRefView = z.infer<typeof hostKeyRefViewSchema>;

/**
 * One OpenSSH known_hosts line: `<hosts> <key type> <base64 key> [comment]`. Loose on purpose:
 * any key type is accepted (ssh-ed25519, ecdsa-sha2-*, sk-*, ssh-rsa, and kinds not yet invented),
 * and the key body is checked only for base64 characters. Markers (`@cert-authority`, `@revoked`)
 * and control characters are refused: the adapter does not honour them.
 */
export const KNOWN_HOSTS_LINE_PATTERN =
  /^[^\s@#][^\s]*[ \t]+[a-z][a-z0-9@._-]*[ \t]+[A-Za-z0-9+/]{16,}={0,2}(?:[ \t]+.*)?$/;
export const MAX_KNOWN_HOSTS_LINES = 20;
export const knownHostsLineSchema = z
  .string()
  .max(2048, "must be at most 2048 characters")
  // biome-ignore lint/suspicious/noControlCharactersInRegex: refusing control characters is the point
  .refine((s) => !/[\u0000-\u001f]/.test(s), "must be a single line")
  .refine((s) => KNOWN_HOSTS_LINE_PATTERN.test(s), "must be an OpenSSH known_hosts line");

const userSchema = z
  .string()
  .min(1, "must not be empty")
  .max(64)
  .regex(/^[A-Za-z_][A-Za-z0-9_.-]*$/, "must be a login name");
const addressSchema = z
  .string()
  .min(1, "must not be empty")
  .max(253)
  .regex(/^[A-Za-z0-9][A-Za-z0-9.:_-]*$/, "must be a host name or an address");
const portSchema = z.number().int().min(1).max(65535);

/**
 * The fields an app record may set. Every one is optional: for a host the file defines, the app
 * overrides only the fields it names; for a new host the effective result must be complete
 * (address, a hygiene user and key, at least one known-hosts line or the file's path).
 */
export const hostAccessFieldsSchema = z
  .object({
    address: addressSchema.optional(),
    port: portSchema.optional(),
    hygiene: z
      .object({
        user: userSchema.optional(),
        keyRef: hostKeyRefSchema.optional(),
        sudo: z.boolean().optional(),
      })
      .strict()
      .optional(),
    patch: z
      .object({ user: userSchema.optional(), keyRef: hostKeyRefSchema.optional() })
      .strict()
      .optional(),
    /** The drill account (spec 082): an unprivileged user that owns the drill base folder. */
    drill: z
      .object({ user: userSchema.optional(), keyRef: hostKeyRefSchema.optional() })
      .strict()
      .optional(),
    /** The runbook account (spec 119): the user a runbook's host command runs as. */
    runbook: z
      .object({ user: userSchema.optional(), keyRef: hostKeyRefSchema.optional() })
      .strict()
      .optional(),
    knownHosts: z.array(knownHostsLineSchema).max(MAX_KNOWN_HOSTS_LINES).optional(),
    enabled: z.boolean().optional(),
  })
  .strict();
export type HostAccessFields = z.infer<typeof hostAccessFieldsSchema>;

/** `PUT /api/host-access/:entity`: the fields, and the version the editor saw (null = create). */
export const hostAccessPutRequestSchema = hostAccessFieldsSchema.extend({
  expectedVersion: z.number().int().min(1).nullable(),
});
export type HostAccessPutRequest = z.infer<typeof hostAccessPutRequestSchema>;

/** The body of disable, enable and reset: an optional version to check. */
export const hostAccessVersionRequestSchema = z
  .object({ expectedVersion: z.number().int().min(1).nullable().optional() })
  .strict();
export type HostAccessVersionRequest = z.infer<typeof hostAccessVersionRequestSchema>;

export const HOST_ACCESS_SOURCES = ["file", "app"] as const;
export const hostAccessSourceSchema = z.enum(HOST_ACCESS_SOURCES);
export type HostAccessSource = z.infer<typeof hostAccessSourceSchema>;

/** Where each effective field comes from; null when the field is not set at all. */
export const hostAccessSourcesSchema = z
  .object({
    address: hostAccessSourceSchema.nullable(),
    port: hostAccessSourceSchema.nullable(),
    hygieneUser: hostAccessSourceSchema.nullable(),
    hygieneKey: hostAccessSourceSchema.nullable(),
    hygieneSudo: hostAccessSourceSchema.nullable(),
    patchUser: hostAccessSourceSchema.nullable(),
    patchKey: hostAccessSourceSchema.nullable(),
    drillUser: hostAccessSourceSchema.nullable(),
    drillKey: hostAccessSourceSchema.nullable(),
    runbookUser: hostAccessSourceSchema.nullable(),
    runbookKey: hostAccessSourceSchema.nullable(),
    knownHosts: hostAccessSourceSchema.nullable(),
    enabled: hostAccessSourceSchema.nullable(),
  })
  .strict();
export type HostAccessSources = z.infer<typeof hostAccessSourcesSchema>;

/** `ok`, `disabled`, `host-key-unknown`, or `key-not-available:<NAME>`. */
export const HOST_ACCESS_STATUS_PATTERN = /^(ok|disabled|host-key-unknown|key-not-available:.+)$/;
export const hostAccessStatusSchema = z
  .string()
  .regex(HOST_ACCESS_STATUS_PATTERN, "must be a host access status");

export const hostAccessViewSchema = z
  .object({
    entity: z.string().regex(HOST_ENTITY_PATTERN),
    /** Where the host is defined: the hosts file, or only in the app. */
    origin: hostAccessSourceSchema,
    /** The app record's version; null when the app holds no record for the host. */
    version: z.number().int().min(1).nullable(),
    address: z.string().nullable(),
    port: portSchema,
    hygiene: z
      .object({
        user: z.string().nullable(),
        keyRef: hostKeyRefViewSchema.nullable(),
        sudo: z.boolean(),
      })
      .strict(),
    /** The patch account; null means "no patching". */
    patch: z
      .object({ user: z.string().nullable(), keyRef: hostKeyRefViewSchema.nullable() })
      .strict()
      .nullable(),
    /** The drill account (spec 082); null means "no archive drills on this host". */
    drill: z
      .object({ user: z.string().nullable(), keyRef: hostKeyRefViewSchema.nullable() })
      .strict()
      .nullable(),
    /** The runbook account (spec 119); null means "no host commands on this host". */
    runbook: z
      .object({ user: z.string().nullable(), keyRef: hostKeyRefViewSchema.nullable() })
      .strict()
      .nullable(),
    /** The known-hosts lines held by the app (public keys). */
    knownHosts: z.array(z.string()),
    /** The known-hosts file path from the hosts file, used when the app holds no lines. */
    knownHostsPath: z.string().nullable(),
    enabled: z.boolean(),
    sources: hostAccessSourcesSchema,
    status: hostAccessStatusSchema,
    /** The fields the app record sets: what "reset" would drop. Empty when there is no record. */
    overrides: hostAccessFieldsSchema,
  })
  .strict();
export type HostAccessView = z.infer<typeof hostAccessViewSchema>;

export const hostAccessListSchema = z
  .object({
    /**
     * Why host access reads as it does: `ssh` (editable), `fake` (the demo: read-only, with a
     * note) or `none` (no hygiene configured: read-only, empty).
     */
    mode: z.enum(["ssh", "fake", "none"]),
    /** True under IP_HYGIENE=fake or without hygiene: the settings are shown, and writes are refused. */
    readOnly: z.boolean(),
    note: z.string().nullable(),
    hosts: z.array(hostAccessViewSchema),
  })
  .strict();
export type HostAccessList = z.infer<typeof hostAccessListSchema>;

/** `DELETE /api/host-access/:entity`: what the reset dropped, and the host as it is now. */
export const hostAccessResetResultSchema = z
  .object({
    entity: z.string().regex(HOST_ENTITY_PATTERN),
    removed: hostAccessFieldsSchema,
    /** Null when the host is gone (an app-only host); the file's values otherwise. */
    host: hostAccessViewSchema.nullable(),
  })
  .strict();
export type HostAccessResetResult = z.infer<typeof hostAccessResetResultSchema>;

/** The result of `POST /api/host-access/:entity/test`: one read-only collection, not stored. */
export const hostAccessTestResultSchema = z
  .object({
    entity: z.string().regex(HOST_ENTITY_PATTERN),
    /** `ok`, `disabled`, or the adapter's error word. */
    result: z.union([z.literal("ok"), z.literal("disabled"), hostErrorWordSchema]),
    /** The adapter's own safe sentence for a failure; null on success. */
    detail: z.string().nullable(),
    at: z.string(),
  })
  .strict();
export type HostAccessTestResult = z.infer<typeof hostAccessTestResultSchema>;
