// The adopter manifest (spec 125, ADR-0115): one realm file that carries a deployment's
// non-secret configuration. The manifest is a baseline layer below the process environment; the
// server turns it into the same variables and files the loaders read today.
//
// Secrets never appear in it: `isRealmSecretVariable` is the one list that says which variables
// are secrets, and the server refuses a manifest that carries one.
import { z } from "zod";
import { authzBindingInputSchema } from "./authorization.js";
import { backupSkipFileSchema } from "./backup-skip.js";
import { modelsFileSchema } from "./models.js";
import { pluginsFileSchema } from "./plugins-config.js";

export const REALM_MANIFEST_VERSION = 1;

/** Variables that hold a secret (or the path of a secret file) and so never go in the manifest. */
export const REALM_SECRET_VARIABLES = [
  "IP_DATABASE_URL",
  "IP_SESSION_SECRET",
  "IP_OIDC_CLIENT_SECRET",
  "IP_PVE_TOKEN_SECRET",
  "IP_PVE_CONSOLE_PASSWORD",
  "IP_LLM_API_KEY",
  "IP_AKASHIC_TOKEN",
  "IP_GITHUB_TOKEN",
  "IP_PAPERCLIP_API_KEY",
  "IP_OPENCLAW_TOKEN",
  "IP_BROKER_GITHUB_APP_KEY_FILE",
] as const;

const SECRET_SUFFIX = /_(SECRET|TOKEN|KEY|PASSWORD)(_FILE)?$/;

/** True for a secret variable, its `_FILE` form, and any name that ends in a secret-shaped suffix. */
export const isRealmSecretVariable = (name: string): boolean => {
  const bare = name.replace(/_FILE$/, "");
  return (
    (REALM_SECRET_VARIABLES as readonly string[]).includes(name) ||
    (REALM_SECRET_VARIABLES as readonly string[]).includes(bare) ||
    SECRET_SUFFIX.test(name)
  );
};

export interface RealmSectionInfo {
  /** The manifest key, camelCase. */
  readonly section: string;
  /** The `IP_*_FILE` variable whose file this section replaces. */
  readonly variable: string;
  /** `json` content is a structure; `text` is a string written to the file as it is. */
  readonly kind: "json" | "text";
  readonly description: string;
  /** The docs page that holds the format. */
  readonly doc: string;
}

/**
 * One section per non-secret `IP_*_FILE` that holds configuration. `IP_CATALOG_FILE` is not here:
 * the catalog file is a store the app writes, not configuration. `IP_PVE_CA_FILE` names a
 * certificate path, and the secret files are refused, so they stay variables.
 */
