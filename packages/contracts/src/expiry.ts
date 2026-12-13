// Expiry watch on the wire (spec 065, ADR-0044): the `IP_EXPIRY_FILE` schema, the served report,
// and the window overrides. Runtime-neutral: nothing here names a vendor beyond the adapter kind
// strings. A secret is only ever named (`apiKeyEnv`), never held.
import { z } from "zod";
import { durationSchema } from "./alerts.js";
import { entityKeySchema } from "./timeline.js";

export const EXPIRY_KINDS = ["certificate", "domain", "vpn-key"] as const;
export const expiryKindSchema = z.enum(EXPIRY_KINDS);
export type ExpiryKind = z.infer<typeof expiryKindSchema>;

/** The Expiry state family (design system). */
export const EXPIRY_STATES = ["valid", "expiring", "expired"] as const;
export const expiryStateSchema = z.enum(EXPIRY_STATES);
export type ExpiryState = z.infer<typeof expiryStateSchema>;

/** A tunnel uses the Check family: silent when it was never seen and is not online. */
export const TUNNEL_STATES = ["up", "down", "silent"] as const;
export const tunnelStateSchema = z.enum(TUNNEL_STATES);
export type TunnelState = z.infer<typeof tunnelStateSchema>;

export const EXPIRY_ADAPTERS = ["tls", "rdap", "tailscale", "fake"] as const;
export const expiryAdapterSchema = z.enum(EXPIRY_ADAPTERS);
export type ExpiryAdapterKind = z.infer<typeof expiryAdapterSchema>;

/** Why a source or a subject could not be read: one word, never a URL or a credential. */
export const EXPIRY_ERROR_WORDS = [
  "unreachable",
  "timeout",
  "forbidden",
  "not-found",
  "invalid",
  "unsupported",
] as const;
export const expiryErrorWordSchema = z.enum(EXPIRY_ERROR_WORDS);
export type ExpiryErrorWord = z.infer<typeof expiryErrorWordSchema>;

/** Readings kept: the newest 30 (D5). */
export const EXPIRY_RETENTION = 30;
export const EXPIRY_DEFAULT_NOTICE_DAYS = 30;
export const EXPIRY_DEFAULT_SOON_DAYS = 7;
export const EXPIRY_DEFAULT_TUNNEL_DOWN_MINUTES = 30;
export const EXPIRY_DEFAULT_COLLECT_EVERY = "6h";
export const EXPIRY_WINDOWS_RECORD_ID = "expiry-windows";

// --- Windows (D7) ------------------------------------------------------------------------------

const daysSchema = z.number().int().min(1).max(3650);

export const expiryWindowSchema = z
  .object({ noticeDays: daysSchema, soonDays: daysSchema })
  .strict();
export type ExpiryWindow = z.infer<typeof expiryWindowSchema>;

const windowPatchSchema = z
  .object({ noticeDays: daysSchema.optional(), soonDays: daysSchema.optional() })
  .strict();
export type ExpiryWindowPatch = z.infer<typeof windowPatchSchema>;

/** Per-kind windows, each field optional: the file sets some, the app overrides some. */
export const expiryWindowsPatchSchema = z
  .object({
    certificate: windowPatchSchema.optional(),
    domain: windowPatchSchema.optional(),
    "vpn-key": windowPatchSchema.optional(),
  })
  .strict();
export type ExpiryWindowsPatch = z.infer<typeof expiryWindowsPatchSchema>;

export const expiryEffectiveWindowsSchema = z
  .object({
    certificate: expiryWindowSchema,
    domain: expiryWindowSchema,
    "vpn-key": expiryWindowSchema,
  })
  .strict();
export type ExpiryEffectiveWindows = z.infer<typeof expiryEffectiveWindowsSchema>;

export const EXPIRY_WINDOW_SOURCES = ["default", "file", "app"] as const;
export const expiryWindowSourceSchema = z.enum(EXPIRY_WINDOW_SOURCES);
export type ExpiryWindowSource = z.infer<typeof expiryWindowSourceSchema>;

