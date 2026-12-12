// Proxy routes and DNS records from the repo (spec 074): the declarations file, the deployment file
// (IP_NETWORK_FILE), the row views of the two tabs, the plan target and fingerprint of the
// `network` gate family, and the stored sync record. No field here ever holds a credential: an
// instance names where a password lives (an env name or a file path), never the password.
import { z } from "zod";

/** Why an instance could not be read or written; the one word shown next to its name. */
export const NETWORK_ERROR_WORDS = [
  "unreachable",
  "auth",
  "timeout",
  "refused",
  "conflict",
  "unparseable",
] as const;
export const networkErrorWordSchema = z.enum(NETWORK_ERROR_WORDS);
export type NetworkErrorWord = z.infer<typeof networkErrorWordSchema>;

export const NETWORK_KINDS = ["proxy", "dns"] as const;
export const networkKindSchema = z.enum(NETWORK_KINDS);
export type NetworkKind = z.infer<typeof networkKindSchema>;

/** The plan actions of the `network` family: `route.sync` names a proxy, `dns.sync` a DNS instance. */
export const NETWORK_PLAN_ACTIONS = ["route.sync", "dns.sync"] as const;
export const isNetworkPlanAction = (action: string): boolean =>
  (NETWORK_PLAN_ACTIONS as readonly string[]).includes(action);

// ---- declarations file ----------------------------------------------------------------------

/** A route name becomes part of a file name, so it is lower-case letters, digits and dashes. */
export const ROUTE_NAME_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
/** An instance id of the deployment file. */
export const INSTANCE_ID_RE = /^[a-z0-9]([a-z0-9._-]{0,62}[a-z0-9])?$/;
/** A DNS name as declared: dot-separated labels, no wildcard, no trailing dot. */
export const DNS_NAME_RE =
  /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/;