export const REALM_SECTIONS: readonly RealmSectionInfo[] = [
  {
    section: "media",
    variable: "IP_MEDIA_FILE",
    kind: "json",
    description: "Media servers for the transcode view.",
    doc: "docs/deploy.md",
  },
  {
    section: "llm",
    variable: "IP_LLM_FILE",
    kind: "json",
    description: "Model providers, the model of each role, and the local-only switch.",
    doc: "docs/models.md",
  },
  {
    section: "mcpSources",
    variable: "IP_MCP_SOURCES_FILE",
    kind: "json",
    description: "MCP search and fetch servers used as context sources.",
    doc: "docs/mcp-sources.md",
  },
  {
    section: "runtimeHosts",
    variable: "IP_RUNTIME_HOSTS_FILE",
    kind: "json",
    description: "Workload-runtime hosts reached through a relay.",
    doc: "docs/runtime-relay.md",
  },
  {
    section: "healthSources",
    variable: "IP_HEALTH_SOURCES_FILE",
    kind: "json",
    description: "Health and metrics sources.",
    doc: "docs/health-sources.md",
  },
  {
    section: "logs",
    variable: "IP_LOGS_FILE",
    kind: "json",
    description: "The central log store, label mapping and limits.",
    doc: "docs/logs.md",
  },
  {
    section: "mcpUpstreams",
    variable: "IP_MCP_UPSTREAMS_FILE",
    kind: "json",
    description: "Internal MCP servers behind the auth gateway.",
    doc: "docs/mcp-gateway.md",
  },
  {
    section: "storage",
    variable: "IP_STORAGE_FILE",
    kind: "json",
    description: "Storage instances, mount probes, declared mounts and forecast settings.",
    doc: "docs/storage.md",
  },
  {
    section: "expiry",
    variable: "IP_EXPIRY_FILE",
    kind: "json",
    description: "Expiry watch sources (certificates, domains, VPN keys) and windows.",
    doc: "docs/expiry.md",
  },
  {
    section: "plugins",
    variable: "IP_PLUGINS_FILE",
    kind: "json",
    description: "Out-of-process adapter plugins, reached by address.",
    doc: "docs/plugins.md",
  },
  {
    section: "alerts",
    variable: "IP_ALERTS_FILE",
    kind: "json",
    description: "Alert senders, notifiers, routes and detectors.",
    doc: "docs/alerts.md",
  },
  {
    section: "hygieneHosts",
    variable: "IP_HYGIENE_HOSTS_FILE",
    kind: "json",
    description: "Hosts to read hygiene facts from over SSH.",
    doc: "docs/host-hygiene.md",
  },
  {
    section: "certRenewal",
    variable: "IP_CERT_RENEWAL_FILE",
    kind: "json",
    description: "Certificate renewal entries (renew and reload commands per host).",
    doc: "docs/cert-renewal.md",
  },
  {
    section: "drills",
    variable: "IP_DRILLS_FILE",
    kind: "json",
    description: "The checks of each restore drill.",
    doc: "docs/restore-drills.md",
  },
  {
    section: "desiredState",
    variable: "IP_DESIRED_STATE_FILE",
    kind: "json",
    description: "Desired-state sources (declared stacks and files).",
    doc: "docs/desired-state.md",
  },
  {
    section: "secrets",
    variable: "IP_SECRETS_FILE",
    kind: "json",
    description: "Secret inventory sources (names only, never values).",
    doc: "docs/secrets.md",
  },
  {
    section: "deploy",
    variable: "IP_DEPLOY_FILE",
    kind: "json",
    description: "Deploy runners.",
    doc: "docs/deploy-runners.md",
  },
  {
    section: "iac",
    variable: "IP_IAC_FILE",
    kind: "json",
    description: "IaC drift workspaces and provisioning profiles.",
    doc: "docs/iac-runners.md",
  },
  {
    section: "network",
    variable: "IP_NETWORK_FILE",
    kind: "json",
    description: "Proxy routes and DNS records.",
    doc: "docs/proxy-routes.md",
  },
  {
    section: "imageUpdates",
    variable: "IP_IMAGE_UPDATES_FILE",
    kind: "json",
    description: "Available image update sources.",
    doc: "docs/image-updates.md",
  },
  {
    section: "backupSubjects",
    variable: "IP_BACKUP_SUBJECTS_FILE",
    kind: "json",
    description: "Backup defaults and per-service intervals.",
    doc: "docs/backups.md",
  },
  {
    section: "backupSkip",
    variable: "IP_BACKUP_SKIP_FILE",
    kind: "json",
    description: "Backup skip list (the baseline for the app overlay).",
    doc: "docs/backups.md",
  },
  {
    section: "authzPolicy",
    variable: "IP_AUTHZ_POLICY_FILE",
    kind: "text",
    description:
      "Extra Cedar policy text added to the shipped base policies (needs IP_AUTHZ=cedar).",
    doc: "docs/authorization.md",
  },
  {
    section: "authzBindings",
    variable: "IP_AUTHZ_BINDINGS_FILE",
    kind: "json",
    description: "Role bindings to seed (needs IP_AUTHZ=cedar).",
    doc: "docs/authorization.md",
  },
  {
    section: "wikis",
    variable: "IP_WIKIS_FILE",
    kind: "json",
    description: "Wikis the docs tools read besides the bundled help wiki.",
    doc: "docs/wikis.md",
  },
  {
    section: "auditExport",
    variable: "IP_AUDIT_EXPORT_FILE",
    kind: "json",
    description:
      "Where the audit log is pushed as OpenTelemetry spans (headers by secret reference).",
    doc: "docs/audit-export.md",
  },
  {
    section: "discovery",
    variable: "IP_DISCOVERY_FILE",
    kind: "json",
    description: "Network discovery instances, scan allow list and source of truth.",
    doc: "docs/discovery.md",
  },
];