/** `PUT /api/expiry/windows`: the app's overrides, and the version the editor saw (null = none). */
export const expiryWindowsPutRequestSchema = z
  .object({
    expectedVersion: z.number().int().min(1).nullable(),
    windows: expiryWindowsPatchSchema,
  })
  .strict();
export type ExpiryWindowsPutRequest = z.infer<typeof expiryWindowsPutRequestSchema>;

export const expiryWindowsViewSchema = z.object({
  configured: z.boolean(),
  /** The app record's version; null when the app holds no override. */
  version: z.number().int().min(1).nullable(),
  /** In force: defaults, then the file, then the app. */
  effective: expiryEffectiveWindowsSchema,
  /** The file's values (and the defaults under them): the baseline the app overrides. */
  baseline: expiryEffectiveWindowsSchema,
  /** The app's own overrides; empty when none. */
  overrides: expiryWindowsPatchSchema,
  /** Where each effective field comes from. */
  sources: z.object({
    certificate: z.object({
      noticeDays: expiryWindowSourceSchema,
      soonDays: expiryWindowSourceSchema,
    }),
    domain: z.object({ noticeDays: expiryWindowSourceSchema, soonDays: expiryWindowSourceSchema }),
    "vpn-key": z.object({
      noticeDays: expiryWindowSourceSchema,
      soonDays: expiryWindowSourceSchema,
    }),
  }),
  tunnelDownAfterMinutes: z.number().int().positive(),
  updatedAt: z.string().nullable(),
  updatedBy: z.string().nullable(),
});
export type ExpiryWindowsView = z.infer<typeof expiryWindowsViewSchema>;

// --- The served report -------------------------------------------------------------------------

export const expirySourceStatusSchema = z.object({
  name: z.string(),
  adapter: z.string(),
  /** The newest attempt read the source. */
  ok: z.boolean(),
  error: expiryErrorWordSchema.nullable(),
  /** ISO time of the newest attempt. */
  at: z.string(),
  /** ISO time of the last attempt that read the source; null when none has. */
  lastGoodAt: z.string().nullable(),
});
export type ExpirySourceStatus = z.infer<typeof expirySourceStatusSchema>;

export const expiryItemViewSchema = z.object({
  id: z.string(),
  kind: expiryKindSchema,
  subject: z.string(),
  entity: z.string().nullable(),
  notAfter: z.string(),
  detail: z.string(),
  source: z.string(),
  state: expiryStateSchema,
  /** Whole days from now to `notAfter`, rounded down; negative once passed. */
  daysLeft: z.number().int(),
  /** The newest read of this item failed: `notAfter` is its last good value. */
  stale: z.boolean(),
  error: expiryErrorWordSchema.nullable(),
  /** ISO time of the read that produced `notAfter`. */
  readAt: z.string(),
  /** A renewal entry covers this certificate (spec 111): "Renew" plans a `cert.renew`. */
  renewable: z.boolean().optional(),
});
export type ExpiryItemView = z.infer<typeof expiryItemViewSchema>;

export const expiryTunnelViewSchema = z.object({
  id: z.string(),
  subject: z.string(),
  entity: z.string().nullable(),
  online: z.boolean(),
  lastSeen: z.string().nullable(),
  source: z.string(),
  state: tunnelStateSchema,
  stale: z.boolean(),
  error: expiryErrorWordSchema.nullable(),
  readAt: z.string(),
});
export type ExpiryTunnelView = z.infer<typeof expiryTunnelViewSchema>;

export const expiryReportViewSchema = z.object({
  /** At least one expiry source is configured. */
  configured: z.boolean(),
  /** ISO time of the newest reading; null before the first. */
  readAt: z.string().nullable(),
  /** Soonest first. */
  items: z.array(expiryItemViewSchema),
  tunnels: z.array(expiryTunnelViewSchema),
  sources: z.array(expirySourceStatusSchema),
  windows: expiryEffectiveWindowsSchema,
  tunnelDownAfterMinutes: z.number().int().positive(),
});
export type ExpiryReportView = z.infer<typeof expiryReportViewSchema>;