/** A host name a route matches; a leading `*.` wildcard label is allowed. */
export const ROUTE_HOST_RE = /^(\*\.)?[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/;

const nameField = z
  .string()
  .regex(ROUTE_NAME_RE, "a name is lower-case letters, digits and dashes");
const instanceRef = z.string().regex(INSTANCE_ID_RE, "an instance id");

export const routeDeclarationSchema = z
  .object({
    name: nameField,
    proxy: instanceRef,
    hosts: z.array(z.string().regex(ROUTE_HOST_RE, "a host name")).min(1),
    path: z
      .string()
      .regex(/^\/[^\s]*$/, "a path prefix starts with /")
      .nullable()
      .default(null),
    /** A URL, `service:<catalog name>` or `stack:<host>/<stack>`. */
    target: z.string().min(1),
    port: z.number().int().min(1).max(65535).nullable().default(null),
    entryPoints: z.array(z.string().regex(/^[A-Za-z0-9_-]+$/)).default([]),
    middlewares: z.array(z.string().regex(/^[A-Za-z0-9_.@-]+$/)).default([]),
    tls: z.union([z.boolean(), z.string().regex(/^[A-Za-z0-9_-]+$/)]).default(false),
  })
  .strict();
export type RouteDeclaration = z.infer<typeof routeDeclarationSchema>;

export const DNS_RECORD_TYPES = ["A", "AAAA", "CNAME"] as const;
export const dnsRecordTypeSchema = z.enum(DNS_RECORD_TYPES);
export type DnsRecordType = z.infer<typeof dnsRecordTypeSchema>;

export const recordDeclarationSchema = z
  .object({
    name: z.string().regex(DNS_NAME_RE, "a DNS name"),
    dns: instanceRef,
    type: dnsRecordTypeSchema,
    value: z.string().min(1).max(255),
    adopt: z.boolean().default(false),
  })
  .strict();
export type RecordDeclaration = z.infer<typeof recordDeclarationSchema>;

export const declarationsFileSchema = z
  .object({
    routes: z.array(routeDeclarationSchema).default([]),
    records: z.array(recordDeclarationSchema).default([]),
  })
  .strict();
export type DeclarationsFile = z.infer<typeof declarationsFileSchema>;

// ---- deployment file (IP_NETWORK_FILE) ------------------------------------------------------

export const PROXY_ADAPTERS = ["traefik-file", "fake"] as const;
export const DNS_ADAPTERS = ["pihole", "fake"] as const;
export const NETWORK_TRANSPORTS = ["local", "ssh"] as const;

/** The managed file prefix: lower-case letters, digits and dashes; default `ip-`. */
export const PREFIX_RE = /^[a-z0-9][a-z0-9-]{0,30}$/;

export const proxyInstanceSchema = z
  .object({
    id: instanceRef,
    adapter: z.enum(PROXY_ADAPTERS),
    /** The catalog service the Routes tab appears on. */
    service: z.string().min(1).optional(),
    /** The directory Traefik's file provider watches. */
    dir: z.string().min(1).optional(),
    transport: z.enum(NETWORK_TRANSPORTS).default("local"),
    /** A host-access entity (Settings or the hygiene file) reached over ssh; required for `ssh`. */
    host: z.string().min(1).optional(),
    prefix: z.string().regex(PREFIX_RE).default("ip-"),
  })
  .strict();
export type ProxyInstanceConfig = z.infer<typeof proxyInstanceSchema>;

export const dnsInstanceSchema = z
  .object({
    id: instanceRef,
    adapter: z.enum(DNS_ADAPTERS),
    service: z.string().min(1).optional(),
    /** The Pi-hole base URL, for example `http://pihole.example.internal`. */
    url: z.string().url().optional(),
    /** The name of the environment variable that holds the app password. */
    passwordEnv: z
      .string()
      .regex(/^[A-Za-z_][A-Za-z0-9_]*$/)
      .optional(),
    /** A file that holds the app password. */
    passwordFile: z.string().min(1).optional(),
    caFile: z.string().min(1).nullable().default(null),
  })
  .strict();
export type DnsInstanceConfig = z.infer<typeof dnsInstanceSchema>;

export const networkFileSchema = z
  .object({
    declarations: z.string().min(1),
    proxies: z.array(proxyInstanceSchema).default([]),
    dns: z.array(dnsInstanceSchema).default([]),
  })
  .strict();
export type NetworkFile = z.infer<typeof networkFileSchema>;

// ---- row views ------------------------------------------------------------------------------

export const ROUTE_STATES = [
  "in-sync",
  "changed",
  "missing",
  "extra",
  "unresolved",
  "unknown",
] as const;
export const routeStateSchema = z.enum(ROUTE_STATES);
export type RouteState = z.infer<typeof routeStateSchema>;

export const routeRowSchema = z.object({
  name: z.string(),
  state: routeStateSchema,
  /** The rendered file as declared; null when the route is not declared. */
  declared: z.string().nullable(),
  /** The file as it is live; null when there is none. */
  live: z.string().nullable(),
  file: z.string(),
  /** Why a route is `unresolved`. */
  detail: z.string().nullable().default(null),
});
export type RouteRow = z.infer<typeof routeRowSchema>;

export const RECORD_STATES = [
  "in-sync",
  "changed",
  "missing",
  "extra",
  "unmanaged",
  "conflict",
  "unknown",
] as const;
export const recordStateSchema = z.enum(RECORD_STATES);
export type RecordState = z.infer<typeof recordStateSchema>;

export const recordRowSchema = z.object({
  name: z.string(),
  type: dnsRecordTypeSchema,
  state: recordStateSchema,
  declared: z.string().nullable(),
  live: z.string().nullable(),
});
export type RecordRow = z.infer<typeof recordRowSchema>;

/** One instance read: ok, or the error word that says why its rows are unknown. */
export const networkSourceSchema = z.object({
  instance: z.string(),
  kind: networkKindSchema,
  adapter: z.string(),
  service: z.string().nullable(),
  ok: z.boolean(),
  errorWord: networkErrorWordSchema.nullable(),
  /** The declarations revision the rows were compared against; null when none is known. */
  revision: z.string().nullable(),
});
export type NetworkSource = z.infer<typeof networkSourceSchema>;

export const routesResponseSchema = z.object({
  rows: z.array(routeRowSchema),
  sources: z.array(networkSourceSchema),
});
export type RoutesResponse = z.infer<typeof routesResponseSchema>;

export const recordsResponseSchema = z.object({
  rows: z.array(recordRowSchema),
  sources: z.array(networkSourceSchema),
});
export type RecordsResponse = z.infer<typeof recordsResponseSchema>;

/** `GET /api/network/routes?proxy=` and `GET /api/network/records?dns=`. */
export const routesQuerySchema = z.object({ proxy: z.string().min(1).optional() });
export const recordsQuerySchema = z.object({ dns: z.string().min(1).optional() });

// ---- plan target, fingerprint, stored sync record -------------------------------------------

/** The plan target of `route.sync` / `dns.sync`: one instance at a declarations revision. */
export const networkPlanTargetSchema = z.object({
  kind: z.literal("network"),
  role: networkKindSchema,
  instance: z.string(),
  /** The instance id, so readers that show a name need no special case. */
  name: z.string(),
  revision: z.string().nullable(),
  vmid: z.null(),
});
export type NetworkPlanTarget = z.infer<typeof networkPlanTargetSchema>;

/**
 * The fingerprint of a network plan (R5): a hash of the instance's sorted live state, a hash of
 * the declared state it was compared with, and the per-target counter. Drift on any refuses apply.
 */
export const networkFingerprintSchema = z.object({
  instance: z.string(),
  role: networkKindSchema,
  liveHash: z.string(),
  desiredHash: z.string(),
  targetCounter: z.number(),
});
export type NetworkFingerprint = z.infer<typeof networkFingerprintSchema>;

export const NETWORK_OPS = ["add", "change", "remove"] as const;
export const networkOpSchema = z.enum(NETWORK_OPS);
export type NetworkOp = z.infer<typeof networkOpSchema>;

export const networkSyncChangeSchema = z.object({
  item: z.string(),
  op: networkOpSchema,
  ok: z.boolean(),
  errorWord: networkErrorWordSchema.nullable(),
});
export type NetworkSyncChange = z.infer<typeof networkSyncChangeSchema>;

export const networkSyncRecordSchema = z.object({
  id: z.string(),
  planId: z.string(),
  action: z.enum(NETWORK_PLAN_ACTIONS),
  instance: z.string(),
  revision: z.string().nullable(),
  changes: z.array(networkSyncChangeSchema),
  outcome: z.enum(["succeeded", "failed", "unknown"]),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
});
export type NetworkSyncRecordView = z.infer<typeof networkSyncRecordSchema>;

/** The parameter a plan request carries: `proxy` for `route.sync`, `dns` for `dns.sync`. */
export const networkParamKey = (action: string): "proxy" | "dns" =>
  action === "route.sync" ? "proxy" : "dns";

/**
 * The text of a `record-table` preview: one row per line, tab-separated:
 * `<op>\t<name>\t<type>\t<before>\t<after>`. `before` is empty for an add, `after` for a remove.
 */
export const RECORD_TABLE_COLUMNS = ["op", "name", "type", "before", "after"] as const;
export const parseRecordTable = (
  text: string,
): { op: NetworkOp; name: string; type: string; before: string; after: string }[] => {
  const out: { op: NetworkOp; name: string; type: string; before: string; after: string }[] = [];
  for (const line of text.split("\n")) {
    const [op, name = "", type = "", before = "", after = ""] = line.split("\t");
    if (op === "add" || op === "change" || op === "remove") {
      out.push({ op, name, type, before, after });
    }
  }
  return out;
};