/** The manifest key for a section's variable, or null. */
export const realmSectionOfVariable = (variable: string): RealmSectionInfo | null =>
  REALM_SECTIONS.find((s) => s.variable === variable) ?? null;

/** `mcpUpstreams` to `IP_MCP_UPSTREAMS`, the stem of a section's variable and of its secret forms. */
export const realmKeyToVariableStem = (key: string): string =>
  `IP_${key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase()}`;

const settingName = z
  .string()
  .regex(/^IP_[A-Z0-9_]+$/, { error: "must be an IP_* variable name" })
  .meta({ description: "A non-secret IP_* variable name." });

const settingValue = z
  .union([z.string(), z.number(), z.boolean(), z.array(z.union([z.string(), z.number()]))])
  .meta({
    description:
      "A string, number or boolean; a list is joined with commas, as the variable expects.",
  });

const sectionSchemas: Readonly<Record<string, z.ZodType>> = {
  llm: modelsFileSchema,
  backupSkip: backupSkipFileSchema,
  plugins: pluginsFileSchema,
  authzBindings: z.array(authzBindingInputSchema),
  authzPolicy: z.string(),
};

const sectionShape = Object.fromEntries(
  REALM_SECTIONS.map((s) => [
    s.section,
    (sectionSchemas[s.section] ?? z.unknown())
      .meta({
        description: `${s.description} Same content as the file named by ${s.variable} (${s.doc}).`,
      })
      .optional(),
  ]),
) as Record<string, z.ZodOptional<z.ZodType>>;

/** The manifest: a version, non-secret settings, and one section per configuration file. */
export const realmManifestSchema = z
  .strictObject({
    version: z.literal(REALM_MANIFEST_VERSION, { error: `must be ${REALM_MANIFEST_VERSION}` }),
    settings: z
      .record(settingName, settingValue)
      .meta({
        description:
          "Non-secret IP_* variables. The process environment wins over a setting. Secrets never go here.",
      })
      .optional(),
    ...sectionShape,
  })
  .meta({
    title: "infra-plane realm manifest",
    description: "One manifest of hosts, conventions, sources and document locations (ADR-0115).",
  });
export type RealmManifest = z.infer<typeof realmManifestSchema>;

/**
 * Where a value came from: the manifest, a non-secret variable or file the manifest replaces
 * (`env (deprecated)`), a variable that stays a variable or a secret (`env`), or the default.
 */
export const realmSourceSchema = z.enum(["realm", "env (deprecated)", "env", "default"]);
export type RealmSource = z.infer<typeof realmSourceSchema>;

/** One variable in the effective configuration. A secret carries `state`, never a value. */
export const realmVariableViewSchema = z.object({
  name: z.string(),
  source: realmSourceSchema,
  secret: z.boolean(),
  /** Non-secret variables that are set: their value. */
  value: z.string().optional(),
  /** Secret variables: whether a value or a file is present. */
  state: z.enum(["set", "missing"]).optional(),
});
export type RealmVariableView = z.infer<typeof realmVariableViewSchema>;

export const realmSectionViewSchema = z.object({
  section: z.string(),
  variable: z.string(),
  source: realmSourceSchema,
  description: z.string(),
  doc: z.string(),
});
export type RealmSectionView = z.infer<typeof realmSectionViewSchema>;

/** The effective configuration with where each part came from; no secret value is in it. */
export const realmViewSchema = z.object({
  /** The manifest path (IP_REALM_FILE), or null when the deployment uses variables and files only. */
  manifest: z.string().nullable(),
  /** Start-up warnings: one line naming the deprecated variables still in use, or empty. */
  warnings: z.array(z.string()),
  variables: z.array(realmVariableViewSchema),
  sections: z.array(realmSectionViewSchema),
});
export type RealmView = z.infer<typeof realmViewSchema>;