// --- The deployment file (D12) -----------------------------------------------------------------

const sourceName = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,62}$/, "a lower-case name of letters, digits and dashes");
const httpUrl = z.string().refine(
  (s) => {
    try {
      const u = new URL(s);
      return u.protocol === "https:" || u.protocol === "http:";
    } catch {
      return false;
    }
  },
  { message: "must be an http(s) URL" },
);
const timeoutMs = z.number().int().min(100).max(60_000);

export const tlsTargetSchema = z
  .object({
    host: z
      .string()
      .min(1)
      .max(253)
      .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, "must be a host name"),
    port: z.number().int().min(1).max(65535).default(443),
    entity: entityKeySchema.optional(),
  })
  .strict();
export type TlsTarget = z.infer<typeof tlsTargetSchema>;

export const DISCOVER_SOURCES = ["catalog", "health"] as const;

export const tlsSourceConfigSchema = z
  .object({
    adapter: z.literal("tls"),
    name: sourceName,
    targets: z.array(tlsTargetSchema).default([]),
    timeoutMs: timeoutMs.default(5000),
    /** Reserved: https URLs of the catalog and health sources as targets. Off by default. */
    discover: z.array(z.enum(DISCOVER_SOURCES)).default([]),
  })
  .strict();

export const rdapDomainSchema = z
  .object({
    domain: z
      .string()
      .min(3)
      .max(253)
      .regex(
        /^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+$/,
        {
          message: "must be a domain name",
        },
      ),
    entity: entityKeySchema.optional(),
    /** Overrides the registry's RDAP base found through the IANA bootstrap file. */
    rdapUrl: httpUrl.optional(),
  })
  .strict();
export type RdapDomain = z.infer<typeof rdapDomainSchema>;

export const rdapSourceConfigSchema = z
  .object({
    adapter: z.literal("rdap"),
    name: sourceName,
    domains: z.array(rdapDomainSchema).default([]),
    bootstrapUrl: httpUrl.default("https://data.iana.org/rdap/dns.json"),
    timeoutMs: timeoutMs.default(10_000),
  })
  .strict();

export const tailscaleSourceConfigSchema = z
  .object({
    adapter: z.literal("tailscale"),
    name: sourceName,
    /** The tailnet name, or "-" for the key's own tailnet. */
    tailnet: z.string().min(1).max(253),
    /** The environment variable that holds a read-only API key. The key is never in the file. */
    apiKeyEnv: z.string().min(1),
    baseUrl: httpUrl.default("https://api.tailscale.com"),
    timeoutMs: timeoutMs.default(10_000),
  })
  .strict();

/** Spec 126: a source an out-of-process plugin serves (`IP_PLUGINS_FILE`). */
export const pluginSourceConfigSchema = z
  .object({
    adapter: z.literal("plugin"),
    name: sourceName,
    /** The configured plugin's name. */
    plugin: z.string().min(1),
  })
  .strict();

export const expirySourceConfigSchema = z.discriminatedUnion("adapter", [
  tlsSourceConfigSchema,
  rdapSourceConfigSchema,
  tailscaleSourceConfigSchema,
  pluginSourceConfigSchema,
]);
export type ExpirySourceConfig = z.infer<typeof expirySourceConfigSchema>;

export const expiryConfigFileSchema = z
  .object({
    sources: z.array(expirySourceConfigSchema).default([]),
    windows: expiryWindowsPatchSchema.default({}),
    tunnelDownAfterMinutes: z.number().int().min(1).max(10_080).default(30),
    collectEvery: durationSchema.default(EXPIRY_DEFAULT_COLLECT_EVERY),
  })
  .strict();
export type ExpiryConfigFile = z.infer<typeof expiryConfigFileSchema>;
