// Server configuration from the environment (T028).
// Every secret may come from `X_FILE` instead of `X`; setting both is an error.
// Error messages name the variable and the rule, never the value.
import { createPrivateKey } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  type AlertsConfig,
  AUDIT_EXPORT_DOCS_PAGE,
  type AuditExportConfig,
  type AuditExportContent,
  type AuthzBindingInput,
  alertsConfigSchema,
  auditExportConfigSchema,
  authzBindingInputSchema,
  type BackupSkipEntry,
  backupSkipFileSchema,
  type CertRenewalEntry,
  certRenewalFileSchema,
  DEFAULT_JUDGE_MIN_AGREEMENT,
  DELEGATION_ADAPTERS,
  DEPENDENCY_SOURCES,
  type DelegationAdapterName,
  type DiscoveryFile,
  delegationAdapterSchema,
  discoveryFileSchema,
  ENGINE_NAME_RESERVED,
  type ExpiryConfigFile,
  evalIdSchema,
  expiryConfigFileSchema,
  type GoldenSet,
  goldenSetSchema,
  type HealthSourceConfig,
  HOST_ENTITY_PATTERN,
  type HookFileEntry,
  healthSourceConfigSchema,
  hookFileEntrySchema,
  type ImageSourceConfig,
  imageUpdatesFileSchema,
  type LogsConfig,
  logsConfigSchema,
  type McpBundleFileEntry,
  type McpUpstreamFileEntry,
  type ModelsFile,
  mcpBundleFileEntrySchema,
  mcpUpstreamFileEntrySchema,
  modelsFileSchema,
  type NetworkFile,
  networkFileSchema,
  type PluginEntry,
  type ProvisioningProfile,
  pluginsFileSchema,
  provisioningProfileSchema,
  RESERVED_ENGINE_NAMES,
  type RealmView,
  type StorageConfigFile,
  storageConfigFileSchema,
  TOOL_SEARCH_ADAPTERS,
  type ToolSearchAdapterName,
  WIKIS_DOCS_PAGE,
  type WikiConfigEntry,
  wikiConfigEntrySchema,
} from "@infra-plane/contracts";
import {
  archiveBaseProblem,
  DATABASE_ENGINES,
  type DesiredStateRole,
  type DrillExecCheck,
  isValidTimeZone,
  LOCAL_HTTP_HOSTS,
  type MemoryConfig,
  parseMemoryConfig,
  parseRetroConfig,
  parseTokenKey,
  RETRO_MINERS,
  type RetroConfig,
  type SubjectsConfig,
} from "@infra-plane/core";
import { compilePattern } from "@infra-plane/desired-iac-dir";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import { type GuardConfig, guardEnvShape, readGuardConfig } from "./guard-config.js";
import { applyRealm } from "./realm-layer.js";
import { parseSandboxConfig, type SandboxConfig } from "./sandbox-config.js";

/** One host of the runtime hosts file (spec 044, research R7). */
export interface RuntimeHostEntry {
  readonly name: string;
  readonly kind: "docker" | "fake";
  readonly url?: string;
  /** The VM the host runs on, when placed on one. */
  readonly vmid?: number;
  /** Name of the environment variable that holds this host's bearer token. */
  readonly tokenEnv?: string;
  readonly caFile?: string;
  readonly certFile?: string;
  readonly keyFile?: string;
}

/** Workload-runtime hosts: none (the feature is absent), the demo's fake hosts, or a hosts file. */
export type RuntimeConfig =
  | { readonly source: "fake"; readonly pollSeconds: number }
  | {
      readonly source: "file";
      readonly file: string;
      readonly hosts: readonly RuntimeHostEntry[];
      readonly pollSeconds: number;
    };

/** One server of the media servers file (spec 062, FR-003). */
export interface MediaServerEntry {
  readonly name: string;
  readonly kind: "emby" | "fake";
  readonly url?: string;
  /** Name of the environment variable that holds the server's API key. */
  readonly tokenEnv?: string;
  /** `vm:<vmid>` or `stack:<host>/<stack>`: where the server runs. */
  readonly entity: string;
}

/** Media servers: none, the demo's fake server, or a servers file. */
export type MediaConfig =
  | { readonly source: "fake" }
  | {
      readonly source: "file";
      readonly file: string;
      readonly servers: readonly MediaServerEntry[];
    };

/** Health sources (spec 045): none, the demo's fake sources, or a sources file. */
export type HealthConfig =
  | { readonly source: "fake"; readonly pollSeconds: number }
  | {
      readonly source: "file";
      readonly file: string;
      readonly sources: readonly HealthSourceConfig[];
      readonly pollSeconds: number;
    };

/** One metrics-history instance for learned detectors (spec 130, ADR-0121). */
export interface HistoryInstanceConfig {
  readonly name: string;
  readonly kind: "hypervisor" | "beszel" | "rollup" | "fake";
  /** For `beszel`: the health source whose credentials it reuses; unset: the first beszel one. */
  readonly source?: string | undefined;
}

/** Metrics history (spec 130): the instances, or none (then the wiring chooses a default). */
export interface HistoryConfig {
  readonly instances: readonly HistoryInstanceConfig[];
  /** Days the rollup keeps its hourly points (`IP_HISTORY_ROLLUP_DAYS`). */
  readonly rollupDays: number;
}

/** The central log store (spec 061): none, the demo's fake store, or a deployment file. */
export type LogsStoreConfig =
  | { readonly source: "fake" }
  | { readonly source: "file"; readonly file: string; readonly config: LogsConfig };
/**
 * The MCP gateway's baseline upstreams (spec 077): none (only app records), the demo's in-process
 * upstream, or a deployment file (YAML or JSON). App records layer over the file (ADR-0043).
 */
export type McpUpstreamsConfig =
  | { readonly source: "fake" }
  | {
      readonly source: "file";
      readonly file: string;
      readonly entries: readonly McpUpstreamFileEntry[];
      /** The file's `bundles:` list (spec 178 D1). */
      readonly bundles: readonly McpBundleFileEntry[];
      /** The file's `hooks:` list (spec 178 D3). */
      readonly hooks: readonly HookFileEntry[];
    };
/** Storage health (spec 060): none, the demo's fake instances and mounts, or a deployment file. */
export type StorageConfig =
  | { readonly source: "fake" }
  | {
      readonly source: "file";
      readonly file: string;
      readonly settings: StorageConfigFile;
    };
/** Expiry watch (spec 065): none, the demo's fake source, or a deployment file. */
export type ExpiryConfig =
  | { readonly source: "fake" }
  | {
      readonly source: "file";
      readonly file: string;
      readonly settings: ExpiryConfigFile;
    };
/** Certificate renewal (spec 111): none, the demo's fake renewal, or a deployment file. */
export type CertRenewalConfig =
  | { readonly source: "fake" }
  | {
      readonly source: "file";
      readonly file: string;
      readonly entries: readonly CertRenewalEntry[];
    };
/** Network discovery and the source of truth (spec 129): none, the demo's fakes, or a deployment file. */
export type DiscoveryConfig =
  | { readonly source: "fake" }
  | { readonly source: "file"; readonly file: string; readonly settings: DiscoveryFile };
/** Alerts and detectors (spec 059): none, the demo's fake notifier and senders, or a file. */
export type AlertsSettings =
  | { readonly source: "fake" }
  | {
      readonly source: "file";
      readonly file: string;
      readonly config: AlertsConfig;
    };

/** One target of the hygiene hosts file (spec 048, ADR-0029). */
export interface HygieneTargetEntry {
  /** `vm:<vmid>` or `node:<name>`. */
  readonly entity: string;
  readonly address: string;
  readonly port: number;
  readonly user: string;
  /** Name of the environment variable that holds the private key, or the path of a file holding it. */
  readonly identityEnv: string;
  readonly knownHostsPath: string;
  readonly sudo: boolean;
  /**
   * The patch account (spec 063, ADR-0042): a separate account whose sudo rule allows one fixed
   * patch script. Absent: the host cannot be patched from infra-plane. The key is never in the file.
   */
  readonly patch?: HygienePatchEntry;
  /**
   * The drill account (spec 082, ADR-0047): an unprivileged account that owns the archive drill
   * base folder. Absent: the host cannot be an archive drill host. The key is never in the file.
   */
  readonly drill?: HygienePatchEntry;
  /**
   * The runbook account (spec 119, ADR-0075): the user a runbook's host command runs as. Absent:
   * the host cannot run a command. The key is never in the file.
   */
  readonly runbook?: HygienePatchEntry;
}

/** The patch account of a hygiene target: its user, and the variable that holds its private key. */
export interface HygienePatchEntry {
  readonly user: string;
  /** Name of the environment variable that holds the private key, or the path of a file holding it. */
  readonly identityEnv: string;
}

/**
 * Host hygiene (spec 048): none (the feature is absent), the demo's fake hosts, SSH with hosts set
 * up in the app (spec 064), or a hosts file (which implies SSH; the app may layer over it).
 */
export type HygieneConfig =
  | { readonly source: "fake" }
  /** SSH collection and patching with hosts defined only in the app (spec 064, IP_HYGIENE=ssh). */
  | { readonly source: "ssh" }
  | {
      readonly source: "file";
      readonly file: string;
      readonly targets: readonly HygieneTargetEntry[];
    };

/** One subject of the drill declarations file (spec 049): the checks a drill of it runs. */
export interface DrillSubjectEntry {
  /** `vm:<vmid>`. */
  readonly subject: string;
  readonly bootTimeoutSec: number;
  readonly files: readonly {
    readonly path: string;
    readonly sha256?: string;
  }[];
  /** In-guest checks (spec 067): command, http and database, in declared order. */
  readonly checks: readonly DrillExecCheck[];
}

/** The inclusive VM id range the drill adapter may use and touch. */
export interface DrillVmidRange {
  readonly from: number;
  readonly to: number;
}

/**
 * Restore drills (spec 049, ADR-0040): none (the feature is absent), the demo's fake pool, or the
 * Proxmox adapter. Declarations come from IP_DRILLS_FILE; a subject without one gets the boot and
 * agent checks only.
 */
export type DrillConfig = {
  /** Path of the declarations file; null when none is configured. */
  readonly declarationsFile: string | null;
  readonly declarations: readonly DrillSubjectEntry[];
} & (
  | { readonly source: "fake" }
  | {
      readonly source: "proxmox";
      readonly vmidRange: DrillVmidRange;
      readonly node: string;
      readonly storage: string;
      /** The resource pool the restored VM joins (spec 080 D1); null: none. */
      readonly pool: string | null;
      /** The memory limit of a restored VM in MiB (spec 080 D2); null: none. */
      readonly memoryMib: number | null;
      /** The budget of the restore task in minutes (spec 080 D4). */
      readonly restoreTimeoutMin: number;
    }
);

/**
 * Archive drills (spec 082, ADR-0047): none, the demo's fake pool, or scratch folders on a drill
 * host reached over SSH through host access. Service declarations come from IP_DRILLS_FILE.
 */
export type DrillArchiveConfig = {
  readonly declarationsFile: string | null;
  /** The `service:<name>` entries of the declarations file. */
  readonly declarations: readonly DrillSubjectEntry[];
  /** Archives larger than this many GB are refused at plan time (IP_DRILL_ARCHIVE_MAX_GB). */
  readonly maxGb: number;
} & (
  | { readonly source: "fake" }
  | {
      readonly source: "ssh";
      /** The drill host entity (`vm:<vmid>` or `node:<name>`). */
      readonly host: string;
      /** The absolute base folder on it. */
      readonly base: string;
    }
);

/**
 * The service catalog (spec 046, ADR-0028): Akashic entries, a YAML file, or the demo's in-memory
 * catalog. The Akashic connection is the one in `Config.akashic`; it is not repeated here.
 */
export type CatalogConfig =
  | { readonly source: "akashic" }
  | { readonly source: "file"; readonly file: string }
  | { readonly source: "fake" };

/** One entry of the desired-state sources file (spec 056, docs/desired-state.md). */
export interface DesiredStateSourceEntry {
  readonly id: string;
  readonly adapter: "iac-dir" | "catalog" | "fake";
  readonly role: DesiredStateRole;
  /** iac-dir: the directory the patterns are relative to. */
  readonly root?: string;
  /** iac-dir: path patterns such as `services/{host}/{stack}/compose.yaml`. */
  readonly patterns?: readonly string[];
  /** iac-dir: repository host name to runtime host name. */
  readonly hosts?: Readonly<Record<string, string>>;
  /** iac-dir: the host of every stack, for patterns with no `{host}`. */
  readonly host?: string;
}

/** Desired-state sources (spec 056): none, the demo's fake source, or a sources file. */
export type DesiredStateConfig =
  | { readonly source: "fake" }
  | {
      readonly source: "file";
      readonly file: string;
      readonly sources: readonly DesiredStateSourceEntry[];
    };

/** One entry of the MCP sources file (spec 071 D3). The token is read from the named variable. */
export interface McpSourceEntry {
  readonly name: string;
  readonly url: string;
  /** Name of the environment variable that holds the bearer token. */
  readonly tokenEnv: string;
  readonly kind: "document";
  /** True: searched only when the operator opts in for a question (spec 071 D4). */
  readonly personal: boolean;
  readonly maxResults?: number;
  readonly timeoutMs?: number;
  /** The bearer token. A secret: never logged or returned. */
  readonly token: string;
}

/** One source of the secrets file (spec 057, docs/secrets.md). */
export interface SecretSourceEntry {
  readonly id: string;
  readonly adapter: "stack-refs" | "vaultwarden" | "fake";
  /** vaultwarden: the origin of `bw serve`. */
  readonly url?: string;
  /** vaultwarden: the name of the environment variable that holds an optional bearer token. */
  readonly tokenEnv?: string;
  /** stack-refs: environment key globs. */
  readonly keyPatterns?: readonly string[];
  /** stack-refs: path prefixes whose mounts count as secret references. */
  readonly secretPaths?: readonly string[];
}

/** Secret inventory configuration (spec 057): none, the demo's fake source, or a secrets file. */
export type SecretsConfig =
  | { readonly source: "fake" }
  | {
      readonly source: "file";
      readonly file: string;
      readonly sources: readonly SecretSourceEntry[];
      readonly mappings: readonly { readonly ref: string; readonly entry: string }[];
      readonly rotation: readonly {
        readonly match: string;
        readonly rotateEveryDays: number;
        readonly runbook: string | null;
      }[];
    };

/** One proxy instance of the network file (spec 074, docs/proxy-routes.md). */
export interface NetworkProxyEntry {
  readonly id: string;
  readonly adapter: "traefik-file" | "fake";
  readonly service?: string;
  readonly dir?: string;
  readonly transport: "local" | "ssh";
  readonly host?: string;
  readonly prefix: string;
}

/** One DNS instance of the network file (spec 074, docs/dns-records.md). */
export interface NetworkDnsEntry {
  readonly id: string;
  readonly adapter: "pihole" | "fake";
  readonly service?: string;
  readonly url?: string;
  /** The name of the environment variable that holds the app password. */
  readonly passwordEnv?: string;
  /** A file that holds the app password. */
  readonly passwordFile?: string;
  readonly caFile: string | null;
}

/** Proxy routes and DNS records (spec 074): none, the demo's fakes, or a network file. */
export type NetworkConfig =
  | { readonly source: "fake" }
  | {
      readonly source: "file";
      readonly file: string;
      readonly declarations: string;
      readonly proxies: readonly NetworkProxyEntry[];
      readonly dns: readonly NetworkDnsEntry[];
    };

/**
 * Image updates (spec 075): none, the demo's fake source, or an image-updates file. A file's
 * sources are kept as the schema parsed them; a registry names the environment variables its
 * credentials live in, never a value.
 */
export type ImageUpdatesConfig =
  | { readonly source: "fake" }
  | {
      readonly source: "file";
      readonly file: string;
      readonly sources: readonly ImageSourceConfig[];
    };

/** One runner of the deploy file (spec 058, docs/deploy-runners.md). */
export interface DeployRunnerSettings {
  readonly id: string;
  readonly kind: "ansible" | "compose" | "script" | "fake";
  /** Globs over `<host>/<stack>`; the first runner whose glob matches serves the stack. */
  readonly stacks: readonly string[];
  /** The program (ansible, compose, script). */
  readonly command?: readonly string[];
  readonly args?: readonly string[];
  /** Names of environment variables the child may see; their values are redacted from output. */
  readonly env?: readonly string[];
  /** Names of environment variables that hold tokens; allowed like `env`. */
  readonly tokenEnv?: readonly string[];
  /** Regular expressions whose matches are redacted from output. */
  readonly redact?: readonly string[];
  readonly deadlineSec?: number;
  readonly keyFile?: string;
  readonly cwd?: string;
  readonly previews?: readonly "check-diff"[];
  /** ansible */
  readonly playbook?: string;
  readonly inventory?: string;
  readonly extraVars?: string;
  readonly stdoutCallback?: string;
  /** compose */
  readonly transport?: readonly string[];
  readonly directory?: string;
  readonly deployArgs?: readonly string[];
  /** script */
  readonly dryRunArgs?: readonly string[];
}

/** Deploy runners (spec 058): none, the demo's fake runners, or a deploy file. */
export type DeployConfig =
  | { readonly source: "fake" }
  | {
      readonly source: "file";
      readonly file: string;
      readonly runners: readonly DeployRunnerSettings[];
    };

/** One IaC workspace of the IaC file (spec 073, docs/iac-runners.md). */
export interface IacWorkspaceSettings {
  readonly id: string;
  readonly adapter: "terraform" | "fake";
  /** The directory the plan runs in (terraform). */
  readonly root?: string;
  /** `terraform` (default) or `tofu`, or a path to either. */
  readonly binary?: string;
  readonly varFiles?: readonly string[];
  /** Names of environment variables the tool may see; their values are redacted from output. */
  readonly env?: readonly string[];
  readonly timeoutSec?: number;
  /** Longest an apply may run, in seconds (spec 076). */
  readonly applyTimeoutSec?: number;
  /** Names skipped when a speculative plan copies the root (spec 076). */
  readonly copyExclude?: readonly string[];
}

/** The terraform runner's own keys (spec 076, docs/iac-runners.md): the apply capability and saved plans. */
export interface IacTerraformSettings {
  /** The runner may apply a saved plan. Default false: plan and drift check only. */
  readonly apply: boolean;
  readonly planTtlSec?: number;
  readonly planDir?: string;
}

/** IaC drift (spec 073): none, the demo's fake workspaces, or an IaC file. */
export type IacConfig =
  | { readonly source: "fake" }
  | {
      readonly source: "file";
      readonly file: string;
      readonly workspaces: readonly IacWorkspaceSettings[];
      /** `host/stack` keys opted in to reconcile by configuration (docs/drift-checks.md). */
      readonly reconcile: readonly string[];
      /** Provisioning profiles (spec 076, docs/provisioning.md). */
      readonly profiles: readonly ProvisioningProfile[];
      readonly terraform: IacTerraformSettings;
    };

/** Hypervisor host housekeeping (spec 110): where the reads come from and the check thresholds. */
export interface HousekeepingConfig {
  readonly source: "proxmox" | "fake";
  /** A disk at or above this percent of rated life used is degraded. */
  readonly wearoutPct: number;
  /** A security update pending longer than this many days degrades the updates check. */
  readonly securityGraceDays: number;
}

/** What one process serves (spec 171 D6, ADR-0127 decision 4). */
export const ROLES = ["all", "app", "gateway"] as const;
export type Role = (typeof ROLES)[number];
const ROLES_DOC = "docs/deploy.md#roles";
const SEARCH_DOC = "docs/mcp-gateway.md#tool-search";
const RATE_DOC = "docs/mcp-gateway.md#rate-limits";
const OAUTH_DOC = "docs/identity/oauth-callers.md";
const DELEGATION_DOC = "docs/identity/delegation-fake.md";
const delegationDoc = (adapter: string): string => `docs/identity/delegation-${adapter}.md`;

/** Delegated credentials (spec 180): the adapters the operator turned on; none by default. */
export interface DelegationConfig {
  readonly adapters: readonly DelegationAdapterName[];
  /** Set when `self-issued` is on (spec 180 D5). */
  readonly selfIssued: {
    /** The `iss` of issued tokens: the gateway's public URL. */
    readonly issuer: string;
    /** The environment variable holding the PEM key (its NAME); null for an ephemeral key. */
    readonly keyEnv: string | null;
    readonly ephemeral: boolean;
  } | null;
  /** Set when `keycloak` is on (spec 180 D6). */
  readonly keycloak: {
    readonly url: string;
    readonly clientId: string;
    /** The environment variable holding the exchange client's secret (its NAME). */
    readonly clientSecretEnv: string;
    readonly mode: "standard" | "jwt-grant";
    readonly timeoutMs: number;
    /** Agent key id to its own Keycloak client, for the exchange's `actor_token`. */
    readonly agentClients: Readonly<Record<string, { clientId: string; secretEnv: string }>>;
  } | null;
}

/** OAuth callers on the gateway (spec 180 D1): off, or the issuer the tokens must come from. */
export interface GatewayOAuthConfig {
  readonly enabled: boolean;
  readonly issuer: string | null;
  /** The gateway's resource URL a token's `aud` must name; defaults to the public URL. */
  readonly audience: string | null;
  /** Where the issuer's keys are; null: read from the issuer's discovery document. */
  readonly jwksUrl: string | null;
  readonly upstreamsClaim: string;
  /** `scopes_supported` of the protected-resource metadata. */
  readonly scopes: readonly string[];
}

/** Tool search on the gateway (spec 178 D2): off, or an adapter with its settings. */
export interface GatewaySearchConfig {
  readonly enabled: boolean;
  readonly adapter: ToolSearchAdapterName;
  /** Set for adapter `embeddings`: the endpoint, the model and the key's variable NAME. */
  readonly embed: {
    readonly url: string;
    readonly model: string;
    readonly keyEnv: string | null;
  } | null;
}

/** Default rate limits (spec 178 D4), in calls a minute; null: no limit. Burst equals the rate. */
export interface GatewayLimitsConfig {
  readonly perCaller: number | null;
  readonly perUpstream: number | null;
}

/** How the app reaches the tool gateway and how the gateway checks a caller (spec 171 D6 to D8). */
export interface GatewayRoleConfig {
  /** Where the gateway answers, for role `app`; null otherwise. */
  readonly url: string | null;
  /** The environment variable the service token is read from (never the token itself). */
  readonly tokenEnv: string;
  /** The service token's value, read once; absent when the variable is unset. Never logged. */
  readonly token: string | undefined;
  /** How long the app waits for the gateway before it counts as unavailable. */
  readonly timeoutMs: number;
}

export interface Config {
  /** Which half of the system this process serves: `all` (default), `app` or `gateway`. */
  readonly role: Role;
  /** The tool gateway's address, token and timeout (spec 171). */
  readonly gateway: GatewayRoleConfig;
  /** Tool search on the gateway's endpoints (spec 178 D2). */
  readonly gatewaySearch: GatewaySearchConfig;
  /** The gateway's default rate limits (spec 178 D4). */
  readonly gatewayLimits: GatewayLimitsConfig;
  /** OAuth callers beside agent keys (spec 180 D1); off unless asked. */
  readonly gatewayOAuth: GatewayOAuthConfig;
  /** Delegation adapters (spec 180 D3); an upstream's `delegation` must name one of them. */
  readonly delegation: DelegationConfig;
  readonly port: number;
  /** Origin and base path the browser uses, without a trailing slash. */
  readonly publicUrl: string;
  readonly databaseUrl: string;
  readonly sessionSecret: string;
  readonly oidc: {
    readonly issuer: string;
    readonly clientId: string;
    readonly clientSecret: string;
    readonly groupsClaim: string;
    readonly operatorGroup: string | undefined;
    readonly operatorSubjects: readonly string[];
    readonly allowInsecureHttp: boolean;
    /** Keep the operator's refresh token, sealed in the session record (spec 180 D7); off by default. */
    readonly keepRefreshToken: boolean;
    /** The variable (its NAME) holding the 32-byte key refresh tokens are sealed with. */
    readonly tokenKeyEnv: string | null;
  };
  /** Who may do what (spec 113): the engine, deployment policies and bindings to seed. */
  readonly authz: {
    readonly engine: "legacy" | "cedar";
    /** Policy text from IP_AUTHZ_POLICY_FILE, named by its file name only. */
    readonly policies: readonly { readonly name: string; readonly text: string }[];
    readonly bindings: readonly AuthzBindingInput[];
  };
  /** The guard (spec 173): adapters in order (empty is no guard), their keys, per-stage failure. */
  readonly guard: GuardConfig;
  readonly planTtlMinutes: number;
  /** Seconds a successful read is written to the audit log once per key; 0 writes all (IP_AUDIT_READ_WINDOW_SEC). */
  readonly auditReadWindowSec: number;
  /**
   * The audit span export (spec 123, ADR-0111): the file's settings, the baseline the app's
   * record is layered over (null when IP_AUDIT_EXPORT_FILE is unset), and whether tool arguments
   * are exported (IP_AUDIT_EXPORT_CONTENT; "off" by default, never set from the app).
   */
  readonly auditExport: {
    readonly file: AuditExportConfig | null;
    readonly content: AuditExportContent;
  };
  /** IANA zone the scheduler reads times of day in (IP_TIMEZONE, spec 047); UTC when unset. */
  readonly timeZone: string;
  readonly hypervisor:
    | { readonly kind: "fake" }
    | {
        readonly kind: "proxmox";
        readonly url: string;
        readonly tokenId: string;
        readonly tokenSecret: string;
        readonly caFile: string | undefined;
        readonly insecureTls: boolean;
        /** The console-only user (spec 062, Q-A); absent turns the console off. */
        readonly console?: { readonly user: string; readonly password: string };
      };
  /** Largest disk size, in GiB, a `vm.disk.grow` plan may ask for (IP_DISK_CEILING_GIB); null: no ceiling. */
  readonly diskCeilingGiB: number | null;
  /** Media servers for the transcode view (spec 062). Null when neither IP_MEDIA nor IP_MEDIA_FILE is set. */
  readonly media: MediaConfig | null;
  /** Answering model for cited Q&A. Null when IP_LLM_KIND is unset: Q&A answers "model unavailable". */
  readonly llm:
    | { readonly kind: "fake" }
    | {
        readonly kind: "openai";
        readonly url: string;
        readonly apiKey: string | undefined;
        readonly model: string;
        readonly judgeModel: string;
        /** IP_LLM_TOOL_CALLING: present (true) only when set; absent means no tool phase. */
        readonly toolCalling?: boolean;
      }
    | null;
  /**
   * Model providers and roles (spec 122, ADR-0110). `file` is the parsed IP_LLM_FILE, or null.
   * The old IP_LLM_* variables stay in `llm` and mean one provider named `default`.
   */
  readonly models: {
    readonly file: ModelsFile | null;
    readonly path: string | null;
    /** IP_JUDGE_MIN_AGREEMENT, else the file's `judgeMinAgreement`, else 0.9. */
    readonly judgeMinAgreement: number;
    /** IP_JUDGE_MIN_TPR, else `judgeMinAgreement` (spec 176 D2). */
    readonly judgeMinTpr: number;
    /** IP_JUDGE_MIN_TNR, else `judgeMinAgreement` (spec 176 D2). */
    readonly judgeMinTnr: number;
    /** Start-up notes for the log, for example that IP_JUDGE_MIN_AGREEMENT is superseded. */
    readonly notes: readonly string[];
  };
  /** The Akashic context source. Null when IP_AKASHIC_URL is unset (the source is disabled). */
  readonly akashic: {
    readonly url: string;
    readonly token: string | undefined;
  } | null;
  /**
   * Demo only: a scripted fake document source in place of Akashic (IP_FAKE_SOURCE). Null unless
   * set. `controlPort` is the port of its out-of-band control server, or null for none.
   */
  readonly fakeSource: { readonly controlPort: number | null } | null;
  /**
   * The history source (spec 070): repositories whose commits and pull requests answer "why is it
   * configured like this". Null when IP_HISTORY_REPOS is unset. The token is a secret.
   */
  readonly history: {
    readonly repos: readonly string[];
    readonly token: string;
    readonly apiUrl: string;
  } | null;
  /**
   * Knowledge capture (spec 072): where lessons and decisions are written. Null when
   * IP_KNOWLEDGE_STORE is unset; the demo (`fakeSource`) wires the fake store itself. `akashic`
   * uses the connection in `akashic`.
   */
  readonly knowledge: { readonly store: "akashic" | "fake" } | null;
  /**
   * Runbook changes (spec 072 D4, D6): the repositories a draft pull request may target, with the
   * token that writes to them. Null when IP_CHANGE_REPOS is unset; the demo wires the fake forge.
   * The token is a secret.
   */
  readonly change: {
    readonly repos: readonly string[];
    readonly token: string;
    readonly apiUrl: string;
  } | null;
  /**
   * Agent-authored fix pull requests (spec 117 D2, D7): the repositories an agent (or an operator)
   * may open a draft fix pull request against, with the token that writes to them and the daily
   * cap per agent key. Null when IP_AGENT_PR_REPOS is unset; the demo wires the fake forge. The
   * token is a secret.
   */
  readonly agentPr: {
    readonly repos: readonly string[];
    readonly token: string;
    readonly apiUrl: string;
  } | null;
  /** Pull requests one agent key may open per rolling 24 hours; 0 is no cap (IP_AGENT_PR_DAILY_MAX). */
  readonly agentPrDailyMax: number;
  /** The credential broker (spec 115, ADR-0101). Every default keeps today's behaviour. */
  readonly broker: BrokerConfig;
  /**
   * MCP search/fetch servers configured as context sources (spec 071), from IP_MCP_SOURCES_FILE.
   * Empty when unset. Each token comes from the variable its entry names (or that variable's
   * `_FILE` twin) and is a secret.
   */
  readonly mcpSources: readonly McpSourceEntry[];
  /**
   * Golden sets for answer-quality runs (spec 068), loaded at start-up from IP_EVAL_SETS. Empty
   * when unset. The repo's demo set is not here: it is offered whenever `fakeSource` is set.
   */
  readonly evalSets: readonly GoldenSet[];
  /**
   * The file of each named set in IP_EVAL_SETS (set name to path, spec 176 D3): where "Add to set"
   * writes, when the file is writable. The demo set has none.
   */
  readonly evalSetFiles: Readonly<Record<string, string>>;
  /**
   * The weekly retrospective (spec 177 D2, docs/retrospective.md): which miners run, when, and how
   * much they read and propose. `miners` empty (the default) means nothing runs.
   */
  readonly retro: RetroConfig;
  /** The sandbox (spec 181, docs/sandbox/README.md). Null when IP_SANDBOX is unset: nothing runs. */
  readonly sandbox: SandboxConfig | null;
  /**
   * The memory wiki (spec 179 D2, docs/memory/README.md): which adapter holds the notes and for how
   * long an accepted note is kept. `adapter` null (the default) means no memory is offered.
   */
  readonly memory: MemoryConfig;
  /**
   * Incidents (spec 066): how long a critical alert group stays open before it offers "Declare
   * incident" (D3), and which knowledge store postmortems are filed in (D10). `store` null: the one
   * IP_KNOWLEDGE_STORE configures; "none": postmortems stay in infra-plane.
   */
  readonly incident: {
    readonly suggestAfterMinutes: number;
    readonly store: "akashic" | "fake" | "none" | null;
  };
  /** Per-source deadline for search and fetch. */
  readonly sourceDeadlineMs: number;
  /** When a context engine reads unreachable or slow (spec 085 D1). */
  readonly engineLimits: { readonly unreachableAfter: number; readonly slowFraction: number };
  /**
   * The bundled app-docs wiki read through the docs tools (spec 096): null when `IP_APP_DOCS=off`. `dir` and `version` are
   * unset in development; the wiring then reads the repository's docs/help and the package version.
   */
  readonly appDocs: { readonly dir: string | null; readonly version: string | null } | null;
  /**
   * Wikis of the same format beside the bundled one (spec 121), from IP_WIKIS_FILE: the baseline
   * the app's own wiki records are layered over. Empty when the variable is unset.
   */
  readonly wikis: readonly WikiConfigEntry[];
  /** Turn limit per conversation. */
  readonly qaMaxTurns: number;
  readonly qaJudgeMaxTokens: number;
  /** Workload-runtime hosts (spec 044). Null when neither IP_RUNTIME nor IP_RUNTIME_HOSTS_FILE is set. */
  readonly runtime: RuntimeConfig | null;
  /**
   * Agent runtimes (spec 052). `fake` is the demo's scripted runtime, added as a configured
   * runtime at start-up; null offers only the real adapter kinds. Real runtimes are added in
   * Settings, not here.
   */
  readonly agentRuntime: AgentRuntimeConfig | null;
  /** How often the follower reads runs that are not final. */
  readonly agentPollSeconds: number;
  /** Text that marks a document as a runbook when in its title or path (spec 053 D5). */
  readonly runbookMatch: string;
  /**
   * Out-of-process adapter plugins (spec 126), from IP_PLUGINS_FILE; empty when unset. With
   * IP_PLUGIN_EXAMPLE_PORT (demo only) it also lists the example plugin the server starts.
   */
  readonly plugins: readonly PluginEntry[];
  /** Demo only (spec 126 D8): the server runs the example plugin in-process on this loopback port. */
  readonly pluginExample: { readonly name: string; readonly port: number } | null;
  /** Health sources (spec 045). Null when neither IP_HEALTH nor IP_HEALTH_SOURCES_FILE is set. */
  readonly health: HealthConfig | null;
  /** Metrics history for learned detectors (spec 130). */
  readonly metricsHistory: HistoryConfig;
  /** The central log store (spec 061). Null when neither IP_LOGS nor IP_LOGS_FILE is set. */
  readonly logs: LogsStoreConfig | null;
  /** The MCP gateway's baseline upstreams (spec 077). Null when neither variable is set. */
  readonly mcpUpstreams: McpUpstreamsConfig | null;
  /** Storage health (spec 060). Null when neither IP_STORAGE nor IP_STORAGE_FILE is set. */
  readonly storage: StorageConfig | null;
  /** Hypervisor host housekeeping (spec 110). Null when IP_HOUSEKEEPING is unset. */
  readonly housekeeping: HousekeepingConfig | null;
  /** Expiry watch (spec 065). Null when neither IP_EXPIRY nor IP_EXPIRY_FILE is set. */
  readonly expiry: ExpiryConfig | null;
  /** Alerts and detectors (spec 059). Null when neither IP_ALERTS nor IP_ALERTS_FILE is set. */
  readonly alerts: AlertsSettings | null;
  /** Host hygiene (spec 048). Null when neither IP_HYGIENE nor IP_HYGIENE_HOSTS_FILE is set. */
  readonly hygiene: HygieneConfig | null;
  /**
   * Runbook host commands (spec 119, ADR-0075): `ssh` (the hosts' runbook accounts), `fake` (the
   * demo) or null (off: a command cell cannot run).
   */
  readonly runbookCommands: "ssh" | "fake" | null;
  /**
   * Knowledge graph source (spec 132, ADR-0125): a context engine's own edges on the knowledge
   * graph view. `fake` (the demo) or null (no engine edges; the dependency map and documents still
   * show).
   */
  readonly knowledgeGraph: "fake" | null;
  /**
   * Certificate renewal (spec 111, ADR-0094): `file` (the entries of IP_CERT_RENEWAL_FILE, run over
   * the host-command port), `fake` (the demo) or null (off: no Renew is offered).
   */
  readonly certRenewal: CertRenewalConfig | null;
  /**
   * Network discovery and source-of-truth sync (spec 129, ADR-0120): `file` (IP_DISCOVERY_FILE),
   * `fake` (the demo) or null (off: no Unadopted group, no scan, no import).
   */
  readonly discovery: DiscoveryConfig | null;
  /** Restore drills (spec 049). Null when IP_DRILL is unset: the feature is absent. */
  readonly drill: DrillConfig | null;
  /** Archive drills (spec 082). Null when IP_DRILL_ARCHIVE is unset. */
  readonly drillArchive: DrillArchiveConfig | null;
  /** The keep rule of safety snapshots (spec 050 D5): how many per VM, and how old at most. */
  readonly safetySnapshots: { readonly keep: number; readonly maxAgeDays: number };
  /** The service catalog (spec 046). Null when neither IP_CATALOG nor IP_CATALOG_FILE is set. */
  readonly catalog: CatalogConfig | null;
  /** Desired-state sources (spec 056). Null when neither IP_DESIRED_STATE nor IP_DESIRED_STATE_FILE is set. */
  readonly desiredState: DesiredStateConfig | null;
  /** Secret inventory (spec 057). Null when neither IP_SECRETS nor IP_SECRETS_FILE is set. */
  readonly secrets: SecretsConfig | null;
  /** Deploy runners (spec 058). Null when neither IP_DEPLOY nor IP_DEPLOY_FILE is set. */
  readonly deploy: DeployConfig | null;
  /** IaC drift workspaces and reconcile keys (spec 073). Null when neither IP_IAC nor IP_IAC_FILE is set. */
  readonly iac: IacConfig | null;
  /** Proxy routes and DNS records (spec 074). Null when neither IP_NETWORK nor IP_NETWORK_FILE is set. */
  readonly network: NetworkConfig | null;
  /** Available image updates (spec 075). Null when neither IP_IMAGE_UPDATES nor IP_IMAGE_UPDATES_FILE is set. */
  readonly imageUpdates: ImageUpdatesConfig | null;
  /**
   * Dependency sources switched on (spec 055, FR-014). Null when IP_DEPENDENCY_SOURCES is unset:
   * every source whose port is configured.
   */
  readonly dependencySources: readonly ("hypervisor" | "runtime" | "catalog")[] | null;
  /** Backup visibility (spec 030). */
  readonly backup: {
    /** Path of the declared list; null when none is configured. */
    readonly subjectsFile: string | null;
    readonly subjectsConfig: SubjectsConfig;
    /** The archive root; null means no archive source. */
    readonly archiveDir: string | null;
    readonly refreshSec: number;
    readonly verifyBytes: number;
    readonly proofMaxAgeDays: number;
    /** Default target storage for `vm.backup`. */
    readonly vmStorage: string | undefined;
    /** Default compression of a `vm.backup` plan (spec 107). */
    readonly compress: "zstd" | "gzip" | "lzo" | "none";
    /** Path of the skip list file (spec 081); null when none is configured. */
    readonly skipFile: string | null;
    /** The skip file's entries: the baseline the app's records overlay. Empty without a file. */
    readonly skipEntries: readonly BackupSkipEntry[];
    /**
     * A `vm.backup` plan estimated above this many bytes carries a warning the operator must
     * override (spec 081 D8, IP_BACKUP_WARN_SIZE_GB in units of 10^9 bytes); null: off.
     */
    readonly warnSizeBytes: number | null;
    /** A local storage for fleecing during a backup (spec 081 D12); undefined: no fleecing. */
    readonly fleecingStorage: string | undefined;
    readonly stepDeadlineMs: number;
  };
  /** Where each variable and section came from (spec 125); never a secret value. */
  readonly realm: RealmView;
}

/**
 * The runtime IP_AGENT_RUNTIME selects (specs 052, 079). Hermes is not here: it is added in
 * Settings. `paperclip` and `openclaw` carry their own secrets from the environment only; nothing
 * logs them and a config error names the variable, never a value.
 */
export type AgentRuntimeConfig =
  | { readonly kind: "fake" }
  | {
      readonly kind: "paperclip";
      readonly url: string;
      readonly apiKey: string;
      readonly company: string;
      readonly project: string | undefined;
      readonly agent: string;
      /** Demo only: the loopback port the built-in fixture Paperclip listens on, when set. */
      readonly fixturePort: number | null;
    }
  | {
      readonly kind: "openclaw";
      readonly url: string;
      readonly token: string;
      readonly agent: string | undefined;
    };

/** Where a broker reads its root secret: the variables the deployment holds, or an item in the vault. */
export type BrokerRootConfig =
  | { readonly source: "env" }
  | { readonly source: "vaultwarden"; readonly item: string };

/** The credential broker's configuration (spec 115). */
export interface BrokerConfig {
  readonly proxmox: {
    /** `static`: today's token. `mint`: a token per action. `fake`: the demo's. */
    readonly mode: "static" | "mint" | "fake";
    readonly role: string | undefined;
    readonly root: BrokerRootConfig;
  };
  readonly github: {
    /** `static`: today's token. `app`: an installation token per change. `fake`: the demo's. */
    readonly mode: "static" | "app" | "fake";
    readonly appId: string | undefined;
    /** A file holding the App's private key; read for one issue and dropped. */
    readonly keyFile: string | undefined;
    readonly installationId: string | undefined;
    readonly root: BrokerRootConfig;
  };
  /** The operator's `bw serve` endpoint; null when unset. */
  readonly vaultwardenServeUrl: string | null;
}

export type Env = Readonly<Record<string, string | undefined>>;
export type ReadSecretFile = (path: string) => string;

const SECRET_VARS = [
  "IP_DATABASE_URL",
  "IP_GATEWAY_TOKEN",
  "IP_SESSION_SECRET",
  "IP_OIDC_CLIENT_SECRET",
  "IP_PVE_TOKEN_SECRET",
  "IP_PVE_CONSOLE_PASSWORD",
  "IP_LLM_API_KEY",
  "IP_AKASHIC_TOKEN",
  "IP_GITHUB_TOKEN",
  "IP_PAPERCLIP_API_KEY",
  "IP_OPENCLAW_TOKEN",
] as const;

export class ConfigError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`invalid configuration:\n  ${problems.join("\n  ")}`);
    this.name = "ConfigError";
  }
}

const optional = z.string().trim().min(1).optional();
const urlWith = (protocols: readonly string[]) => (v: string) => {
  try {
    return protocols.includes(new URL(v).protocol);
  } catch {
    return false;
  }
};
const isHttpUrl = urlWith(["http:", "https:"]);
const isGatewayUrl = urlWith(["ws:", "wss:", "http:", "https:"]);
const bool = z
  .enum(["true", "false", "1", "0", "yes", "no"], {
    error: "must be true or false",
  })
  .optional()
  .transform((v) => v === "true" || v === "1" || v === "yes");
const httpUrl = z
  .string({ error: "is required" })
  .trim()
  .refine((v) => {
    try {
      const u = new URL(v);
      return u.protocol === "http:" || u.protocol === "https:";
    } catch {
      return false;
    }
  }, "must be an http(s) URL");

const schema = z.object({
  IP_PORT: z.coerce
    .number({ error: "must be a port number" })
    .int({ error: "must be a port number" })
    .min(1, { error: "must be a port number" })
    .max(65535, { error: "must be a port number" })
    .default(8080),
  IP_PUBLIC_URL: httpUrl,
  IP_DATABASE_URL: z.string({ error: "is required" }).min(1, { error: "is required" }),
  IP_SESSION_SECRET: z
    .string({ error: "is required" })
    .min(32, { error: "must be at least 32 characters" }),
  IP_OIDC_ISSUER: httpUrl,
  IP_OIDC_CLIENT_ID: z.string({ error: "is required" }).trim().min(1, { error: "is required" }),
  IP_OIDC_CLIENT_SECRET: z.string({ error: "is required" }).min(1, { error: "is required" }),
  IP_OIDC_GROUPS_CLAIM: z.string().trim().min(1).default("groups"),
  IP_OIDC_OPERATOR_GROUP: optional,
  IP_OIDC_OPERATOR_SUBJECTS: z
    .string()
    .optional()
    .transform((v) =>
      (v ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s !== ""),
    ),
  IP_OIDC_ALLOW_INSECURE_HTTP: bool,
  // Keeping the operator's refresh token (spec 180 D7): nothing is stored unless asked.
  IP_OIDC_KEEP_REFRESH_TOKEN: z
    .enum(["on", "off"], {
      error: `must be "on" or "off" (see ${delegationDoc("keycloak")}#operator-sign-in)`,
    })
    .default("off"),
  IP_SESSION_TOKEN_KEY_ENV: optional,
  IP_PLAN_TTL_MINUTES: z.coerce
    .number({ error: "must be a whole number from 1 to 120" })
    .int({ error: "must be a whole number from 1 to 120" })
    .min(1, { error: "must be a whole number from 1 to 120" })
    .max(120, { error: "must be a whole number from 1 to 120" })
    .default(15),
  // The audit span export (spec 123): a YAML or JSON file of push settings (the baseline for the
  // app's own record), and whether tool arguments go with the spans. See docs/audit-export.md.
  IP_AUDIT_EXPORT_FILE: optional,
  IP_AUDIT_EXPORT_CONTENT: z
    .enum(["off", "args"], { error: 'must be "off" or "args" (see docs/audit-export.md)' })
    .default("off"),
  IP_AUDIT_READ_WINDOW_SEC: z.coerce
    .number({
      error: "must be a whole number from 0 to 86400 (0 writes every read); see docs/deploy.md",
    })
    .int({
      error: "must be a whole number from 0 to 86400 (0 writes every read); see docs/deploy.md",
    })
    .min(0, {
      error: "must be a whole number from 0 to 86400 (0 writes every read); see docs/deploy.md",
    })
    .max(86400, {
      error: "must be a whole number from 0 to 86400 (0 writes every read); see docs/deploy.md",
    })
    .default(600),
  IP_TIMEZONE: z.string().trim().min(1).default("UTC"),
  IP_HYPERVISOR: z.enum(["proxmox", "fake"], {
    error: 'must be "proxmox" or "fake"',
  }),
  IP_PVE_URL: optional,
  IP_PVE_TOKEN_ID: optional,
  // Not trimmed: whitespace is refused below (for proxmox) instead of silently dropped.
  IP_PVE_TOKEN_SECRET: z.string().min(1).optional(),
  IP_PVE_CONSOLE_USER: optional,
  // Not trimmed, like the token secret: a password may carry spaces.
  IP_PVE_CONSOLE_PASSWORD: z.string().min(1).optional(),
  IP_DISK_CEILING_GIB: z.coerce
    .number({ error: "must be a whole number of GiB, 1 or more" })
    .int({ error: "must be a whole number of GiB, 1 or more" })
    .min(1, { error: "must be a whole number of GiB, 1 or more" })
    .max(1_000_000, { error: "must be a whole number of GiB, 1 or more" })
    .optional(),
  IP_MEDIA: z.enum(["fake"], { error: 'must be "fake"' }).optional(),
  IP_MEDIA_FILE: optional,
  IP_PVE_CA_FILE: optional,
  IP_PVE_INSECURE_TLS: bool,
  IP_LLM_KIND: z.enum(["openai", "fake"], { error: 'must be "openai" or "fake"' }).optional(),
  IP_LLM_URL: optional,
  IP_LLM_API_KEY: optional,
  IP_LLM_MODEL: optional,
  IP_LLM_JUDGE_MODEL: optional,
  IP_LLM_TOOL_CALLING: bool,
  // Model providers and roles (spec 122): YAML or JSON; the old IP_LLM_* variables cannot be mixed in.
  IP_LLM_FILE: optional,
  IP_JUDGE_MIN_AGREEMENT: z.coerce
    .number({ error: "must be a number from 0 to 1" })
    .min(0, { error: "must be a number from 0 to 1" })
    .max(1, { error: "must be a number from 0 to 1" })
    .optional(),
  IP_JUDGE_MIN_TPR: z.coerce
    .number({ error: "must be a number from 0 to 1" })
    .min(0, { error: "must be a number from 0 to 1" })
    .max(1, { error: "must be a number from 0 to 1" })
    .optional(),
  IP_JUDGE_MIN_TNR: z.coerce
    .number({ error: "must be a number from 0 to 1" })
    .min(0, { error: "must be a number from 0 to 1" })
    .max(1, { error: "must be a number from 0 to 1" })
    .optional(),
  IP_AKASHIC_URL: optional,
  IP_AKASHIC_TOKEN: optional,
  IP_FAKE_SOURCE: bool,
  // The bundled app-docs wiki and its tools (spec 096, ADR-0081): on by default. `IP_APP_DOCS_DIR` and
  // `IP_APP_VERSION` are set by the image; development reads the repository's docs/help.
  IP_APP_DOCS: z
    .enum(["on", "off"], { error: 'must be "on" or "off" (see docs/deploy.md)' })
    .default("on"),
  IP_APP_DOCS_DIR: optional,
  IP_APP_VERSION: optional,
  // Other wikis of the same format the docs tools read (spec 121): a YAML or JSON file. The app's
  // own records are layered over it (Settings > Wikis). See docs/wikis.md.
  IP_WIKIS_FILE: optional,
  // MCP search/fetch sources (spec 071): a JSON file of entries; each names the variable that holds
  // its bearer token (`tokenEnv`), never the token. See docs/mcp-sources.md.
  IP_MCP_SOURCES_FILE: optional,
  // The history source (spec 070): comma-separated `owner/name` repositories, a read-only token,
  // and the API root (a GitHub Enterprise host is `https://<host>/api/v3`).
  IP_HISTORY_REPOS: optional,
  // Knowledge capture (spec 072): where lessons and decisions go (`akashic` or `fake`), and the
  // repositories a runbook change may open a draft pull request against (needs a write token).
  IP_KNOWLEDGE_STORE: z
    .enum(["akashic", "fake"], { error: 'must be "akashic" or "fake"' })
    .optional(),
  // Incidents (spec 066): minutes a critical alert group is open before it offers "Declare
  // incident", and the store postmortems are filed in (default: IP_KNOWLEDGE_STORE's).
  IP_INCIDENT_SUGGEST_AFTER_MINUTES: z.coerce
    .number({ error: "must be a whole number from 1 to 1440" })
    .int({ error: "must be a whole number from 1 to 1440" })
    .min(1, { error: "must be a whole number from 1 to 1440" })
    .max(1440, { error: "must be a whole number from 1 to 1440" })
    .default(15),
  IP_INCIDENT_KNOWLEDGE_STORE: z
    .enum(["akashic", "fake", "none"], { error: 'must be "akashic", "fake" or "none"' })
    .optional(),
  IP_CHANGE_REPOS: optional,
  // Repositories an agent may open draft fix pull requests against (spec 117); separate from
  // IP_CHANGE_REPOS. Same token as the other lists.
  IP_AGENT_PR_REPOS: optional,
  IP_AGENT_PR_DAILY_MAX: z.coerce
    .number({ error: "must be a whole number from 0 to 1000 (0 is no cap)" })
    .int({ error: "must be a whole number from 0 to 1000 (0 is no cap)" })
    .min(0, { error: "must be a whole number from 0 to 1000 (0 is no cap)" })
    .max(1000, { error: "must be a whole number from 0 to 1000 (0 is no cap)" })
    .default(10),
  IP_GITHUB_TOKEN: optional,
  IP_GITHUB_API_URL: optional,
  // The credential broker (spec 115, ADR-0101). Unset keeps today's long-lived credentials.
  IP_BROKER_PROXMOX: z
    .enum(["static", "mint", "fake"], { error: 'must be "static" or "mint"' })
    .default("static"),
  IP_BROKER_PVE_ROLE: optional,
  IP_BROKER_GITHUB: z
    .enum(["static", "app", "fake"], { error: 'must be "static" or "app"' })
    .default("static"),
  IP_BROKER_GITHUB_APP_ID: optional,
  IP_BROKER_GITHUB_APP_KEY_FILE: optional,
  IP_BROKER_GITHUB_INSTALLATION_ID: optional,
  IP_VAULTWARDEN_SERVE_URL: optional,
  IP_BROKER_ROOT_PROXMOX: optional,
  IP_BROKER_ROOT_GITHUB: optional,
  // Golden sets of a deployment (spec 068): comma-separated `name=path` pairs. Each path is a
  // golden set JSON file outside the repo; the name must equal the file's own `name`. Checked at
  // start-up; changing a file takes a restart. Example: IP_EVAL_SETS=site=/etc/ip/evals/site.json
  IP_EVAL_SETS: optional,
  IP_FAKE_SOURCE_CONTROL_PORT: z.coerce
    .number({ error: "must be a port number" })
    .int({ error: "must be a port number" })
    .min(1, { error: "must be a port number" })
    .max(65535, { error: "must be a port number" })
    .optional(),
  IP_SOURCE_DEADLINE_MS: z.coerce
    .number({ error: "must be a whole number from 100 to 60000" })
    .int({ error: "must be a whole number from 100 to 60000" })
    .min(100, { error: "must be a whole number from 100 to 60000" })
    .max(60000, { error: "must be a whole number from 100 to 60000" })
    .default(4000),
  IP_ENGINE_UNREACHABLE_AFTER: z.coerce
    .number({ error: "must be a whole number of 1 or more" })
    .int({ error: "must be a whole number of 1 or more" })
    .min(1, { error: "must be a whole number of 1 or more" })
    .max(1000, { error: "must be a whole number from 1 to 1000" })
    .default(3),
  IP_ENGINE_SLOW_FRACTION: z.coerce
    .number({ error: "must be a number above 0 and up to 1" })
    .gt(0, { error: "must be a number above 0 and up to 1" })
    .max(1, { error: "must be a number above 0 and up to 1" })
    .default(0.5),
  IP_QA_MAX_TURNS: z.coerce
    .number({ error: "must be a whole number from 1 to 100" })
    .int({ error: "must be a whole number from 1 to 100" })
    .min(1, { error: "must be a whole number from 1 to 100" })
    .max(100, { error: "must be a whole number from 1 to 100" })
    .default(10),
  IP_QA_JUDGE_MAX_TOKENS: z.coerce
    .number({ error: "must be a whole number from 16 to 4096" })
    .int({ error: "must be a whole number from 16 to 4096" })
    .min(16, { error: "must be a whole number from 16 to 4096" })
    .max(4096, { error: "must be a whole number from 16 to 4096" })
    .default(256),
  IP_RUNTIME: z.enum(["fake"], { error: 'must be "fake"' }).optional(),
  IP_RUNTIME_HOSTS_FILE: optional,
  IP_AGENT_RUNTIME: z
    .enum(["fake", "paperclip", "openclaw"], { error: "must be fake, paperclip or openclaw" })
    .optional(),
  // Paperclip (spec 079 D2): a REST server of issues assigned to agents in a company.
  IP_PAPERCLIP_URL: optional,
  IP_PAPERCLIP_API_KEY: optional,
  IP_PAPERCLIP_COMPANY: optional,
  IP_PAPERCLIP_PROJECT: optional,
  IP_PAPERCLIP_AGENT: optional,
  IP_PAPERCLIP_FIXTURE_PORT: z.coerce
    .number({ error: "must be a port number" })
    .int({ error: "must be a port number" })
    .min(1, { error: "must be a port number" })
    .max(65535, { error: "must be a port number" })
    .optional(),
  // OpenClaw (spec 079 D3): a gateway that speaks a WebSocket protocol.
  IP_OPENCLAW_URL: optional,
  IP_OPENCLAW_TOKEN: optional,
  IP_OPENCLAW_AGENT: optional,
  IP_AGENT_POLL_SECONDS: z.coerce
    .number({ error: "must be a whole number from 1 to 60" })
    .int({ error: "must be a whole number from 1 to 60" })
    .min(1, { error: "must be a whole number from 1 to 60" })
    .max(60, { error: "must be a whole number from 1 to 60" })
    .default(2),
  // A document is a runbook when this text (case-insensitive) is in its title or path (spec 053 D5).
  IP_RUNBOOK_MATCH: z.string().trim().min(1).max(100).default("runbook"),
  IP_RUNTIME_POLL_SECONDS: z.coerce
    .number({ error: "must be a whole number from 5 to 3600" })
    .int({ error: "must be a whole number from 5 to 3600" })
    .min(5, { error: "must be a whole number from 5 to 3600" })
    .max(3600, { error: "must be a whole number from 5 to 3600" })
    .default(30),
  IP_PLUGINS_FILE: optional,
  IP_PLUGIN_EXAMPLE_PORT: optional,
  IP_HEALTH: z.enum(["fake"], { error: 'must be "fake"' }).optional(),
  IP_HEALTH_SOURCES_FILE: optional,
  IP_HEALTH_POLL_SECONDS: z.coerce
    .number({ error: "must be a whole number from 5 to 3600" })
    .int({ error: "must be a whole number from 5 to 3600" })
    .min(5, { error: "must be a whole number from 5 to 3600" })
    .max(3600, { error: "must be a whole number from 5 to 3600" })
    .default(60),
  // Metrics history for learned detectors (spec 130): a JSON list of instances or a short form
  // such as `hypervisor,beszel,rollup`; and the days the rollup keeps its hourly points.
  IP_HISTORY: optional,
  IP_HISTORY_ROLLUP_DAYS: z.coerce
    .number({ error: "must be a whole number from 1 to 400" })
    .int({ error: "must be a whole number from 1 to 400" })
    .min(1, { error: "must be a whole number from 1 to 400" })
    .max(400, { error: "must be a whole number from 1 to 400" })
    .default(42),
  IP_LOGS: z.enum(["fake"], { error: 'must be "fake"' }).optional(),
  IP_LOGS_FILE: optional,
  IP_MCP_UPSTREAMS: z.enum(["fake"], { error: 'must be "fake"' }).optional(),
  IP_MCP_UPSTREAMS_FILE: optional,
  // One image, three roles (spec 171 D6): `all` runs both halves in this process.
  IP_ROLE: z
    .enum(ROLES, { error: `must be "all", "app" or "gateway" (see ${ROLES_DOC})` })
    .default("all"),
  IP_GATEWAY_URL: optional,
  IP_GATEWAY_TOKEN_ENV: z
    .string()
    .trim()
    .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, {
      error: `must be the name of an environment variable (see ${ROLES_DOC})`,
    })
    .default("IP_GATEWAY_TOKEN"),
  IP_GATEWAY_TIMEOUT_MS: z.coerce
    .number({ error: "must be a whole number of milliseconds from 100 to 120000" })
    .int({ error: "must be a whole number of milliseconds from 100 to 120000" })
    .min(100, { error: "must be a whole number of milliseconds from 100 to 120000" })
    .max(120_000, { error: "must be a whole number of milliseconds from 100 to 120000" })
    .default(10_000),
  // Tool search, rate limits (spec 178): nothing is on by assumption.
  IP_GATEWAY_TOOL_SEARCH: z
    .enum(["on", "off"], { error: `must be "on" or "off" (see ${SEARCH_DOC})` })
    .default("off"),
  IP_GATEWAY_TOOL_SEARCH_ADAPTER: z
    .enum(TOOL_SEARCH_ADAPTERS, {
      error: `must be "lexical", "embeddings" or "fake" (see ${SEARCH_DOC})`,
    })
    .optional(),
  IP_GATEWAY_EMBED_URL: optional,
  IP_GATEWAY_EMBED_MODEL: optional,
  IP_GATEWAY_EMBED_KEY_ENV: optional,
  IP_GATEWAY_RATE_PER_CALLER: z.coerce
    .number({
      error: `must be a whole number of calls a minute from 1 to 100000 (see ${RATE_DOC})`,
    })
    .int({ error: `must be a whole number of calls a minute from 1 to 100000 (see ${RATE_DOC})` })
    .min(1, {
      error: `must be a whole number of calls a minute from 1 to 100000 (see ${RATE_DOC})`,
    })
    .max(100_000, {
      error: `must be a whole number of calls a minute from 1 to 100000 (see ${RATE_DOC})`,
    })
    .optional(),
  IP_GATEWAY_RATE_PER_UPSTREAM: z.coerce
    .number({
      error: `must be a whole number of calls a minute from 1 to 100000 (see ${RATE_DOC})`,
    })
    .int({ error: `must be a whole number of calls a minute from 1 to 100000 (see ${RATE_DOC})` })
    .min(1, {
      error: `must be a whole number of calls a minute from 1 to 100000 (see ${RATE_DOC})`,
    })
    .max(100_000, {
      error: `must be a whole number of calls a minute from 1 to 100000 (see ${RATE_DOC})`,
    })
    .optional(),
  // OAuth callers (spec 180 D1): nothing is on by assumption.
  IP_GATEWAY_OAUTH: z
    .enum(["on", "off"], { error: `must be "on" or "off" (see ${OAUTH_DOC})` })
    .default("off"),
  IP_GATEWAY_OAUTH_ISSUER: optional,
  IP_GATEWAY_OAUTH_AUDIENCE: optional,
  IP_GATEWAY_OAUTH_JWKS_URL: optional,
  IP_GATEWAY_OAUTH_UPSTREAMS_CLAIM: optional,
  IP_GATEWAY_OAUTH_SCOPES: optional,
  // Delegated credentials (spec 180): nothing is on by assumption; a comma list names the adapters.
  IP_DELEGATION_ADAPTERS: optional,
  IP_DELEGATION_KEYCLOAK_URL: optional,
  IP_DELEGATION_KEYCLOAK_CLIENT_ID: optional,
  IP_DELEGATION_KEYCLOAK_CLIENT_SECRET_ENV: optional,
  IP_DELEGATION_KEYCLOAK_MODE: z
    .enum(["standard", "jwt-grant"], {
      error: `must be "standard" or "jwt-grant" (see ${delegationDoc("keycloak")})`,
    })
    .default("standard"),
  IP_DELEGATION_KEYCLOAK_TIMEOUT_MS: z.coerce
    .number({
      error: `must be a whole number of milliseconds from 100 to 60000 (see ${delegationDoc("keycloak")})`,
    })
    .int({
      error: `must be a whole number of milliseconds from 100 to 60000 (see ${delegationDoc("keycloak")})`,
    })
    .min(100, {
      error: `must be a whole number of milliseconds from 100 to 60000 (see ${delegationDoc("keycloak")})`,
    })
    .max(60_000, {
      error: `must be a whole number of milliseconds from 100 to 60000 (see ${delegationDoc("keycloak")})`,
    })
    .default(5000),
  IP_DELEGATION_KEYCLOAK_AGENT_CLIENTS: optional,
  IP_DELEGATION_SIGNING_KEY_ENV: optional,
  IP_DELEGATION_SIGNING_KEY: z
    .enum(["ephemeral"], { error: `must be "ephemeral" (see ${delegationDoc("self-issued")})` })
    .optional(),
  IP_STORAGE: z.enum(["fake"], { error: 'must be "fake"' }).optional(),
  IP_STORAGE_FILE: optional,
  IP_HOUSEKEEPING: z.enum(["proxmox", "fake"], { error: 'must be "proxmox" or "fake"' }).optional(),
  IP_HOUSEKEEPING_WEAROUT_PCT: z.coerce
    .number({ error: "must be a whole percent from 1 to 100" })
    .int({ error: "must be a whole percent from 1 to 100" })
    .min(1, { error: "must be a whole percent from 1 to 100" })
    .max(100, { error: "must be a whole percent from 1 to 100" })
    .default(80),
  IP_HOUSEKEEPING_SECURITY_GRACE_DAYS: z.coerce
    .number({ error: "must be a whole number of days from 0 to 365" })
    .int({ error: "must be a whole number of days from 0 to 365" })
    .min(0, { error: "must be a whole number of days from 0 to 365" })
    .max(365, { error: "must be a whole number of days from 0 to 365" })
    .default(7),
  IP_EXPIRY: z.enum(["fake"], { error: 'must be "fake"' }).optional(),
  IP_EXPIRY_FILE: optional,
  IP_ALERTS: z.enum(["fake"], { error: 'must be "fake"' }).optional(),
  IP_ALERTS_FILE: optional,
  IP_HYGIENE: z.enum(["fake", "ssh"], { error: 'must be "fake" or "ssh"' }).optional(),
  IP_HYGIENE_HOSTS_FILE: optional,
  IP_RUNBOOK_COMMANDS: z.enum(["fake", "ssh"], { error: 'must be "fake" or "ssh"' }).optional(),
  IP_KNOWLEDGE_GRAPH: z.enum(["fake"], { error: 'must be "fake"' }).optional(),
  IP_CERT_RENEWAL: z.enum(["fake", "file"], { error: 'must be "fake" or "file"' }).optional(),
  IP_CERT_RENEWAL_FILE: optional,
  IP_DISCOVERY: z.enum(["fake"], { error: 'must be "fake"' }).optional(),
  IP_DISCOVERY_FILE: optional,
  IP_DRILL: z.enum(["fake", "proxmox"], { error: 'must be "fake" or "proxmox"' }).optional(),
  IP_DRILL_VMID_RANGE: optional,
  IP_DRILL_NODE: optional,
  IP_DRILL_STORAGE: optional,
  IP_DRILL_POOL: optional,
  IP_DRILL_MEMORY_MIB: optional,
  IP_DRILL_RESTORE_TIMEOUT_MIN: optional,
  IP_DRILLS_FILE: optional,
  IP_DRILL_ARCHIVE: z.enum(["fake", "ssh"], { error: 'must be "fake" or "ssh"' }).optional(),
  IP_DRILL_ARCHIVE_HOST: optional,
  IP_DRILL_ARCHIVE_BASE: optional,
  IP_DRILL_ARCHIVE_MAX_GB: optional,
  IP_CATALOG: z
    .enum(["akashic", "file", "fake"], {
      error: 'must be "akashic", "file" or "fake"',
    })
    .optional(),
  IP_CATALOG_FILE: optional,
  IP_DESIRED_STATE: z.enum(["fake"], { error: 'must be "fake"' }).optional(),
  IP_DESIRED_STATE_FILE: optional,
  IP_SECRETS: z.enum(["fake"], { error: 'must be "fake"' }).optional(),
  IP_SECRETS_FILE: optional,
  IP_DEPLOY: z.enum(["fake"], { error: 'must be "fake"' }).optional(),
  IP_DEPLOY_FILE: optional,
  IP_IAC: z.enum(["fake"], { error: 'must be "fake"' }).optional(),
  IP_IAC_FILE: optional,
  IP_NETWORK: z.enum(["fake"], { error: 'must be "fake"' }).optional(),
  IP_NETWORK_FILE: optional,
  IP_IMAGE_UPDATES: z.enum(["fake"], { error: 'must be "fake"' }).optional(),
  IP_IMAGE_UPDATES_FILE: optional,
  IP_DEPENDENCY_SOURCES: optional,
  IP_BACKUP_SUBJECTS_FILE: optional,
  IP_BACKUP_ARCHIVE_DIR: optional,
  IP_BACKUP_REFRESH_SEC: z.coerce
    .number({ error: "must be a whole number from 30 to 3600" })
    .int({ error: "must be a whole number from 30 to 3600" })
    .min(30, { error: "must be a whole number from 30 to 3600" })
    .max(3600, { error: "must be a whole number from 30 to 3600" })
    .default(300),
  IP_BACKUP_VERIFY_BYTES: z.coerce
    .number({ error: "must be a whole number of bytes, 0 or more" })
    .int({ error: "must be a whole number of bytes, 0 or more" })
    .min(0, { error: "must be a whole number of bytes, 0 or more" })
    .default(2147483648),
  IP_BACKUP_PROOF_MAX_AGE_DAYS: z.coerce
    .number({ error: "must be a whole number from 1 to 3650" })
    .int({ error: "must be a whole number from 1 to 3650" })
    .min(1, { error: "must be a whole number from 1 to 3650" })
    .max(3650, { error: "must be a whole number from 1 to 3650" })
    .default(180),
  IP_SAFETY_SNAPSHOT_KEEP: z.coerce
    .number({ error: "must be a whole number from 1 to 50" })
    .int({ error: "must be a whole number from 1 to 50" })
    .min(1, { error: "must be a whole number from 1 to 50" })
    .max(50, { error: "must be a whole number from 1 to 50" })
    .default(3),
  IP_SAFETY_SNAPSHOT_MAX_AGE_DAYS: z.coerce
    .number({ error: "must be a whole number from 1 to 3650" })
    .int({ error: "must be a whole number from 1 to 3650" })
    .min(1, { error: "must be a whole number from 1 to 3650" })
    .max(3650, { error: "must be a whole number from 1 to 3650" })
    .default(30),
  IP_BACKUP_VM_STORAGE: optional,
  IP_BACKUP_SKIP_FILE: optional,
  // Authorization (spec 113): the engine, extra policies and seed bindings.
  IP_AUTHZ: z.enum(["legacy", "cedar"], { error: "must be legacy or cedar" }).default("legacy"),
  IP_AUTHZ_POLICY_FILE: optional,
  IP_AUTHZ_BINDINGS_FILE: optional,
  // The guard (spec 173): adapters, their keys and the failure mode of each stage.
  ...guardEnvShape,
  IP_BACKUP_FLEECING_STORAGE: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/, {
      error: "must be a storage id: letters, digits, . - _, at most 100 characters",
    })
    .optional(),
  IP_BACKUP_COMPRESS: z
    .enum(["zstd", "gzip", "lzo", "none"], {
      error: "must be one of zstd, gzip, lzo, none (see docs/backups.md)",
    })
    .default("zstd"),
  IP_BACKUP_WARN_SIZE_GB: z.coerce
    .number({ error: "must be a number from 0 to 100000 (0 turns the warning off)" })
    .min(0, { error: "must be a number from 0 to 100000 (0 turns the warning off)" })
    .max(100000, { error: "must be a number from 0 to 100000 (0 turns the warning off)" })
    .default(200),
  IP_BACKUP_STEP_DEADLINE_MIN: z.coerce
    .number({ error: "must be a whole number from 15 to 1440" })
    .int({ error: "must be a whole number from 15 to 1440" })
    .min(15, { error: "must be a whole number from 15 to 1440" })
    .max(1440, { error: "must be a whole number from 15 to 1440" })
    .default(240),
  NODE_ENV: z.string().optional(),
});

/** The declared list (research R5). Strict, so a misspelled key is an error, not a silent default. */
const subjectsFileSchema = z
  .object({
    defaults: z
      .object({
        intervalHours: z.number().positive().finite(),
        graceRatio: z.number().min(0).max(1),
      })
      .strict()
      .default({ intervalHours: 24, graceRatio: 0.5 }),
    services: z
      .array(
        z
          .object({
            name: z.string().min(1),
            intervalHours: z.number().positive().finite().optional(),
            notBackedUp: z.string().min(1).optional(),
          })
          .strict(),
      )
      .default([]),
  })
  .strict()
  .refine((v) => new Set(v.services.map((x) => x.name)).size === v.services.length, {
    message: "service names must be unique",
  });

const hostName = z
  .string()
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9_.-]*$/,
    "must start with a letter or digit and use only letters, digits, _ . -",
  );
const hostFile = z.string().min(1);
/**
 * The runtime hosts file (research R7). Strict, so a misspelled key (or a `without` capability
 * toggle, which the file does not offer) is an error. Tokens never appear here: `tokenEnv` names
 * the environment variable that holds one.
 */
const runtimeHostsFileSchema = z
  .array(
    z
      .object({
        name: hostName,
        kind: z.enum(["docker", "fake"], {
          error: 'must be "docker" or "fake"',
        }),
        url: z.string().optional(),
        vmid: z.number().int().positive().optional(),
        tokenEnv: z
          .string()
          .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "must be an environment variable name")
          .optional(),
        caFile: hostFile.optional(),
        certFile: hostFile.optional(),
        keyFile: hostFile.optional(),
      })
      .strict(),
  )
  .min(1, "must list at least one host");

/**
 * The media servers file (spec 062). Strict. API keys never appear here: `tokenEnv` names the
 * environment variable that holds one.
 */
const mediaServersFileSchema = z
  .array(
    z
      .object({
        name: hostName,
        kind: z.enum(["emby", "fake"], { error: 'must be "emby" or "fake"' }),
        url: z.string().optional(),
        tokenEnv: z
          .string()
          .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "must be an environment variable name")
          .optional(),
        entity: z
          .string()
          .regex(
            /^(vm:[1-9][0-9]*|stack:[^/\s]+\/[^/\s]+)$/,
            "entity must be vm:<vmid> or stack:<host>/<stack>",
          ),
      })
      .strict(),
  )
  .min(1, "must list at least one server");

/**
 * The desired-state sources file (spec 056). Strict, so a misspelled key is an error, not a silent
 * default. Adapter-specific rules (required keys, keys an adapter does not use) are checked after.
 */
const desiredStateFileSchema = z
  .object({
    sources: z
      .array(
        z
          .object({
            id: z
              .string()
              .regex(
                /^[A-Za-z0-9][A-Za-z0-9_.-]*$/,
                "must start with a letter or digit and use only letters, digits, _ . -",
              ),
            adapter: z.enum(["iac-dir", "catalog", "fake"], {
              error: 'must be "iac-dir", "catalog" or "fake"',
            }),
            role: z
              .enum(["declared", "on-host"], { error: 'must be "declared" or "on-host"' })
              .optional(),
            root: z.string().min(1).optional(),
            patterns: z.array(z.string()).optional(),
            hosts: z.record(z.string().min(1), z.string().min(1)).optional(),
            host: hostName.optional(),
          })
          .strict(),
      )
      .min(1, "must list at least one source"),
  })
  .strict();

const DESIRED_STATE_DOC = "docs/desired-state.md";

/**
 * The secrets file (spec 057). Strict, so a misspelled key is an error. No key holds a value: a
 * bearer token is named by `tokenEnv`, never written here.
 */
const secretsFileSchema = z
  .object({
    sources: z
      .array(
        z
          .object({
            id: z
              .string()
              .regex(
                /^[A-Za-z0-9][A-Za-z0-9_.-]*$/,
                "must start with a letter or digit and use only letters, digits, _ . -",
              ),
            adapter: z.enum(["stack-refs", "vaultwarden", "fake"], {
              error: 'must be "stack-refs", "vaultwarden" or "fake"',
            }),
            url: z.string().min(1).optional(),
            tokenEnv: z
              .string()
              .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "must be an environment variable name")
              .optional(),
            keyPatterns: z.array(z.string().min(1)).min(1).optional(),
            secretPaths: z.array(z.string().min(1)).min(1).optional(),
          })
          .strict(),
      )
      .min(1, "must list at least one source"),
    mappings: z
      .array(z.object({ ref: z.string().min(1), entry: z.string().min(1) }).strict())
      .default([]),
    rotation: z
      .array(
        z
          .object({
            match: z.string().min(1),
            rotateEveryDays: z
              .number({ error: "must be a whole number of days, 1 or more" })
              .int({ error: "must be a whole number of days, 1 or more" })
              .positive({ error: "must be a whole number of days, 1 or more" }),
            runbook: z.string().min(1).optional(),
          })
          .strict(),
      )
      .default([]),
  })
  .strict();

const SECRETS_DOC = "docs/secrets.md";

const DEPLOY_DOC = "docs/deploy-runners.md";

const IAC_DOC = "docs/iac-runners.md";
const PROVISIONING_DOC = "docs/provisioning.md";
const DRIFT_CHECKS_DOC = "docs/drift-checks.md";

const envName = z
  .string()
  .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "must be an environment variable name");
const argList = z.array(z.string().min(1, "must not be empty"));

/**
 * The deploy file (spec 058). Strict, so a misspelled key is an error. No key holds a value: a
 * token or key is named by `tokenEnv` or `keyFile`, never written here. Which keys each runner kind
 * may use is checked after parsing.
 */
const deployFileSchema = z
  .object({
    runners: z
      .array(
        z
          .object({
            id: z
              .string()
              .regex(
                /^[A-Za-z0-9][A-Za-z0-9_.-]*$/,
                "must start with a letter or digit and use only letters, digits, _ . -",
              ),
            kind: z.enum(["ansible", "compose", "script", "fake"], {
              error: 'must be "ansible", "compose", "script" or "fake"',
            }),
            stacks: z.array(z.string().min(1)).min(1, "must list at least one glob"),
            command: argList.min(1, "must not be empty").optional(),
            args: argList.optional(),
            env: z.array(envName).optional(),
            tokenEnv: z.union([envName, z.array(envName)]).optional(),
            redact: z.array(z.string().min(1)).optional(),
            deadlineSec: z
              .number({ error: "must be a whole number of seconds from 1 to 86400" })
              .int({ error: "must be a whole number of seconds from 1 to 86400" })
              .min(1, { error: "must be a whole number of seconds from 1 to 86400" })
              .max(86400, { error: "must be a whole number of seconds from 1 to 86400" })
              .optional(),
            keyFile: z.string().min(1).optional(),
            cwd: z.string().min(1).optional(),
            previews: z.array(z.enum(["check-diff"], { error: 'must be "check-diff"' })).optional(),
            playbook: z.string().min(1).optional(),
            inventory: z.string().min(1).optional(),
            extraVars: z.string().min(1).optional(),
            stdoutCallback: z
              .string()
              .regex(/^[A-Za-z0-9_.:-]+$/, "must be a callback name such as json_lines")
              .optional(),
            transport: argList.optional(),
            directory: z.string().min(1).optional(),
            deployArgs: argList.optional(),
            dryRunArgs: argList.optional(),
          })
          .strict(),
      )
      .min(1, "must list at least one runner"),
  })
  .strict();

/** Keys each runner kind uses besides the ones every kind but `fake` shares. */
const DEPLOY_KIND_KEYS = {
  ansible: ["command", "args", "playbook", "inventory", "extraVars", "stdoutCallback", "previews"],
  compose: ["command", "transport", "directory", "deployArgs"],
  script: ["command", "args", "dryRunArgs"],
  fake: [],
} as const;
const DEPLOY_COMMON_KEYS = ["env", "tokenEnv", "redact", "deadlineSec", "keyFile", "cwd"] as const;

const whole = (what: string) => ({ error: `must be a whole number of ${what}` });

/**
 * The IaC file (spec 073). Strict, so a misspelled key is an error. No key holds a value: the
 * tool's credentials are named by `env` and read from the deployment's environment. Which keys an
 * adapter may use is checked after parsing.
 */
const iacFileSchema = z
  .object({
    workspaces: z
      .array(
        z
          .object({
            id: z
              .string()
              .regex(
                /^[A-Za-z0-9][A-Za-z0-9_.-]*$/,
                "must start with a letter or digit and use only letters, digits, _ . -",
              ),
            adapter: z.enum(["terraform", "fake"], { error: 'must be "terraform" or "fake"' }),
            root: z.string().min(1, "must not be empty").optional(),
            binary: z
              .string()
              .regex(/^[\w./+@-]+$/, "must be a program name or path such as terraform or tofu")
              .refine((b) => !b.startsWith("-"), "must not start with -")
              .optional(),
            varFiles: argList.optional(),
            env: z.array(envName).optional(),
            timeoutSec: z
              .number(whole("seconds from 1 to 86400"))
              .int(whole("seconds from 1 to 86400"))
              .min(1, whole("seconds from 1 to 86400"))
              .max(86400, whole("seconds from 1 to 86400"))
              .optional(),
            applyTimeoutSec: z
              .number(whole("seconds from 1 to 86400"))
              .int(whole("seconds from 1 to 86400"))
              .min(1, whole("seconds from 1 to 86400"))
              .max(86400, whole("seconds from 1 to 86400"))
              .optional(),
            copyExclude: z
              .array(
                z
                  .string()
                  .min(1, "must not be empty")
                  .refine(
                    (n) => !n.includes("/") && n !== "..",
                    "must be a file or directory name",
                  ),
              )
              .optional(),
          })
          .strict(),
      )
      .default([]),
    terraform: z
      .object({
        apply: z.boolean({ error: "must be true or false" }).default(false),
        planTtlSec: z
          .number(whole("seconds from 1 to 86400"))
          .int(whole("seconds from 1 to 86400"))
          .min(1, whole("seconds from 1 to 86400"))
          .max(86400, whole("seconds from 1 to 86400"))
          .optional(),
        planDir: z.string().min(1, "must not be empty").optional(),
      })
      .strict()
      .default({ apply: false }),
    /** Provisioning profiles; each is checked on its own so a problem names its profile. */
    profiles: z.array(z.unknown()).default([]),
    reconcile: z
      .array(
        z
          .string()
          .regex(/^[^/\s]+\/[^/\s]+$/, "must be host/stack, such as docker-example-01/shop"),
      )
      .default([]),
  })
  .strict();

/** Keys an adapter may use besides `id` and `adapter`. */
const IAC_ADAPTER_KEYS = {
  terraform: ["root", "binary", "varFiles", "env", "timeoutSec", "applyTimeoutSec", "copyExclude"],
  fake: [],
} as const;

/**
 * The hygiene hosts file (spec 048). Strict. The private key never appears here: `identityEnv`
 * names the environment variable that holds it (or the path of a file that does). An optional
 * `patch` entry (spec 063) names the patch account the same way.
 */
const hygieneHostsFileSchema = z
  .array(
    z
      .object({
        entity: z.string().regex(HOST_ENTITY_PATTERN, "must be vm:<vmid> or node:<name>"),
        address: z.string().min(1, "must not be empty"),
        port: z.number().int().min(1).max(65535).default(22),
        user: z.string().min(1, "must not be empty"),
        identityEnv: z
          .string()
          .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "must be an environment variable name"),
        knownHostsPath: z.string().min(1, "must not be empty"),
        sudo: z.boolean().default(false),
        patch: z
          .object({
            user: z.string().min(1, "must not be empty"),
            identityEnv: z
              .string()
              .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "must be an environment variable name"),
          })
          .strict()
          .optional(),
        drill: z
          .object({
            user: z.string().min(1, "must not be empty"),
            identityEnv: z
              .string()
              .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "must be an environment variable name"),
          })
          .strict()
          .optional(),
        runbook: z
          .object({
            user: z.string().min(1, "must not be empty"),
            identityEnv: z
              .string()
              .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "must be an environment variable name"),
          })
          .strict()
          .optional(),
      })
      .strict(),
  )
  .min(1, "must list at least one target");

/**
 * The drill declarations file (spec 049 D3). Strict, so a misspelled key is an error. Checks are
 * data only; nothing here is a credential.
 */
const DRILL_DOCS = "docs/restore-drills.md";
const ARCHIVE_DOCS = `see ${DRILL_DOCS}, "Archive drills"`;
const docsFor = (kind: string): string =>
  `see ${DRILL_DOCS}, "${kind === "command" ? "Command" : kind === "http" ? "HTTP" : kind === "database" ? "Database" : "In-guest"} checks"`;

// biome-ignore lint/suspicious/noControlCharactersInRegex: refusing control characters is the point
const NO_CONTROL = /^[^\u0000-\u001f]+$/;
const regexText = z
  .string()
  .min(1, "must not be empty")
  .max(200, "must be at most 200 characters")
  .refine((v) => {
    try {
      new RegExp(v);
      return true;
    } catch {
      return false;
    }
  }, "must be a valid regular expression");
const secondsField = (lo: number, hi: number) =>
  z
    .number()
    .int()
    .min(lo, `must be a whole number from ${lo} to ${hi}`)
    .max(hi, `must be a whole number from ${lo} to ${hi}`);
const userName = z.string().regex(/^[a-z_][a-z0-9_-]{0,31}$/, "must be a local user name");
const execCommon = {
  required: z.boolean().optional(),
  retrySec: secondsField(0, 3600).optional(),
  timeoutSec: secondsField(1, 600).optional(),
};
const secretRef = z
  .object({
    env: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "must be an environment variable name"),
  })
  .strict();
const drillHttpUrl = z.string().superRefine((v, ctx) => {
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    ctx.addIssue({ code: "custom", message: "must be a URL such as http://localhost:8080/health" });
    return;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    ctx.addIssue({ code: "custom", message: "must start with http:// or https://" });
  } else if (!LOCAL_HTTP_HOSTS.includes(u.hostname === "::1" ? "[::1]" : u.hostname)) {
    ctx.addIssue({
      code: "custom",
      message: "must name the guest itself: localhost, 127.0.0.1 or [::1]",
    });
  } else if (u.username !== "" || u.password !== "") {
    ctx.addIssue({ code: "custom", message: "must not hold a user name or password" });
  }
});

const commandCheck = z
  .object({
    kind: z.literal("command"),
    ...execCommon,
    argv: z
      .array(
        z
          .string()
          .min(1, "an argument must not be empty")
          .max(2048)
          // biome-ignore lint/suspicious/noControlCharactersInRegex: refusing NUL is the point
          .regex(/^[^\u0000]+$/, "must not contain NUL"),
      )
      .min(1, "must list the program and its arguments")
      .max(64, "must list at most 64 arguments"),
    runAs: userName.optional(),
    exitCode: secondsField(0, 255).optional(),
    stdoutMatches: regexText.optional(),
  })
  .strict();
const httpCheck = z
  .object({
    kind: z.literal("http"),
    ...execCommon,
    url: drillHttpUrl,
    status: z.number().int().min(100).max(599).optional(),
    bodyMatches: regexText.optional(),
  })
  .strict();
const databaseCheck = z
  .object({
    kind: z.literal("database"),
    ...execCommon,
    engine: z.string().refine((v) => DATABASE_ENGINES.includes(v), {
      error: `must be one of: ${DATABASE_ENGINES.join(", ")}`,
    }),
    database: z
      .string()
      .min(1)
      .max(1024)
      .regex(NO_CONTROL, "must not contain control characters")
      .optional(),
    user: z
      .string()
      .min(1)
      .max(63)
      .regex(/^[A-Za-z0-9_.@-]+$/, "must be a login name")
      .optional(),
    query: z.string().min(1, "must not be empty").max(4000, "must be at most 4000 characters"),
    runAs: userName.optional(),
    secret: secretRef.optional(),
    rowsAtLeast: z.number().int().min(0).max(1_000_000).optional(),
    valueMatches: regexText.optional(),
  })
  .strict()
  .superRefine((c, ctx) => {
    if (c.engine === "sqlite" && c.database === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["database"],
        message: "sqlite needs the database file path",
      });
    }
    if (c.engine === "sqlite" && c.secret !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["secret"],
        message: "sqlite has no password; remove the secret",
      });
    }
    if (c.rowsAtLeast !== undefined && c.valueMatches !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["valueMatches"],
        message: "choose rowsAtLeast or valueMatches, not both",
      });
    }
  });

const drillCheckSchema = z.discriminatedUnion("kind", [commandCheck, httpCheck, databaseCheck], {
  error: 'kind must be "command", "http" or "database"',
});

const drillsFileSchema = z.array(
  z
    .object({
      subject: z
        .string()
        .regex(
          /^(vm:[1-9][0-9]*|service:[A-Za-z0-9][A-Za-z0-9._-]{0,127})$/,
          "must be vm:<vmid> or service:<name>",
        ),
      bootTimeoutSec: z
        .number()
        .int()
        .min(10, "must be a whole number from 10 to 3600")
        .max(3600, "must be a whole number from 10 to 3600")
        .default(300),
      files: z
        .array(
          z
            .object({
              path: z
                .string()
                .min(1, "must not be empty")
                .max(1024, "must be at most 1024 characters")
                .regex(NO_CONTROL, "must not contain control characters"),
              sha256: z
                .string()
                .regex(/^[0-9a-fA-F]{64}$/, "must be 64 hexadecimal characters")
                .transform((v) => v.toLowerCase())
                .optional(),
            })
            .strict(),
        )
        .max(50, "must list at most 50 files")
        .default([]),
      checks: z.array(drillCheckSchema).max(30, "must list at most 30 checks").default([]),
    })
    .strict()
    .superRefine((d, ctx) => {
      d.checks.forEach((c, i) => {
        if (c.retrySec !== undefined && c.retrySec > d.bootTimeoutSec) {
          ctx.addIssue({
            code: "custom",
            path: ["checks", i, "retrySec"],
            message: `must not be above the subject's bootTimeoutSec (${d.bootTimeoutSec})`,
          });
        }
      });
    }),
);

/** Parses an optional whole number within bounds, or returns the rule it breaks. */
const parseWholeNumber = (
  text: string | undefined,
  min: number,
  max: number,
): number | null | string => {
  if (text === undefined) return null;
  if (!/^\d+$/.test(text.trim())) return `must be a whole number from ${min} to ${max}`;
  const n = Number(text.trim());
  if (n < min || n > max) return `must be a whole number from ${min} to ${max}`;
  return n;
};

/** Parses "a-b" into an inclusive range, or returns the rule it breaks. */
const parseVmidRange = (text: string): DrillVmidRange | string => {
  const m = /^(\d+)-(\d+)$/.exec(text.trim());
  if (!m) return "must be a range of VM ids such as 9900-9949";
  const from = Number(m[1]);
  const to = Number(m[2]);
  if (from < 100 || to > 999_999_999) return "VM ids must be from 100 to 999999999";
  if (from > to) return "the first id must not be above the last";
  if (to - from + 1 > 1000) return "must hold at most 1000 ids";
  return { from, to };
};

/** Parses and checks the drill declarations file; problems name the file, the subject and the rule. */
const readDrillDeclarations = (
  file: string,
  read: ReadSecretFile,
  problems: string[],
): DrillSubjectEntry[] | null => {
  const start = problems.length;
  const add = (where: string, msg: string) =>
    problems.push(`IP_DRILLS_FILE: ${file}: ${where}${msg}`);
  let raw: unknown;
  try {
    raw = JSON.parse(read(file));
  } catch (err) {
    add("", `the file ${err instanceof SyntaxError ? "is not valid JSON" : "cannot be read"}`);
    return null;
  }
  const parsed = drillsFileSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const i = issue.path[0];
      const entry = typeof i === "number" && Array.isArray(raw) ? (raw[i] as unknown) : undefined;
      const nm =
        entry &&
        typeof entry === "object" &&
        typeof (entry as { subject?: unknown }).subject === "string"
          ? ` "${(entry as { subject: string }).subject}"`
          : "";
      if (
        typeof i === "number" &&
        issue.path[1] === "checks" &&
        typeof issue.path[2] === "number"
      ) {
        // A check problem names the subject, the check index and kind, and the docs section.
        const checks = (entry as { checks?: unknown } | undefined)?.checks;
        const one = Array.isArray(checks)
          ? (checks[issue.path[2]] as { kind?: unknown } | undefined)
          : undefined;
        const kind = typeof one?.kind === "string" ? one.kind : "";
        const field = issue.path.slice(3).join(".");
        add(
          `[${i}]${nm}: checks[${issue.path[2]}]${kind ? ` (${kind})` : ""}: `,
          `${field ? `${field}: ` : ""}${issue.message}; ${docsFor(kind)}`,
        );
        continue;
      }
      const where =
        typeof i === "number"
          ? `[${i}]${nm}: ${issue.path.slice(1).join(".")}${issue.path.length > 1 ? ": " : ""}`
          : "";
      add(where, issue.message);
    }
    return null;
  }
  const seen = new Set<string>();
  parsed.data.forEach((d, i) => {
    if (seen.has(d.subject)) add(`[${i}] "${d.subject}": `, "duplicate subject");
    seen.add(d.subject);
    if (!d.subject.startsWith("service:")) return;
    // An archive drill runs file and command checks only (spec 082 D2).
    d.checks.forEach((c, j) => {
      const at = `[${i}] "${d.subject}": checks[${j}] (${c.kind}): `;
      if (c.kind !== "command") {
        add(at, `not supported for an archive drill; ${ARCHIVE_DOCS}`);
      } else if (c.runAs !== undefined) {
        add(
          at,
          `runAs: not supported for an archive drill (commands run as the drill account); ${ARCHIVE_DOCS}`,
        );
      }
    });
  });
  return problems.length > start
    ? null
    : parsed.data.map((d) => ({
        subject: d.subject,
        bootTimeoutSec: d.bootTimeoutSec,
        files: d.files.map((f) => ({
          path: f.path,
          ...(f.sha256 ? { sha256: f.sha256 } : {}),
        })),
        checks: d.checks as readonly DrillExecCheck[],
      }));
};

/** True when the URL path ends in `/chat/completions` (a trailing slash is tolerated). */
const endsInChatCompletions = (url: string): boolean => {
  try {
    return /\/chat\/completions\/*$/.test(new URL(url).pathname);
  } catch {
    return false;
  }
};

const defaultRead: ReadSecretFile = (path) => readFileSync(path, "utf8");

/** A repository as the history source names it: `owner/name`, GitHub's own character sets. */
const HISTORY_REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;

/**
 * Reads a comma-separated `owner/name` list from `name` (IP_HISTORY_REPOS or IP_CHANGE_REPOS) with
 * the GitHub token and API root they share (spec 070 D5, spec 072 D6). A malformed entry or a
 * missing token refuses start-up; problems name the variable and the rule, never a value.
 */
const readRepoList = (
  name: "IP_HISTORY_REPOS" | "IP_CHANGE_REPOS" | "IP_AGENT_PR_REPOS",
  list: string | undefined,
  e: {
    readonly IP_GITHUB_TOKEN?: string | undefined;
    readonly IP_GITHUB_API_URL?: string | undefined;
  },
  tokenNeed: string,
  problems: string[],
  /** The shared token and API root were already checked for the other list. */
  sharedChecked = false,
): { repos: string[]; token: string; apiUrl: string } | null => {
  if (list === undefined) return null;
  const start = problems.length;
  const repos: string[] = [];
  const entries = list.split(",").map((x) => x.trim());
  entries.forEach((entry, i) => {
    if (!HISTORY_REPO.test(entry)) {
      problems.push(`${name}: entry ${i + 1} must be owner/name, for example example/infra`);
    } else if (repos.includes(entry)) {
      problems.push(`${name}: entry ${i + 1} is listed twice`);
    } else {
      repos.push(entry);
    }
  });
  if (e.IP_GITHUB_TOKEN === undefined && !sharedChecked) {
    problems.push(`IP_GITHUB_TOKEN: is required when ${name} is set (${tokenNeed})`);
  }
  const apiUrl = (e.IP_GITHUB_API_URL ?? "https://api.github.com").replace(/\/+$/, "");
  if (!httpUrl.safeParse(apiUrl).success && !sharedChecked) {
    problems.push("IP_GITHUB_API_URL: must be an http(s) URL");
  }
  if (problems.length > start || e.IP_GITHUB_TOKEN === undefined) return null;
  return { repos, token: e.IP_GITHUB_TOKEN, apiUrl };
};

/**
 * Reads IP_HISTORY_REPOS and IP_CHANGE_REPOS with IP_GITHUB_TOKEN and IP_GITHUB_API_URL. A token
 * or API root with neither list refuses start-up. The API URL problem is reported once.
 */
const readGithub = (
  e: {
    readonly IP_HISTORY_REPOS?: string | undefined;
    readonly IP_CHANGE_REPOS?: string | undefined;
    readonly IP_AGENT_PR_REPOS?: string | undefined;
    readonly IP_GITHUB_TOKEN?: string | undefined;
    readonly IP_GITHUB_API_URL?: string | undefined;
  },
  problems: string[],
): { history: Config["history"]; change: Config["change"]; agentPr: Config["agentPr"] } => {
  if (
    e.IP_HISTORY_REPOS === undefined &&
    e.IP_CHANGE_REPOS === undefined &&
    e.IP_AGENT_PR_REPOS === undefined &&
    (e.IP_GITHUB_API_URL !== undefined || e.IP_GITHUB_TOKEN !== undefined)
  ) {
    problems.push(
      "IP_HISTORY_REPOS: is required when IP_GITHUB_TOKEN or IP_GITHUB_API_URL is set (or set IP_CHANGE_REPOS)",
    );
  }
  const history = readRepoList(
    "IP_HISTORY_REPOS",
    e.IP_HISTORY_REPOS,
    e,
    "a read-only token",
    problems,
  );
  const change = readRepoList(
    "IP_CHANGE_REPOS",
    e.IP_CHANGE_REPOS,
    e,
    "a token with Contents and Pull requests write",
    problems,
    e.IP_HISTORY_REPOS !== undefined,
  );
  const agentPr = readRepoList(
    "IP_AGENT_PR_REPOS",
    e.IP_AGENT_PR_REPOS,
    e,
    "a token with Contents and Pull requests write",
    problems,
    e.IP_HISTORY_REPOS !== undefined || e.IP_CHANGE_REPOS !== undefined,
  );
  return { history, change, agentPr };
};

/** Names the built-in sources use; an MCP source may not take one (spec 071 D3). */
const RESERVED_SOURCE_NAMES: readonly string[] = [
  "akashic",
  "docs",
  "hypervisor",
  "backups",
  "runtime",
  "health",
  "alerts",
  "storage",
  "history",
  "logs",
];
/** The name `IP_FAKE_SOURCE=true` gives the fake personal notes source. */
const FAKE_NOTES_SOURCE_NAME = "notes";

const MODELS_DOC = "docs/models.md";
const LEGACY_LLM_VARIABLES = [
  "IP_LLM_KIND",
  "IP_LLM_URL",
  "IP_LLM_API_KEY",
  "IP_LLM_MODEL",
  "IP_LLM_JUDGE_MODEL",
  "IP_LLM_TOOL_CALLING",
] as const;

/**
 * Model providers and roles (spec 122 D2). IP_LLM_FILE (YAML or JSON) is the baseline; the old
 * IP_LLM_* variables mean one provider named `default` (built by the server from `config.llm`).
 * Setting both is a start-up error. Every problem names docs/models.md and never a key value.
 * The local-only address check needs DNS, so it runs at start in the server, not here.
 */
const readModels = (
  env: object,
  values: Readonly<Record<string, string | undefined>>,
  read: ReadSecretFile,
  problems: string[],
): Config["models"] => {
  const e = env as Readonly<Record<string, string | undefined>> & {
    IP_JUDGE_MIN_AGREEMENT?: number | undefined;
    IP_JUDGE_MIN_TPR?: number | undefined;
    IP_JUDGE_MIN_TNR?: number | undefined;
  };
  // Spec 176 D2: the two rate bars; the old single bar stays accepted as the fallback for both.
  const bars = (
    agreement: number | undefined,
    fromFile: boolean,
  ): Pick<Config["models"], "judgeMinAgreement" | "judgeMinTpr" | "judgeMinTnr" | "notes"> => {
    const judgeMinAgreement = agreement ?? DEFAULT_JUDGE_MIN_AGREEMENT;
    return {
      judgeMinAgreement,
      judgeMinTpr: e.IP_JUDGE_MIN_TPR ?? judgeMinAgreement,
      judgeMinTnr: e.IP_JUDGE_MIN_TNR ?? judgeMinAgreement,
      notes:
        agreement === undefined
          ? []
          : [
              `${fromFile && e.IP_JUDGE_MIN_AGREEMENT === undefined ? "judgeMinAgreement in the models file" : "IP_JUDGE_MIN_AGREEMENT"} is superseded by IP_JUDGE_MIN_TPR and IP_JUDGE_MIN_TNR; it still sets both bars where those are not set (see ${MODELS_DOC})`,
            ],
    };
  };
  const none = (judge: number | undefined): Config["models"] => ({
    file: null,
    path: null,
    ...bars(judge, false),
  });
  const file = e.IP_LLM_FILE;
  if (file === undefined) return none(e.IP_JUDGE_MIN_AGREEMENT);
  const add = (where: string, msg: string) =>
    problems.push(`IP_LLM_FILE: ${file}: ${where}${msg} (see ${MODELS_DOC})`);
  const set = LEGACY_LLM_VARIABLES.filter(
    (v) => (e[v] as unknown) !== undefined && e[v] !== "" && (e[v] as unknown) !== false,
  );
  if (set.length > 0) {
    problems.push(
      `IP_LLM_FILE: cannot be set together with ${set.join(", ")}; the old variables mean one provider named "default", so move them into the file (see ${MODELS_DOC})`,
    );
    return none(e.IP_JUDGE_MIN_AGREEMENT);
  }
  let raw: unknown;
  try {
    raw = parseYaml(read(file));
  } catch (err) {
    const why =
      err instanceof Error && err.name.startsWith("YAML")
        ? "is not valid YAML or JSON"
        : "cannot be read";
    add("the file ", why);
    return none(e.IP_JUDGE_MIN_AGREEMENT);
  }
  const parsed = modelsFileSchema.safeParse(raw ?? {});
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const where = issue.path.length ? `${issue.path.join(".")}: ` : "";
      add(where, issue.message);
    }
    return none(e.IP_JUDGE_MIN_AGREEMENT);
  }
  const f = parsed.data;
  for (const [role, setting] of Object.entries(f.roles)) {
    if (setting && !Object.hasOwn(f.providers, setting.provider)) {
      add(`roles.${role}.provider: `, `"${setting.provider}" is not a provider in this file`);
    }
  }
  for (const [name, p] of Object.entries(f.providers)) {
    if (p.adapter === "fake" && e.NODE_ENV === "production") {
      add(`providers.${name}.adapter: `, "fake is not allowed when NODE_ENV=production");
    }
    if (p.keyEnv !== undefined && (values[p.keyEnv] === undefined || values[p.keyEnv] === "")) {
      add(`providers.${name}.keyEnv: `, `the variable ${p.keyEnv} is not set`);
    }
    if (p.keyFile !== undefined) {
      try {
        read(p.keyFile);
      } catch {
        add(`providers.${name}.keyFile: `, `${p.keyFile} cannot be read`);
      }
    }
  }
  return {
    file: f,
    path: file,
    ...bars(e.IP_JUDGE_MIN_AGREEMENT ?? f.judgeMinAgreement, true),
  };
};

/**
 * Parses and checks the wikis file (spec 121 D1): YAML or JSON, `{ wikis: [...] }` or the list
 * itself. Every problem names the file, the wiki and the key, and ends with the docs page, so a
 * bad file fails at start-up with where to look. A folder that cannot be read is not a start-up
 * error: that wiki is listed with its problem in Settings and the others are served.
 */
const readWikisFile = (
  file: string,
  read: ReadSecretFile,
  problems: string[],
): WikiConfigEntry[] => {
  const start = problems.length;
  const add = (where: string, msg: string) =>
    problems.push(`IP_WIKIS_FILE: ${file}: ${where}${msg}; see ${WIKIS_DOCS_PAGE}`);
  let raw: unknown;
  try {
    raw = parseYaml(read(file));
  } catch (err) {
    add(
      "",
      `the file ${err instanceof Error && err.name.startsWith("YAML") ? "is not valid YAML or JSON" : "cannot be read"}`,
    );
    return [];
  }
  const list: unknown =
    raw !== null && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as { wikis?: unknown }).wikis
      : raw;
  if (!Array.isArray(list) || list.length === 0) {
    add("", "must be a list of wikis, or an object with a non-empty `wikis` list");
    return [];
  }
  const out: WikiConfigEntry[] = [];
  const seen = new Set<string>();
  list.forEach((item, i) => {
    const nm =
      item && typeof item === "object" && typeof (item as { name?: unknown }).name === "string"
        ? ` "${(item as { name: string }).name}"`
        : "";
    const parsed = wikiConfigEntrySchema.safeParse(item);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path.join(".");
        add(`[${i}]${nm}: ${key}${key ? ": " : ""}`, issue.message);
      }
      return;
    }
    if (seen.has(parsed.data.name)) {
      add(`[${i}] "${parsed.data.name}": name: `, "must be unique");
      return;
    }
    seen.add(parsed.data.name);
    out.push(parsed.data);
  });
  return problems.length > start ? [] : out;
};

/**
 * Parses and checks the audit export file (spec 123): YAML or JSON, one object. Every problem
 * names the file and the key, and ends with the docs page, so a bad file fails at start-up with
 * where to look. A header holds a secret reference (an environment variable name or a file path),
 * never a value; a key named `value` is refused by the strict schema.
 */
const readAuditExportFile = (
  file: string,
  read: ReadSecretFile,
  problems: string[],
): AuditExportConfig | null => {
  const start = problems.length;
  const add = (where: string, msg: string) =>
    problems.push(`IP_AUDIT_EXPORT_FILE: ${file}: ${where}${msg}; see ${AUDIT_EXPORT_DOCS_PAGE}`);
  let raw: unknown;
  try {
    raw = parseYaml(read(file));
  } catch (err) {
    add(
      "",
      `the file ${err instanceof Error && err.name.startsWith("YAML") ? "is not valid YAML or JSON" : "cannot be read"}`,
    );
    return null;
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    add("", "must be one object of settings");
    return null;
  }
  const parsed = auditExportConfigSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = issue.path.join(".");
      add(`${key}${key ? ": " : ""}`, issue.message);
    }
    return null;
  }
  return problems.length > start ? null : parsed.data;
};

const mcpSourcesFileSchema = z
  .array(
    z
      .object({
        name: hostName,
        url: httpUrl,
        tokenEnv: z
          .string({ error: "is required" })
          .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "must be an environment variable name"),
        kind: z.literal("document", { error: 'must be "document"' }),
        personal: z.boolean({ error: "is required and must be true or false" }),
        maxResults: z.number().int().min(1).max(50).optional(),
        timeoutMs: z.number().int().min(100).max(60000).optional(),
      })
      .strict(),
  )
  .min(1, "must list at least one source");

/**
 * Parses and checks the MCP sources file (spec 071 D3); problems name the file, the source, the
 * key and the variable, never a token. A token comes from its variable, or from `<variable>_FILE`
 * (a secret file), and one that is unset refuses start-up.
 */
const readMcpSources = (
  file: string,
  read: ReadSecretFile,
  env: Readonly<Record<string, string | undefined>>,
  fakeSourceOn: boolean,
  problems: string[],
): McpSourceEntry[] | null => {
  const start = problems.length;
  const add = (where: string, msg: string) =>
    problems.push(`IP_MCP_SOURCES_FILE: ${file}: ${where}${msg}`);
  let raw: unknown;
  try {
    raw = JSON.parse(read(file));
  } catch (err) {
    add("", `the file ${err instanceof SyntaxError ? "is not valid JSON" : "cannot be read"}`);
    return null;
  }
  const parsed = mcpSourcesFileSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const i = issue.path[0];
      const entry = typeof i === "number" && Array.isArray(raw) ? (raw[i] as unknown) : undefined;
      const nm =
        entry && typeof entry === "object" && typeof (entry as { name?: unknown }).name === "string"
          ? ` "${(entry as { name: string }).name}"`
          : "";
      if (
        typeof i === "number" &&
        issue.path[1] === "checks" &&
        typeof issue.path[2] === "number"
      ) {
        // A check problem names the subject, the check index and kind, and the docs section.
        const checks = (entry as { checks?: unknown } | undefined)?.checks;
        const one = Array.isArray(checks)
          ? (checks[issue.path[2]] as { kind?: unknown } | undefined)
          : undefined;
        const kind = typeof one?.kind === "string" ? one.kind : "";
        const field = issue.path.slice(3).join(".");
        add(
          `[${i}]${nm}: checks[${issue.path[2]}]${kind ? ` (${kind})` : ""}: `,
          `${field ? `${field}: ` : ""}${issue.message}; ${docsFor(kind)}`,
        );
        continue;
      }
      const where =
        typeof i === "number"
          ? `[${i}]${nm}: ${issue.path.slice(1).join(".")}${issue.path.length > 1 ? ": " : ""}`
          : "";
      add(where, issue.message);
    }
    return null;
  }
  const out: McpSourceEntry[] = [];
  const seen = new Set<string>();
  parsed.data.forEach((s, i) => {
    const at = `[${i}] "${s.name}": `;
    if (seen.has(s.name)) add(at, "duplicate source name");
    seen.add(s.name);
    if (RESERVED_SOURCE_NAMES.includes(s.name)) add(at, "name is used by a built-in source");
    if ((RESERVED_ENGINE_NAMES as readonly string[]).includes(s.name)) {
      add(at, `name is reserved for the Add engine address (${ENGINE_NAME_RESERVED})`);
    }
    if (fakeSourceOn && s.name === FAKE_NOTES_SOURCE_NAME) {
      add(at, `name is used by the demo source (IP_FAKE_SOURCE=true)`);
    }
    let token = env[s.tokenEnv];
    const fileVar = `${s.tokenEnv}_FILE`;
    const path = env[fileVar];
    if (token !== undefined && token !== "" && path !== undefined && path !== "") {
      add(at, `set either ${s.tokenEnv} or ${fileVar}, not both`);
      return;
    }
    if ((token === undefined || token === "") && path !== undefined && path !== "") {
      try {
        token = read(path).replace(/\r?\n$/, "");
      } catch {
        add(at, `${fileVar}: the file cannot be read`);
        return;
      }
    }
    if (token === undefined || token === "") {
      add(at, `tokenEnv ${s.tokenEnv} is not set`);
      return;
    }
    out.push({
      name: s.name,
      url: s.url,
      tokenEnv: s.tokenEnv,
      kind: s.kind,
      personal: s.personal,
      ...(s.maxResults !== undefined ? { maxResults: s.maxResults } : {}),
      ...(s.timeoutMs !== undefined ? { timeoutMs: s.timeoutMs } : {}),
      token,
    });
  });
  return problems.length > start ? null : out;
};

/** The name that the repo's demo golden set goes by; a deployment's set may not take it. */
export const DEMO_EVAL_SET_NAME = "demo";

/**
 * Reads IP_EVAL_SETS: `name=path` pairs, comma-separated. Problems name the variable, the set name
 * and the rule, never a question or a path's content.
 */
const readEvalSets = (
  list: string,
  read: ReadSecretFile,
  demoOffered: boolean,
  problems: string[],
  files: Record<string, string>,
): GoldenSet[] => {
  const out: GoldenSet[] = [];
  const seen = new Set<string>();
  const add = (msg: string) => problems.push(`IP_EVAL_SETS: ${msg}`);
  for (const entry of list
    .split(",")
    .map((x) => x.trim())
    .filter((x) => x !== "")) {
    const eq = entry.indexOf("=");
    const name = eq > 0 ? entry.slice(0, eq).trim() : "";
    const path = eq > 0 ? entry.slice(eq + 1).trim() : "";
    if (!evalIdSchema.safeParse(name).success || path === "") {
      add(`each entry is name=path with a lower-case name (a-z, 0-9, . _ -); got "${entry}"`);
      continue;
    }
    if (seen.has(name) || (demoOffered && name === DEMO_EVAL_SET_NAME)) {
      add(`set "${name}" is listed twice or is the reserved demo set name`);
      continue;
    }
    seen.add(name);
    let raw: unknown;
    try {
      raw = JSON.parse(read(path));
    } catch (err) {
      add(
        `set "${name}": the file ${err instanceof SyntaxError ? "is not valid JSON" : "cannot be read"}`,
      );
      continue;
    }
    const parsed = goldenSetSchema.safeParse(raw);
    if (!parsed.success) {
      for (const i of parsed.error.issues.slice(0, 5)) {
        add(`set "${name}": ${i.path.join(".") || "(root)"}: ${i.message}`);
      }
      continue;
    }
    if (parsed.data.name !== name) {
      add(`set "${name}": the file's name must be "${name}"`);
      continue;
    }
    out.push(parsed.data);
    files[name] = path;
  }
  return out;
};

/** Resolves `X_FILE` into `X`. Problems name variables only. */
const resolveFiles = (
  env: Env,
  read: ReadSecretFile,
): { values: Record<string, string | undefined>; problems: string[] } => {
  const values: Record<string, string | undefined> = { ...env };
  const problems: string[] = [];
  for (const name of SECRET_VARS) {
    const fileVar = `${name}_FILE`;
    const path = env[fileVar];
    if (path === undefined || path === "") continue;
    if (env[name] !== undefined && env[name] !== "") {
      problems.push(`${name}: set either ${name} or ${fileVar}, not both`);
      continue;
    }
    try {
      // A trailing newline is an artifact of how secret files are written, not part of the secret.
      values[name] = read(path).replace(/\r?\n$/, "");
    } catch {
      problems.push(`${fileVar}: the file cannot be read`);
    }
  }
  return { values, problems };
};

/** Parses and checks the hosts file; problems name the file, the host and the rule, never a token. */
const readRuntimeHosts = (
  file: string,
  read: ReadSecretFile,
  env: Readonly<Record<string, string | undefined>>,
  problems: string[],
): RuntimeHostEntry[] | null => {
  const start = problems.length;
  const add = (where: string, msg: string) =>
    problems.push(`IP_RUNTIME_HOSTS_FILE: ${file}: ${where}${msg}`);
  let raw: unknown;
  try {
    raw = JSON.parse(read(file));
  } catch (err) {
    add("", `the file ${err instanceof SyntaxError ? "is not valid JSON" : "cannot be read"}`);
    return null;
  }
  const parsed = runtimeHostsFileSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      add(issue.path.length ? `${issue.path.join(".")}: ` : "", issue.message);
    }
    return null;
  }
  const hosts = parsed.data;
  const seen = new Set<string>();
  hosts.forEach((h, i) => {
    const at = `[${i}] "${h.name}": `;
    if (seen.has(h.name)) add(at, "duplicate host name");
    seen.add(h.name);
    if (h.kind === "docker") {
      if (h.url === undefined) add(at, "url is required for kind docker");
      else if (!httpUrl.safeParse(h.url).success) add(at, "url must be an http(s) URL");
      if ((h.certFile === undefined) !== (h.keyFile === undefined)) {
        add(at, "certFile and keyFile must be set together");
      }
    } else {
      for (const k of ["url", "tokenEnv", "caFile", "certFile", "keyFile"] as const) {
        if (h[k] !== undefined) add(at, `${k} is not used by kind fake`);
      }
    }
    if (h.tokenEnv !== undefined && (env[h.tokenEnv] ?? "") === "") {
      add(at, `tokenEnv ${h.tokenEnv} is not set`);
    }
  });
  return problems.length > start ? null : hosts.map((h) => ({ ...h }) as RuntimeHostEntry);
};

/** Parses and checks the media servers file; problems name the file, the server and the rule, never a key. */
const readMediaServers = (
  file: string,
  read: ReadSecretFile,
  env: Readonly<Record<string, string | undefined>>,
  problems: string[],
): MediaServerEntry[] | null => {
  const start = problems.length;
  const add = (where: string, msg: string) =>
    problems.push(`IP_MEDIA_FILE: ${file}: ${where}${msg}`);
  let raw: unknown;
  try {
    raw = JSON.parse(read(file));
  } catch (err) {
    add("", `the file ${err instanceof SyntaxError ? "is not valid JSON" : "cannot be read"}`);
    return null;
  }
  const parsed = mediaServersFileSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      add(issue.path.length ? `${issue.path.join(".")}: ` : "", issue.message);
    }
    return null;
  }
  const seen = new Set<string>();
  parsed.data.forEach((m, i) => {
    const at = `[${i}] "${m.name}": `;
    if (seen.has(m.name)) add(at, "duplicate server name");
    seen.add(m.name);
    if (m.kind === "emby") {
      if (m.url === undefined) add(at, "url is required for kind emby");
      else if (!httpUrl.safeParse(m.url).success) add(at, "url must be an http(s) URL");
      if (m.tokenEnv === undefined) add(at, "tokenEnv is required for kind emby");
    } else {
      for (const k of ["url", "tokenEnv"] as const) {
        if (m[k] !== undefined) add(at, `${k} is not used by kind fake`);
      }
    }
    if (m.tokenEnv !== undefined && (env[m.tokenEnv] ?? "") === "") {
      add(at, `tokenEnv ${m.tokenEnv} is not set`);
    }
  });
  return problems.length > start ? null : parsed.data.map((m) => ({ ...m }) as MediaServerEntry);
};

/**
 * Parses and checks the hygiene hosts file; problems name the file, the target and the rule,
 * never a credential. Each identity is named by an environment variable that must be set.
 */
const readHygieneTargets = (
  file: string,
  read: ReadSecretFile,
  env: Readonly<Record<string, string | undefined>>,
  problems: string[],
): HygieneTargetEntry[] | null => {
  const start = problems.length;
  const add = (where: string, msg: string) =>
    problems.push(`IP_HYGIENE_HOSTS_FILE: ${file}: ${where}${msg}`);
  let raw: unknown;
  try {
    raw = JSON.parse(read(file));
  } catch (err) {
    add("", `the file ${err instanceof SyntaxError ? "is not valid JSON" : "cannot be read"}`);
    return null;
  }
  const parsed = hygieneHostsFileSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const i = issue.path[0];
      const entry = typeof i === "number" && Array.isArray(raw) ? (raw[i] as unknown) : undefined;
      const nm =
        entry &&
        typeof entry === "object" &&
        typeof (entry as { entity?: unknown }).entity === "string"
          ? ` "${(entry as { entity: string }).entity}"`
          : "";
      if (
        typeof i === "number" &&
        issue.path[1] === "checks" &&
        typeof issue.path[2] === "number"
      ) {
        // A check problem names the subject, the check index and kind, and the docs section.
        const checks = (entry as { checks?: unknown } | undefined)?.checks;
        const one = Array.isArray(checks)
          ? (checks[issue.path[2]] as { kind?: unknown } | undefined)
          : undefined;
        const kind = typeof one?.kind === "string" ? one.kind : "";
        const field = issue.path.slice(3).join(".");
        add(
          `[${i}]${nm}: checks[${issue.path[2]}]${kind ? ` (${kind})` : ""}: `,
          `${field ? `${field}: ` : ""}${issue.message}; ${docsFor(kind)}`,
        );
        continue;
      }
      const where =
        typeof i === "number"
          ? `[${i}]${nm}: ${issue.path.slice(1).join(".")}${issue.path.length > 1 ? ": " : ""}`
          : "";
      add(where, issue.message);
    }
    return null;
  }
  const seen = new Set<string>();
  parsed.data.forEach((t, i) => {
    const at = `[${i}] "${t.entity}": `;
    if (seen.has(t.entity)) add(at, "duplicate entity");
    seen.add(t.entity);
    if ((env[t.identityEnv] ?? "") === "") add(at, `identityEnv ${t.identityEnv} is not set`);
    if (t.patch && (env[t.patch.identityEnv] ?? "") === "") {
      add(at, `patch.identityEnv ${t.patch.identityEnv} is not set`);
    }
    if (t.drill && (env[t.drill.identityEnv] ?? "") === "") {
      add(at, `drill.identityEnv ${t.drill.identityEnv} is not set`);
    }
    if (t.runbook && (env[t.runbook.identityEnv] ?? "") === "") {
      add(at, `runbook.identityEnv ${t.runbook.identityEnv} is not set`);
    }
  });
  if (problems.length > start) return null;
  // `patch` is left out, not undefined, for a target that has none.
  return parsed.data.map(({ patch, drill, runbook, ...t }) => ({
    ...t,
    ...(patch ? { patch: { ...patch } } : {}),
    ...(drill ? { drill: { ...drill } } : {}),
    ...(runbook ? { runbook: { ...runbook } } : {}),
  }));
};

/** The name the demo's in-process example plugin goes by (IP_PLUGIN_EXAMPLE_PORT). */
export const DEMO_PLUGIN_NAME = "example";

/**
 * Parses and checks the plugins file (spec 126 D3); problems name the file, the plugin and the
 * rule, and point at docs/plugins.md, never at a token. A token is named by an environment variable
 * that must be set; the plugin itself is not contacted.
 */
const readPluginsFile = (
  file: string,
  read: ReadSecretFile,
  env: Readonly<Record<string, string | undefined>>,
  problems: string[],
): PluginEntry[] | null => {
  const start = problems.length;
  const add = (where: string, msg: string) =>
    problems.push(`IP_PLUGINS_FILE: ${file}: ${where}${msg} (see docs/plugins.md)`);
  let raw: unknown;
  try {
    raw = JSON.parse(read(file));
  } catch (err) {
    add("", `the file ${err instanceof SyntaxError ? "is not valid JSON" : "cannot be read"}`);
    return null;
  }
  const parsed = pluginsFileSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const i = issue.path[0];
      const entry = typeof i === "number" && Array.isArray(raw) ? (raw[i] as unknown) : undefined;
      const nm =
        entry && typeof entry === "object" && typeof (entry as { name?: unknown }).name === "string"
          ? ` "${(entry as { name: string }).name}"`
          : "";
      const where =
        typeof i === "number"
          ? `[${i}]${nm}: ${issue.path.slice(1).join(".")}${issue.path.length > 1 ? ": " : ""}`
          : issue.path.length > 0
            ? `${issue.path.join(".")}: `
            : "";
      add(where, issue.message);
    }
    return null;
  }
  const seen = new Set<string>();
  parsed.data.forEach((p, i) => {
    const at = `[${i}] "${p.name}": `;
    if (seen.has(p.name)) add(at, "duplicate plugin name");
    seen.add(p.name);
    if (!httpUrl.safeParse(p.url).success) add(at, "url must be an http(s) URL");
    if (p.tokenEnv !== undefined && (env[p.tokenEnv] ?? "") === "") {
      add(at, `tokenEnv ${p.tokenEnv} is not set`);
    }
  });
  return problems.length > start ? null : parsed.data;
};

/** A `plugin:` reference problem, or null when the plugin is configured. */
const pluginRefProblem = (
  plugin: string | undefined,
  plugins: ReadonlySet<string>,
): string | null => {
  if (plugin === undefined || plugin === "") return "plugin is required for kind plugin";
  if (!plugins.has(plugin)) {
    return `plugin "${plugin}" is not listed in IP_PLUGINS_FILE (the plugins section); see docs/plugins.md`;
  }
  return null;
};

const HEALTH_HYPERVISOR_DOCS = 'see docs/health-sources.md, "Hypervisor"';

/**
 * Parses and checks the health sources file; problems name the file, the source and the rule,
 * never a credential. Each credential is named by an environment variable that must be set.
 */
const readHealthSources = (
  file: string,
  read: ReadSecretFile,
  env: Readonly<Record<string, string | undefined>>,
  problems: string[],
  plugins: ReadonlySet<string>,
): HealthSourceConfig[] | null => {
  const start = problems.length;
  const add = (where: string, msg: string) =>
    problems.push(`IP_HEALTH_SOURCES_FILE: ${file}: ${where}${msg}`);
  let raw: unknown;
  try {
    raw = JSON.parse(read(file));
  } catch (err) {
    add("", `the file ${err instanceof SyntaxError ? "is not valid JSON" : "cannot be read"}`);
    return null;
  }
  const parsed = z
    .array(healthSourceConfigSchema)
    .min(1, "must list at least one source")
    .safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const i = issue.path[0];
      const entry = typeof i === "number" && Array.isArray(raw) ? (raw[i] as unknown) : undefined;
      const nm =
        entry && typeof entry === "object" && typeof (entry as { name?: unknown }).name === "string"
          ? ` "${(entry as { name: string }).name}"`
          : "";
      if (
        typeof i === "number" &&
        issue.path[1] === "checks" &&
        typeof issue.path[2] === "number"
      ) {
        // A check problem names the subject, the check index and kind, and the docs section.
        const checks = (entry as { checks?: unknown } | undefined)?.checks;
        const one = Array.isArray(checks)
          ? (checks[issue.path[2]] as { kind?: unknown } | undefined)
          : undefined;
        const kind = typeof one?.kind === "string" ? one.kind : "";
        const field = issue.path.slice(3).join(".");
        add(
          `[${i}]${nm}: checks[${issue.path[2]}]${kind ? ` (${kind})` : ""}: `,
          `${field ? `${field}: ` : ""}${issue.message}; ${docsFor(kind)}`,
        );
        continue;
      }
      const where =
        typeof i === "number"
          ? `[${i}]${nm}: ${issue.path.slice(1).join(".")}${issue.path.length > 1 ? ": " : ""}`
          : "";
      add(where, issue.message);
    }
    return null;
  }
  const sources = parsed.data;
  const seen = new Set<string>();
  sources.forEach((s, i) => {
    const at = `[${i}] "${s.name}": `;
    if (seen.has(s.name)) add(at, "duplicate source name");
    seen.add(s.name);
    if (s.kind === "fake") {
      add(at, "kind fake is only for the demo (IP_HEALTH=fake)");
      return;
    }
    if (s.kind === "plugin") {
      // Spec 126: an out-of-process plugin fills the checks or the metrics port.
      const bad = pluginRefProblem(s.plugin, plugins);
      if (bad) add(at, bad);
      if (s.port === undefined) add(at, 'port is required for kind plugin ("checks" or "metrics")');
      for (const k of ["url", "tokenEnv", "usernameEnv", "identityEnv", "passwordEnv"] as const) {
        if (s[k] !== undefined) add(at, `${k} is not used by kind plugin; see docs/plugins.md`);
      }
      return;
    }
    if (s.plugin !== undefined || s.port !== undefined) {
      add(at, `plugin and port are only used by kind plugin; see docs/plugins.md`);
    }
    if (s.kind === "hypervisor") {
      // Spec 106 (ADR-0090): reads through the hypervisor already configured (IP_HYPERVISOR).
      for (const k of [
        "url",
        "tokenEnv",
        "usernameEnv",
        "identityEnv",
        "passwordEnv",
        "placement",
        "overrides",
      ] as const) {
        if (s[k] !== undefined) {
          add(at, `${k} is not used by kind hypervisor; ${HEALTH_HYPERVISOR_DOCS}`);
        }
      }
      return;
    }
    if (s.url === undefined) add(at, "url is required");
    else if (!httpUrl.safeParse(s.url).success) add(at, "url must be an http(s) URL");
    if (s.kind === "gatus") {
      if ((s.usernameEnv === undefined) !== (s.passwordEnv === undefined)) {
        add(at, "usernameEnv and passwordEnv must be set together");
      }
      for (const k of ["identityEnv"] as const) {
        if (s[k] !== undefined) add(at, `${k} is not used by kind gatus`);
      }
    } else {
      if ((s.identityEnv === undefined) !== (s.passwordEnv === undefined)) {
        add(at, "identityEnv and passwordEnv must be set together");
      }
      if (s.identityEnv === undefined) add(at, "identityEnv and passwordEnv are required");
      for (const k of ["tokenEnv", "usernameEnv"] as const) {
        if (s[k] !== undefined) add(at, `${k} is not used by kind beszel`);
      }
    }
    for (const k of ["tokenEnv", "usernameEnv", "identityEnv", "passwordEnv"] as const) {
      const name = s[k];
      if (name === undefined) continue;
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))
        add(at, `${k} must be an environment variable name`);
      else if ((env[name] ?? "") === "") add(at, `${k} ${name} is not set`);
    }
  });
  return problems.length > start ? null : sources;
};

const HISTORY_KINDS = ["hypervisor", "beszel", "rollup", "fake"] as const;
const historyInstanceSchema = z.strictObject({
  name: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, { error: "a short name" }),
  kind: z.enum(HISTORY_KINDS, { error: `kind must be one of ${HISTORY_KINDS.join(", ")}` }),
  source: z.string().min(1).optional(),
});

/**
 * Parses IP_HISTORY (spec 130): a JSON list of `{ name, kind, source? }` or the short form
 * `hypervisor,beszel,rollup` (each word is a kind and its name). Problems name the variable and the
 * rule, never a credential.
 */
const readHistory = (
  raw: string | undefined,
  health: HealthConfig | null,
  production: boolean,
  problems: string[],
): readonly HistoryInstanceConfig[] => {
  if (raw === undefined) return [];
  const start = problems.length;
  const add = (msg: string) => problems.push(`IP_HISTORY: ${msg}`);
  let list: unknown;
  if (raw.trimStart().startsWith("[")) {
    try {
      list = JSON.parse(raw);
    } catch {
      add("is not valid JSON");
      return [];
    }
  } else {
    list = raw
      .split(",")
      .map((w) => w.trim())
      .filter((w) => w !== "")
      .map((w) => ({ name: w, kind: w }));
  }
  const parsed = z.array(historyInstanceSchema).min(1).safeParse(list);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      add(`${issue.path.join(".") || "list"}: ${issue.message}`);
    }
    return [];
  }
  const beszel =
    health?.source === "file"
      ? health.sources.filter((s) => s.kind === "beszel").map((s) => s.name)
      : [];
  const seen = new Set<string>();
  for (const i of parsed.data) {
    if (seen.has(i.name)) add(`duplicate instance name "${i.name}"`);
    seen.add(i.name);
    if (i.kind === "fake" && production) add("kind fake is not allowed when NODE_ENV=production");
    if (i.source !== undefined && i.kind !== "beszel")
      add(`${i.name}: source is only for kind beszel`);
    if (i.kind === "beszel") {
      if (beszel.length === 0) {
        add(
          `${i.name}: kind beszel needs a beszel source in IP_HEALTH_SOURCES_FILE (it reuses its credentials)`,
        );
      } else if (i.source !== undefined && !beszel.includes(i.source)) {
        add(`${i.name}: source "${i.source}" is not a beszel source in IP_HEALTH_SOURCES_FILE`);
      }
    }
  }
  return problems.length > start ? [] : parsed.data;
};

/**
 * Parses and checks the log store file (spec 061); problems name the file and the rule, never a
 * credential. Each credential is named by an environment variable that must be set.
 */
const readLogsFile = (
  file: string,
  read: ReadSecretFile,
  env: Readonly<Record<string, string | undefined>>,
  problems: string[],
  plugins: ReadonlySet<string>,
): LogsConfig | null => {
  const start = problems.length;
  const add = (msg: string) => problems.push(`IP_LOGS_FILE: ${file}: ${msg}`);
  let raw: unknown;
  try {
    raw = JSON.parse(read(file));
  } catch (err) {
    add(`the file ${err instanceof SyntaxError ? "is not valid JSON" : "cannot be read"}`);
    return null;
  }
  const parsed = logsConfigSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      add(`${issue.path.join(".")}${issue.path.length > 0 ? ": " : ""}${issue.message}`);
    }
    return null;
  }
  const st = parsed.data.store;
  if (st.kind === "plugin") {
    const bad = pluginRefProblem(st.plugin, plugins);
    if (bad) add(`store: ${bad}`);
    for (const k of ["url", "tokenEnv", "usernameEnv", "passwordEnv"] as const) {
      if (st[k] !== undefined) add(`store: ${k} is not used by kind plugin; see docs/plugins.md`);
    }
    return problems.length > start ? null : parsed.data;
  }
  if (st.plugin !== undefined)
    add("store: plugin is only used by kind plugin; see docs/plugins.md");
  if (st.kind === "fake") add("store: kind fake is only for the demo (IP_LOGS=fake)");
  else if (st.url === undefined) add("store: url is required");
  else if (!httpUrl.safeParse(st.url).success) add("store: url must be an http(s) URL");
  if ((st.usernameEnv === undefined) !== (st.passwordEnv === undefined)) {
    add("store: usernameEnv and passwordEnv must be set together");
  }
  if (st.tokenEnv !== undefined && st.usernameEnv !== undefined) {
    add("store: tokenEnv is not used with usernameEnv and passwordEnv");
  }
  for (const k of ["tokenEnv", "usernameEnv", "passwordEnv"] as const) {
    const name = st[k];
    if (name === undefined) continue;
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))
      add(`store: ${k} must be an environment variable name`);
    else if ((env[name] ?? "") === "") add(`store: ${k} ${name} is not set`);
  }
  return problems.length > start ? null : parsed.data;
};

/**
 * Parses and checks the MCP upstreams file (spec 077): YAML or JSON, a bare list or
 * `{ upstreams: [...] }`. Problems name the file, the entry and the rule, never a value. A header's
 * variable need not be set at start-up: Settings shows it as missing and Check says so.
 */
const GATEWAY_DOC = "docs/mcp-gateway.md";
const HOOK_DOCS: Record<string, string> = {
  fake: "docs/gateway/hook-fake.md",
  "header-inject": "docs/gateway/hook-header-inject.md",
  "deny-args": "docs/gateway/hook-deny-args.md",
  http: "docs/gateway/hook-http.md",
};

interface McpUpstreamsFile {
  readonly entries: McpUpstreamFileEntry[];
  readonly bundles: McpBundleFileEntry[];
  readonly hooks: HookFileEntry[];
}

const readMcpUpstreamsFile = (
  file: string,
  read: ReadSecretFile,
  problems: string[],
): McpUpstreamsFile | null => {
  const start = problems.length;
  const add = (where: string, msg: string) =>
    problems.push(`IP_MCP_UPSTREAMS_FILE: ${file}: ${where}${msg}`);
  let raw: unknown;
  try {
    raw = parseYaml(read(file)) ?? [];
  } catch (err) {
    add(
      "",
      `the file ${err instanceof Error && err.name.startsWith("YAML") ? "is not valid YAML or JSON" : "cannot be read"}`,
    );
    return null;
  }
  const isObj = (v: unknown): v is Record<string, unknown> =>
    v !== null && typeof v === "object" && !Array.isArray(v);
  let items: unknown = raw;
  let rawBundles: unknown = [];
  let rawHooks: unknown = [];
  if (isObj(raw)) {
    const extra = Object.keys(raw).filter((k) => !["upstreams", "bundles", "hooks"].includes(k));
    if (extra.length > 0) add("", `unknown key ${extra.join(", ")}`);
    items =
      raw.upstreams ?? (raw.bundles !== undefined || raw.hooks !== undefined ? [] : undefined);
    rawBundles = raw.bundles ?? [];
    rawHooks = raw.hooks ?? [];
  }
  if (!Array.isArray(items)) {
    add("", "must be a list of servers, or an object with an `upstreams` list");
    return null;
  }
  if (!Array.isArray(rawBundles)) {
    add("", `bundles: must be a list; see ${GATEWAY_DOC}#bundles`);
    return null;
  }
  if (!Array.isArray(rawHooks)) {
    add("", `hooks: must be a list; see ${GATEWAY_DOC}#hooks`);
    return null;
  }
  const parsed = mcpUpstreamFileEntrySchema.array().safeParse(items);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const i = issue.path[0];
      const entry = typeof i === "number" ? items[i] : undefined;
      const nm = isObj(entry) && typeof entry.name === "string" ? ` "${entry.name}"` : "";
      if (
        typeof i === "number" &&
        issue.path[1] === "checks" &&
        typeof issue.path[2] === "number"
      ) {
        // A check problem names the subject, the check index and kind, and the docs section.
        const checks = (entry as { checks?: unknown } | undefined)?.checks;
        const one = Array.isArray(checks)
          ? (checks[issue.path[2]] as { kind?: unknown } | undefined)
          : undefined;
        const kind = typeof one?.kind === "string" ? one.kind : "";
        const field = issue.path.slice(3).join(".");
        add(
          `[${i}]${nm}: checks[${issue.path[2]}]${kind ? ` (${kind})` : ""}: `,
          `${field ? `${field}: ` : ""}${issue.message}; ${docsFor(kind)}`,
        );
        continue;
      }
      const where =
        typeof i === "number"
          ? `[${i}]${nm}: ${issue.path.slice(1).join(".")}${issue.path.length > 1 ? ": " : ""}`
          : "";
      add(where, issue.message);
    }
    return null;
  }
  const entries = parsed.data;
  const seen = new Set<string>();
  entries.forEach((e, i) => {
    if (seen.has(e.name)) add(`[${i}] "${e.name}": `, "duplicate name");
    seen.add(e.name);
    if (e.transport !== undefined && e.transport !== "http") {
      add(`[${i}] "${e.name}": `, 'transport must be "http"');
    }
  });
  // Bundles (spec 178 D1): each tool id must name a server defined in this file.
  const bundleParsed = mcpBundleFileEntrySchema.array().safeParse(rawBundles);
  const bundles: McpBundleFileEntry[] = [];
  if (!bundleParsed.success) {
    for (const issue of bundleParsed.error.issues) {
      const i = issue.path[0];
      const entry = typeof i === "number" ? rawBundles[i] : undefined;
      const nm = isObj(entry) && typeof entry.name === "string" ? ` "${entry.name}"` : "";
      add(
        `bundles[${typeof i === "number" ? i : "?"}]${nm}: ${issue.path.slice(1).join(".")}${issue.path.length > 1 ? ": " : ""}`,
        `${issue.message}; see ${GATEWAY_DOC}#bundles`,
      );
    }
  } else {
    const names = new Set(entries.map((e) => e.name));
    const seenBundles = new Set<string>();
    bundleParsed.data.forEach((b, i) => {
      if (seenBundles.has(b.name)) add(`bundles[${i}] "${b.name}": `, "duplicate name");
      seenBundles.add(b.name);
      for (const t of b.tools) {
        const up = /^ext\.([^.]+)\./.exec(t)?.[1];
        if (up !== undefined && !names.has(up)) {
          add(
            `bundles[${i}] "${b.name}": `,
            `tool ${t} names the server "${up}", which is not in this file; see ${GATEWAY_DOC}#bundles`,
          );
        }
      }
      bundles.push(b);
    });
  }
  // Hooks (spec 178 D3): zod-checked per adapter; problems name the adapter's docs page.
  const hookParsed = hookFileEntrySchema.array().safeParse(rawHooks);
  const hooks: HookFileEntry[] = [];
  if (!hookParsed.success) {
    for (const issue of hookParsed.error.issues) {
      const i = issue.path[0];
      const entry = typeof i === "number" ? rawHooks[i] : undefined;
      const id = isObj(entry) && typeof entry.id === "string" ? ` "${entry.id}"` : "";
      const adapter = isObj(entry) && typeof entry.adapter === "string" ? entry.adapter : "";
      add(
        `hooks[${typeof i === "number" ? i : "?"}]${id}: ${issue.path.slice(1).join(".")}${issue.path.length > 1 ? ": " : ""}`,
        `${issue.message}; see ${HOOK_DOCS[adapter] ?? `${GATEWAY_DOC}#hooks`}`,
      );
    }
  } else {
    const names = new Set(entries.map((e) => e.name));
    const ids = new Set<string>();
    hookParsed.data.forEach((h, i) => {
      const doc = HOOK_DOCS[h.adapter] ?? `${GATEWAY_DOC}#hooks`;
      if (ids.has(h.id)) add(`hooks[${i}] "${h.id}": `, `duplicate id; see ${doc}`);
      ids.add(h.id);
      if ((h.adapter === "header-inject" || h.adapter === "deny-args") && h.stage !== "request") {
        add(
          `hooks[${i}] "${h.id}": `,
          `adapter ${h.adapter} runs at stage request only; see ${doc}`,
        );
      }
      for (const u of h.upstreams ?? []) {
        if (!names.has(u)) {
          add(`hooks[${i}] "${h.id}": `, `upstreams: "${u}" is not in this file; see ${doc}`);
        }
      }
      hooks.push(h);
    });
  }
  return problems.length > start ? null : { entries, bundles, hooks };
};

/**
 * Parses and checks the desired-state sources file; problems name the file, the source and the key,
 * and point at docs/desired-state.md, never at a value that could hold a secret.
 */
const readDesiredStateSources = (
  file: string,
  read: ReadSecretFile,
  env: Readonly<Record<string, string | undefined>>,
  hasCatalog: boolean,
  problems: string[],
): DesiredStateSourceEntry[] | null => {
  const start = problems.length;
  const add = (where: string, msg: string) =>
    problems.push(`IP_DESIRED_STATE_FILE: ${file}: ${where}${msg} (see ${DESIRED_STATE_DOC})`);
  let raw: unknown;
  try {
    raw = JSON.parse(read(file));
  } catch (err) {
    add("", `the file ${err instanceof SyntaxError ? "is not valid JSON" : "cannot be read"}`);
    return null;
  }
  const parsed = desiredStateFileSchema.safeParse(raw);
  if (!parsed.success) {
    const list =
      raw && typeof raw === "object" && Array.isArray((raw as { sources?: unknown }).sources)
        ? ((raw as { sources: unknown[] }).sources as unknown[])
        : [];
    for (const issue of parsed.error.issues) {
      const [top, i] = issue.path;
      if (top === "sources" && typeof i === "number") {
        const entry = list[i];
        const id =
          entry && typeof entry === "object" && typeof (entry as { id?: unknown }).id === "string"
            ? ` "${(entry as { id: string }).id}"`
            : "";
        const rest = issue.path.slice(2).join(".");
        add(`sources[${i}]${id}: ${rest}${rest ? ": " : ""}`, issue.message);
      } else {
        const where = issue.path.join(".");
        add(where ? `${where}: ` : "", issue.message);
      }
    }
    return null;
  }
  const seen = new Set<string>();
  const out: DesiredStateSourceEntry[] = [];
  parsed.data.sources.forEach((s, i) => {
    const at = `sources[${i}] "${s.id}": `;
    if (seen.has(s.id)) add(at, "duplicate source id");
    seen.add(s.id);
    const role = s.role ?? "declared";
    const unused = (keys: readonly ("root" | "patterns" | "hosts" | "host")[]) => {
      for (const k of keys) {
        if (s[k] !== undefined) add(at, `${k} is not used by adapter ${s.adapter}`);
      }
    };
    if (s.adapter === "iac-dir") {
      if (s.root === undefined) add(at, "root is required");
      if (s.patterns === undefined || s.patterns.length === 0) {
        add(at, "patterns must list at least one pattern");
      } else {
        for (const p of s.patterns) {
          try {
            compilePattern(p, s.host !== undefined);
          } catch (err) {
            add(at, err instanceof Error ? err.message : `pattern "${p}" is not valid`);
          }
        }
      }
    } else if (s.adapter === "catalog") {
      unused(["root", "patterns", "hosts", "host"]);
      if (!hasCatalog) {
        add(at, "adapter catalog needs the service catalog; set IP_CATALOG or IP_CATALOG_FILE");
      }
    } else {
      unused(["root", "patterns", "hosts", "host"]);
      if (role !== "declared") add(at, "role on-host is not used by adapter fake");
      if (env.NODE_ENV === "production") {
        add(at, "adapter fake is not allowed when NODE_ENV=production");
      }
    }
    out.push({
      id: s.id,
      adapter: s.adapter,
      role,
      ...(s.root !== undefined ? { root: s.root } : {}),
      ...(s.patterns !== undefined ? { patterns: s.patterns } : {}),
      ...(s.hosts !== undefined ? { hosts: s.hosts } : {}),
      ...(s.host !== undefined ? { host: s.host } : {}),
    });
  });
  return problems.length > start ? null : out;
};

/**
 * Parses and checks the secrets file (spec 057); problems name the file, the source and the key,
 * and point at docs/secrets.md. Nothing here is a value: a token is named by `tokenEnv`.
 */
const readSecretsFile = (
  file: string,
  read: ReadSecretFile,
  env: Readonly<Record<string, string | undefined>>,
  hasDesiredState: boolean,
  problems: string[],
): Extract<SecretsConfig, { source: "file" }> | null => {
  const start = problems.length;
  const add = (where: string, msg: string) =>
    problems.push(`IP_SECRETS_FILE: ${file}: ${where}${msg} (see ${SECRETS_DOC})`);
  let raw: unknown;
  try {
    raw = JSON.parse(read(file));
  } catch (err) {
    add("", `the file ${err instanceof SyntaxError ? "is not valid JSON" : "cannot be read"}`);
    return null;
  }
  const parsed = secretsFileSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const [top, i] = issue.path;
      if (top === "sources" && typeof i === "number") {
        const rest = issue.path.slice(2).join(".");
        add(`sources[${i}]: ${rest}${rest ? ": " : ""}`, issue.message);
      } else {
        const where = issue.path.join(".");
        add(where ? `${where}: ` : "", issue.message);
      }
    }
    return null;
  }
  const seen = new Set<string>();
  const sources: SecretSourceEntry[] = [];
  parsed.data.sources.forEach((s, i) => {
    const at = `sources[${i}] "${s.id}": `;
    if (seen.has(s.id)) add(at, "duplicate source id");
    seen.add(s.id);
    const unused = (keys: readonly ("url" | "tokenEnv" | "keyPatterns" | "secretPaths")[]) => {
      for (const k of keys) {
        if (s[k] !== undefined) add(at, `${k} is not used by adapter ${s.adapter}`);
      }
    };
    if (s.adapter === "vaultwarden") {
      unused(["keyPatterns", "secretPaths"]);
      if (s.url === undefined) add(at, "url is required (the origin of bw serve)");
      else if (!httpUrl.safeParse(s.url).success) add(at, "url must be an http(s) URL");
      if (s.tokenEnv !== undefined && (env[s.tokenEnv] ?? "") === "") {
        add(at, `tokenEnv ${s.tokenEnv} is not set`);
      }
    } else if (s.adapter === "stack-refs") {
      unused(["url", "tokenEnv"]);
      if (!hasDesiredState) {
        add(
          at,
          "adapter stack-refs reads the desired-state sources; set IP_DESIRED_STATE_FILE (docs/desired-state.md)",
        );
      }
    } else {
      unused(["url", "tokenEnv", "keyPatterns", "secretPaths"]);
      if (env.NODE_ENV === "production") {
        add(at, "adapter fake is not allowed when NODE_ENV=production");
      }
    }
    sources.push({
      id: s.id,
      adapter: s.adapter,
      ...(s.url !== undefined ? { url: s.url } : {}),
      ...(s.tokenEnv !== undefined ? { tokenEnv: s.tokenEnv } : {}),
      ...(s.keyPatterns !== undefined ? { keyPatterns: s.keyPatterns } : {}),
      ...(s.secretPaths !== undefined ? { secretPaths: s.secretPaths } : {}),
    });
  });
  if (problems.length > start) return null;
  return {
    source: "file",
    file,
    sources,
    mappings: parsed.data.mappings.map((m) => ({ ref: m.ref, entry: m.entry })),
    rotation: parsed.data.rotation.map((r) => ({
      match: r.match,
      rotateEveryDays: r.rotateEveryDays,
      runbook: r.runbook ?? null,
    })),
  };
};

const PROXY_DOC = "docs/proxy-routes.md";
const IMAGE_UPDATES_DOC = "docs/image-updates.md";
const DNS_DOC = "docs/dns-records.md";

/**
 * Parses and checks the network file (spec 074); problems name the file, the instance and the key,
 * and point at docs/proxy-routes.md or docs/dns-records.md. Nothing here is a value: the Pi-hole
 * app password is named by `passwordEnv` or `passwordFile`, never written here.
 */
const readNetworkFile = (
  file: string,
  read: ReadSecretFile,
  env: Readonly<Record<string, string | undefined>>,
  hygiene: HygieneConfig | null,
  problems: string[],
): Extract<NetworkConfig, { source: "file" }> | null => {
  const start = problems.length;
  const add = (doc: string, where: string, msg: string) =>
    problems.push(`IP_NETWORK_FILE: ${file}: ${where}${msg} (see ${doc})`);
  let raw: unknown;
  try {
    raw = JSON.parse(read(file));
  } catch (err) {
    add(
      PROXY_DOC,
      "",
      `the file ${err instanceof SyntaxError ? "is not valid JSON" : "cannot be read"}`,
    );
    return null;
  }
  const parsed = networkFileSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const [top, i] = issue.path;
      const doc = top === "dns" ? DNS_DOC : PROXY_DOC;
      if ((top === "proxies" || top === "dns") && typeof i === "number") {
        const rest = issue.path.slice(2).join(".");
        add(doc, `${top}[${i}]: ${rest}${rest ? ": " : ""}`, issue.message);
      } else {
        const where = issue.path.join(".");
        add(doc, where ? `${where}: ` : "", issue.message);
      }
    }
    return null;
  }
  const data: NetworkFile = parsed.data;
  const production = env.NODE_ENV === "production";
  const proxies: NetworkProxyEntry[] = [];
  const seenProxy = new Set<string>();
  data.proxies.forEach((p, i) => {
    const at = `proxies[${i}] "${p.id}": `;
    if (seenProxy.has(p.id)) add(PROXY_DOC, at, "duplicate instance id");
    seenProxy.add(p.id);
    if (p.adapter === "traefik-file") {
      if (p.dir === undefined) {
        add(PROXY_DOC, at, "dir is required (the directory Traefik's file provider watches)");
      } else if (p.transport === "ssh" && !p.dir.startsWith("/")) {
        add(PROXY_DOC, at, "dir must be an absolute path for transport ssh");
      }
      if (p.transport === "ssh") {
        if (p.host === undefined) {
          add(PROXY_DOC, at, "host is required for transport ssh (a host-access entity)");
        }
      } else if (p.host !== undefined) {
        add(PROXY_DOC, at, "host is only used by transport ssh");
      }
    } else {
      for (const k of ["dir", "host"] as const) {
        if (p[k] !== undefined) add(PROXY_DOC, at, `${k} is not used by adapter fake`);
      }
      if (production) add(PROXY_DOC, at, "adapter fake is not allowed when NODE_ENV=production");
    }
    proxies.push({
      id: p.id,
      adapter: p.adapter,
      transport: p.transport,
      prefix: p.prefix,
      ...(p.service !== undefined ? { service: p.service } : {}),
      ...(p.dir !== undefined ? { dir: p.dir } : {}),
      ...(p.host !== undefined ? { host: p.host } : {}),
    });
  });
  const dns: NetworkDnsEntry[] = [];
  const seenDns = new Set<string>();
  data.dns.forEach((d, i) => {
    const at = `dns[${i}] "${d.id}": `;
    if (seenDns.has(d.id)) add(DNS_DOC, at, "duplicate instance id");
    seenDns.add(d.id);
    if (d.adapter === "pihole") {
      if (d.url === undefined) add(DNS_DOC, at, "url is required (the Pi-hole base URL)");
      else if (!/^https?:\/\//.test(d.url)) add(DNS_DOC, at, "url must be an http(s) URL");
      if (d.passwordEnv === undefined && d.passwordFile === undefined) {
        add(DNS_DOC, at, "passwordEnv or passwordFile is required (the Pi-hole v6 app password)");
      } else if (d.passwordEnv !== undefined && d.passwordFile !== undefined) {
        add(DNS_DOC, at, "set either passwordEnv or passwordFile, not both");
      } else if (d.passwordEnv !== undefined && (env[d.passwordEnv] ?? "") === "") {
        add(DNS_DOC, at, `passwordEnv ${d.passwordEnv} is not set`);
      }
    } else {
      for (const k of ["url", "passwordEnv", "passwordFile"] as const) {
        if (d[k] !== undefined) add(DNS_DOC, at, `${k} is not used by adapter fake`);
      }
      if (d.caFile !== null) add(DNS_DOC, at, "caFile is not used by adapter fake");
      if (production) add(DNS_DOC, at, "adapter fake is not allowed when NODE_ENV=production");
    }
    dns.push({
      id: d.id,
      adapter: d.adapter,
      caFile: d.caFile,
      ...(d.service !== undefined ? { service: d.service } : {}),
      ...(d.url !== undefined ? { url: d.url } : {}),
      ...(d.passwordEnv !== undefined ? { passwordEnv: d.passwordEnv } : {}),
      ...(d.passwordFile !== undefined ? { passwordFile: d.passwordFile } : {}),
    });
  });
  if (proxies.length === 0 && dns.length === 0) {
    add(PROXY_DOC, "", "list at least one proxy or one dns instance");
  }
  if (problems.length > start) return null;
  return { source: "file", file, declarations: data.declarations, proxies, dns };
};

/** What the image-updates file is checked against: the rest of the configuration. */
interface ImageUpdatesContext {
  /** Ids of the desired-state sources; null when none is configured. */
  readonly desiredIds: ReadonlySet<string> | null;
  readonly history: Config["history"];
  readonly change: Config["change"];
  readonly demo: boolean;
}

/** The id of the demo desired-state source (`createDemoDesiredState`). */
const DEMO_DESIRED_STATE_ID = "demo-repo";
/** The repository the demo forge's change side holds (forge-fake `DEMO_FORGE_REPO`). */
const DEMO_CHANGE_REPO = "example/infra";

/**
 * Parses and checks the image-updates file (spec 075); problems name the file, the source and the
 * key, and point at docs/image-updates.md. Nothing here is a value: a registry's credentials are
 * named by `usernameEnv` and `passwordEnv`, read when the source is built.
 */
const readImageUpdatesFile = (
  file: string,
  read: ReadSecretFile,
  env: Readonly<Record<string, string | undefined>>,
  ctx: ImageUpdatesContext,
  problems: string[],
): Extract<ImageUpdatesConfig, { source: "file" }> | null => {
  const start = problems.length;
  const add = (where: string, msg: string) =>
    problems.push(`IP_IMAGE_UPDATES_FILE: ${file}: ${where}${msg} (see ${IMAGE_UPDATES_DOC})`);
  let raw: unknown;
  try {
    raw = JSON.parse(read(file));
  } catch (err) {
    add("", `the file ${err instanceof SyntaxError ? "is not valid JSON" : "cannot be read"}`);
    return null;
  }
  const parsed = imageUpdatesFileSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const [top, i] = issue.path;
      if (top === "sources" && typeof i === "number") {
        const rest = issue.path.slice(2).join(".");
        add(`sources[${i}]: ${rest}${rest ? ": " : ""}`, issue.message);
      } else {
        const where = issue.path.join(".");
        add(where ? `${where}: ` : "", issue.message);
      }
    }
    return null;
  }
  const production = env.NODE_ENV === "production";
  const changeRepos = ctx.change?.repos ?? (ctx.demo ? [DEMO_CHANGE_REPO] : []);
  const sources = parsed.data.sources;
  if (sources.length === 0) add("", "list at least one source");
  sources.forEach((s, i) => {
    const at = `sources[${i}] "${s.id}": `;
    if (s.adapter === "fake") {
      if (production) add(at, "adapter fake is not allowed when NODE_ENV=production");
    } else if (ctx.desiredIds === null) {
      add(
        at,
        `desiredState ${s.desiredState} needs a desired-state source; set IP_DESIRED_STATE_FILE (docs/desired-state.md)`,
      );
    } else if (!ctx.desiredIds.has(s.desiredState)) {
      add(
        at,
        `desiredState ${s.desiredState} is not a source of the desired-state configuration (${[...ctx.desiredIds].join(", ")})`,
      );
    }
    if (s.adapter === "renovate-pr" && ctx.history === null && !ctx.demo) {
      add(
        at,
        "adapter renovate-pr reads pull requests through the history forge; set IP_HISTORY_REPOS and IP_GITHUB_TOKEN",
      );
    }
    if (s.adapter === "registry") {
      s.registries.forEach((r, j) => {
        const rat = `${at}registries[${j}] "${r.host}": `;
        if ((r.usernameEnv === undefined) !== (r.passwordEnv === undefined)) {
          add(rat, "usernameEnv and passwordEnv go together");
          return;
        }
        for (const k of ["usernameEnv", "passwordEnv"] as const) {
          const name = r[k];
          if (name !== undefined && (env[name] ?? "") === "") add(rat, `${k} ${name} is not set`);
        }
      });
    }
    if (s.bump !== undefined) {
      if (s.adapter === "fake" && ctx.desiredIds === null) {
        add(
          at,
          "bump needs a desired-state source to read the declared files; set IP_DESIRED_STATE_FILE",
        );
      }
      if (!changeRepos.includes(s.bump.repo)) {
        add(
          at,
          `bump.repo ${s.bump.repo} is not in IP_CHANGE_REPOS (the repositories a change may target)`,
        );
      }
    }
  });
  if (problems.length > start) return null;
  return { source: "file", file, sources };
};

/**
 * Parses and checks the deploy file (spec 058); problems name the file, the runner and the key, and
 * point at docs/deploy-runners.md. Nothing here is a value: a token is named by `tokenEnv`.
 */
const readDeployFile = (
  file: string,
  read: ReadSecretFile,
  env: Readonly<Record<string, string | undefined>>,
  hasDesiredState: boolean,
  problems: string[],
): Extract<DeployConfig, { source: "file" }> | null => {
  const start = problems.length;
  const add = (where: string, msg: string) =>
    problems.push(`IP_DEPLOY_FILE: ${file}: ${where}${msg} (see ${DEPLOY_DOC})`);
  let raw: unknown;
  try {
    raw = JSON.parse(read(file));
  } catch (err) {
    add("", `the file ${err instanceof SyntaxError ? "is not valid JSON" : "cannot be read"}`);
    return null;
  }
  const parsed = deployFileSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const [top, i] = issue.path;
      if (top === "runners" && typeof i === "number") {
        const rest = issue.path.slice(2).join(".");
        add(`runners[${i}]: ${rest}${rest ? ": " : ""}`, issue.message);
      } else {
        const where = issue.path.join(".");
        add(where ? `${where}: ` : "", issue.message);
      }
    }
    return null;
  }
  if (!hasDesiredState) {
    add(
      "",
      "deploys read the declared files and revisions from the desired-state sources; set IP_DESIRED_STATE_FILE (docs/desired-state.md)",
    );
  }
  const seen = new Set<string>();
  const runners: DeployRunnerSettings[] = [];
  parsed.data.runners.forEach((r, i) => {
    const at = `runners[${i}] "${r.id}": `;
    if (seen.has(r.id)) add(at, "duplicate runner id");
    seen.add(r.id);
    const allowed = new Set<string>([
      ...DEPLOY_KIND_KEYS[r.kind],
      ...(r.kind === "fake" ? [] : DEPLOY_COMMON_KEYS),
    ]);
    for (const key of Object.keys(r)) {
      if (["id", "kind", "stacks"].includes(key)) continue;
      if (!allowed.has(key)) add(at, `${key} is not used by kind ${r.kind}`);
    }
    r.stacks.forEach((g, j) => {
      if (!g.includes("/")) {
        add(
          at,
          `stacks[${j}] "${g}" must be a glob over <host>/<stack>, such as docker-example-01/* or */shop`,
        );
      }
    });
    if (r.kind === "ansible" && r.playbook === undefined) add(at, "playbook is required");
    if (r.kind === "compose" && r.directory === undefined) {
      add(
        at,
        "directory is required (the stack's directory on the host, such as /srv/stacks/{stack})",
      );
    }
    if (r.kind === "script" && r.command === undefined) add(at, "command is required");
    for (const [j, p] of (r.redact ?? []).entries()) {
      try {
        new RegExp(p);
      } catch {
        add(at, `redact[${j}] is not a valid regular expression`);
      }
    }
    const tokenEnv = r.tokenEnv === undefined ? undefined : [r.tokenEnv].flat();
    for (const name of tokenEnv ?? []) {
      if ((env[name] ?? "") === "") add(at, `tokenEnv ${name} is not set`);
    }
    // A {keyFile} placeholder needs a keyFile to fill it.
    const templated = [
      r.playbook,
      r.inventory,
      r.extraVars,
      r.directory,
      ...(r.command ?? []),
      ...(r.args ?? []),
      ...(r.transport ?? []),
      ...(r.deployArgs ?? []),
      ...(r.dryRunArgs ?? []),
    ];
    if (r.keyFile === undefined && templated.some((t) => t?.includes("{keyFile}"))) {
      add(at, "{keyFile} is used but keyFile is not set");
    }
    const placeholder = /\{([A-Za-z]+)\}/g;
    for (const t of templated) {
      for (const m of (t ?? "").matchAll(placeholder)) {
        if (!["host", "stack", "revision", "keyFile"].includes(m[1] ?? "")) {
          add(at, `{${m[1]}} is not a placeholder; use {host}, {stack}, {revision} or {keyFile}`);
        }
      }
    }
    if (r.kind === "fake" && env.NODE_ENV === "production") {
      add(at, "kind fake is not allowed when NODE_ENV=production");
    }
    runners.push({
      id: r.id,
      kind: r.kind,
      stacks: r.stacks,
      ...(r.command !== undefined ? { command: r.command } : {}),
      ...(r.args !== undefined ? { args: r.args } : {}),
      ...(r.env !== undefined ? { env: r.env } : {}),
      ...(tokenEnv !== undefined ? { tokenEnv } : {}),
      ...(r.redact !== undefined ? { redact: r.redact } : {}),
      ...(r.deadlineSec !== undefined ? { deadlineSec: r.deadlineSec } : {}),
      ...(r.keyFile !== undefined ? { keyFile: r.keyFile } : {}),
      ...(r.cwd !== undefined ? { cwd: r.cwd } : {}),
      ...(r.previews !== undefined ? { previews: r.previews } : {}),
      ...(r.playbook !== undefined ? { playbook: r.playbook } : {}),
      ...(r.inventory !== undefined ? { inventory: r.inventory } : {}),
      ...(r.extraVars !== undefined ? { extraVars: r.extraVars } : {}),
      ...(r.stdoutCallback !== undefined ? { stdoutCallback: r.stdoutCallback } : {}),
      ...(r.transport !== undefined ? { transport: r.transport } : {}),
      ...(r.directory !== undefined ? { directory: r.directory } : {}),
      ...(r.deployArgs !== undefined ? { deployArgs: r.deployArgs } : {}),
      ...(r.dryRunArgs !== undefined ? { dryRunArgs: r.dryRunArgs } : {}),
    });
  });
  return problems.length > start ? null : { source: "file", file, runners };
};

/**
 * Parses and checks the IaC file (spec 073); problems name the file, the workspace and the key,
 * and point at docs/iac-runners.md (workspaces) or docs/drift-checks.md (reconcile). Nothing here is
 * a value: the tool's credentials are named by `env`.
 */
const readIacFile = (
  file: string,
  read: ReadSecretFile,
  env: Readonly<Record<string, string | undefined>>,
  hasDeploy: boolean,
  changeRepos: readonly string[] | null,
  problems: string[],
): Extract<IacConfig, { source: "file" }> | null => {
  const start = problems.length;
  const add = (where: string, msg: string, doc = IAC_DOC) =>
    problems.push(`IP_IAC_FILE: ${file}: ${where}${msg} (see ${doc})`);
  let raw: unknown;
  try {
    raw = JSON.parse(read(file));
  } catch (err) {
    add("", `the file ${err instanceof SyntaxError ? "is not valid JSON" : "cannot be read"}`);
    return null;
  }
  const parsed = iacFileSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const [top, i] = issue.path;
      if (top === "workspaces" && typeof i === "number") {
        const rest = issue.path.slice(2).join(".");
        add(`workspaces[${i}]: ${rest}${rest ? ": " : ""}`, issue.message);
      } else if (top === "profiles" && typeof i === "number") {
        add(`profiles[${i}]: `, issue.message, PROVISIONING_DOC);
      } else if (top === "reconcile" && typeof i === "number") {
        add(`reconcile[${i}]: `, issue.message, DRIFT_CHECKS_DOC);
      } else {
        const where = issue.path.join(".");
        add(where ? `${where}: ` : "", issue.message);
      }
    }
    return null;
  }
  const { workspaces: list, reconcile, terraform: tf } = parsed.data;
  if (list.length === 0 && reconcile.length === 0) {
    add("", "list at least one workspace, or a reconcile entry");
  }
  if (reconcile.length > 0 && !hasDeploy) {
    add(
      "reconcile: ",
      "reconcile proposes deploy plans, so it needs deploy runners; set IP_DEPLOY_FILE (docs/deploy-runners.md)",
      DRIFT_CHECKS_DOC,
    );
  }
  const seen = new Set<string>();
  const workspaces: IacWorkspaceSettings[] = [];
  list.forEach((w, i) => {
    const at = `workspaces[${i}] "${w.id}": `;
    if (seen.has(w.id)) add(at, "duplicate workspace id");
    seen.add(w.id);
    const allowed = new Set<string>(IAC_ADAPTER_KEYS[w.adapter]);
    for (const key of Object.keys(w)) {
      if (["id", "adapter"].includes(key)) continue;
      if (!allowed.has(key)) add(at, `${key} is not used by adapter ${w.adapter}`);
    }
    if (w.adapter === "terraform" && w.root === undefined) {
      add(at, "root is required (the directory the plan runs in)");
    }
    if (w.adapter === "fake" && env.NODE_ENV === "production") {
      add(at, "adapter fake is not allowed when NODE_ENV=production");
    }
    workspaces.push({
      id: w.id,
      adapter: w.adapter,
      ...(w.root !== undefined ? { root: w.root } : {}),
      ...(w.binary !== undefined ? { binary: w.binary } : {}),
      ...(w.varFiles !== undefined ? { varFiles: w.varFiles } : {}),
      ...(w.env !== undefined ? { env: w.env } : {}),
      ...(w.timeoutSec !== undefined ? { timeoutSec: w.timeoutSec } : {}),
      ...(w.applyTimeoutSec !== undefined ? { applyTimeoutSec: w.applyTimeoutSec } : {}),
      ...(w.copyExclude !== undefined ? { copyExclude: w.copyExclude } : {}),
    });
  });
  // Provisioning profiles (spec 076): each is parsed on its own, then checked against the file's
  // workspaces and the repositories a change may target.
  const profiles: ProvisioningProfile[] = [];
  const profileIds = new Set<string>();
  parsed.data.profiles.forEach((raw, i) => {
    const one = provisioningProfileSchema.safeParse(raw);
    if (!one.success) {
      const id =
        typeof raw === "object" && raw !== null && typeof (raw as { id?: unknown }).id === "string"
          ? ` "${(raw as { id: string }).id}"`
          : "";
      for (const issue of one.error.issues) {
        const where = issue.path.join(".");
        add(`profiles[${i}]${id}: ${where}${where ? ": " : ""}`, issue.message, PROVISIONING_DOC);
      }
      return;
    }
    const p = one.data;
    const at = `profiles[${i}] "${p.id}": `;
    if (profileIds.has(p.id)) add(at, "profile id is listed twice", PROVISIONING_DOC);
    profileIds.add(p.id);
    if (!workspaces.some((w) => w.id === p.workspace)) {
      add(at, `workspace "${p.workspace}" is not a workspace of this file`, PROVISIONING_DOC);
    }
    if (changeRepos === null || !changeRepos.includes(p.repo)) {
      add(
        at,
        `repo ${p.repo} is not listed in IP_CHANGE_REPOS (a pull request needs a write token for it)`,
        PROVISIONING_DOC,
      );
    }
    profiles.push(p);
  });
  return problems.length > start
    ? null
    : {
        source: "file",
        file,
        workspaces,
        reconcile,
        profiles,
        terraform: {
          apply: tf.apply,
          ...(tf.planTtlSec !== undefined ? { planTtlSec: tf.planTtlSec } : {}),
          ...(tf.planDir !== undefined ? { planDir: tf.planDir } : {}),
        },
      };
};

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Parses and checks the storage deployment file (spec 060, FR-003). The file is JSON, which is
 * YAML 1.2 (no YAML parser is a dependency of this repository; see deviations D27). Problems name
 * the file, the entry and the rule, never a credential. Each credential is named by an environment
 * variable that must be set; the SSH key is named by a variable that holds its path.
 */
const readStorageFile = (
  file: string,
  read: ReadSecretFile,
  env: Readonly<Record<string, string | undefined>>,
  problems: string[],
  proxmoxHypervisor: boolean,
): StorageConfigFile | null => {
  const start = problems.length;
  const add = (where: string, msg: string) =>
    problems.push(`IP_STORAGE_FILE: ${file}: ${where}${msg}`);
  let raw: unknown;
  try {
    raw = JSON.parse(read(file));
  } catch (err) {
    add("", `the file ${err instanceof SyntaxError ? "is not valid JSON" : "cannot be read"}`);
    return null;
  }
  const parsed = storageConfigFileSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      add(issue.path.length > 0 ? `${issue.path.join(".")}: ` : "", issue.message);
    }
    return null;
  }
  const f = parsed.data;
  if (f.instances.length === 0) add("", "must list at least one instance");
  const instances = new Set<string>();
  f.instances.forEach((i, n) => {
    const at = `instances[${n}] "${i.name}": `;
    if (instances.has(i.name)) add(at, "duplicate instance name");
    instances.add(i.name);
    const declared = new Set<string>();
    i.shares.forEach((sh, k) => {
      if (declared.has(sh.name)) add(`${at}shares[${k}] "${sh.name}": `, "duplicate share name");
      declared.add(sh.name);
    });
    if (i.kind === "fake") {
      add(at, "kind fake is only for the demo (IP_STORAGE=fake)");
      return;
    }
    if (i.kind === "proxmox") {
      // Spec 108 R4: it reads through the configured Proxmox connection and names nothing else.
      if (!proxmoxHypervisor) {
        add(at, "kind proxmox needs IP_HYPERVISOR=proxmox (see docs/storage.md)");
      }
      for (const k of ["url", "userEnv", "passwordEnv", "caFile"] as const) {
        if (i[k] !== undefined)
          add(at, `${k} is not allowed for kind proxmox (see docs/storage.md)`);
      }
      if (i.shares.length > 0) {
        add(at, "shares is not allowed for kind proxmox (see docs/storage.md)");
      }
      return;
    }
    if (i.url === undefined) add(at, "url is required");
    else if (!httpUrl.safeParse(i.url).success) add(at, "url must be an http(s) URL");
    for (const k of ["userEnv", "passwordEnv"] as const) {
      const name = i[k];
      if (name === undefined) add(at, `${k} is required`);
      else if (!ENV_NAME.test(name)) add(at, `${k} must be an environment variable name`);
      else if ((env[name] ?? "") === "") add(at, `${k} ${name} is not set`);
    }
  });
  const probes = new Set<string>();
  f.probes.forEach((p, n) => {
    const at = `probes[${n}] "${p.name}": `;
    if (probes.has(p.name)) add(at, "duplicate probe name");
    probes.add(p.name);
    if (p.kind === "fake") {
      add(at, "kind fake is only for the demo (IP_STORAGE=fake)");
      return;
    }
    if (!ENV_NAME.test(p.keyFileEnv)) add(at, "keyFileEnv must be an environment variable name");
    else if ((env[p.keyFileEnv] ?? "") === "") add(at, `keyFileEnv ${p.keyFileEnv} is not set`);
  });
  const seen = new Set<string>();
  f.mounts.forEach((m, n) => {
    const at = `mounts[${n}] ${m.host}:${m.mountPoint}: `;
    const id = `${m.host}\u0000${m.mountPoint}`;
    if (seen.has(id)) add(at, "duplicate mount (host and mount point)");
    seen.add(id);
    if (!probes.has(m.probe)) add(at, `probe "${m.probe}" is not a listed probe`);
    const instance = m.share.slice(0, m.share.indexOf("/"));
    if (!instances.has(instance)) add(at, `share "${m.share}" names no listed instance`);
  });
  return problems.length > start ? null : f;
};

/**
 * Parses and checks the certificate renewal file (spec 111 R3). JSON `{ "entries": [...] }`. Problems
 * name the file, the entry and the rule, and point at docs/cert-renewal.md; they never echo a
 * command argument. Whether an entry's item is one the expiry watch reports, and whether its host is
 * a host-access entity, is checked per call, not here.
 */
const readCertRenewalFile = (
  file: string,
  read: ReadSecretFile,
  problems: string[],
): readonly CertRenewalEntry[] | null => {
  const start = problems.length;
  const add = (where: string, msg: string) =>
    problems.push(`IP_CERT_RENEWAL_FILE: ${file}: ${where}${msg} (see docs/cert-renewal.md)`);
  let raw: unknown;
  try {
    raw = JSON.parse(read(file));
  } catch (err) {
    add("", `the file ${err instanceof SyntaxError ? "is not valid JSON" : "cannot be read"}`);
    return null;
  }
  const parsed = certRenewalFileSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      add(issue.path.length > 0 ? `${issue.path.join(".")}: ` : "", issue.message);
    }
    return null;
  }
  return problems.length > start ? null : parsed.data.entries;
};

/**
 * Parses and checks the discovery file (spec 129 R1). JSON. Problems name the file, the entry and the
 * rule, point at docs/discovery.md, and never echo a credential: a Pi-hole password and a NetBox
 * token are named by environment variables that must be set.
 */
const readDiscoveryFile = (
  file: string,
  read: ReadSecretFile,
  env: Readonly<Record<string, string | undefined>>,
  problems: string[],
): DiscoveryFile | null => {
  const start = problems.length;
  const add = (where: string, msg: string) =>
    problems.push(`IP_DISCOVERY_FILE: ${file}: ${where}${msg} (see docs/discovery.md)`);
  let raw: unknown;
  try {
    raw = JSON.parse(read(file));
  } catch (err) {
    add("", `the file ${err instanceof SyntaxError ? "is not valid JSON" : "cannot be read"}`);
    return null;
  }
  const parsed = discoveryFileSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      add(issue.path.length > 0 ? `${issue.path.join(".")}: ` : "", issue.message);
    }
    return null;
  }
  const f = parsed.data;
  f.instances.forEach((i, n) => {
    const at = `instances[${n}] "${i.name}": `;
    if (i.kind === "pihole-dhcp" && (env[i.passwordEnv] ?? "") === "") {
      add(at, `passwordEnv ${i.passwordEnv} is not set`);
    }
    if (i.kind === "fake") add(at, "kind fake is for the demo; use IP_DISCOVERY=fake");
  });
  if (f.sourceOfTruth?.kind === "netbox" && (env[f.sourceOfTruth.tokenEnv] ?? "") === "") {
    add("sourceOfTruth: ", `tokenEnv ${f.sourceOfTruth.tokenEnv} is not set`);
  }
  if (f.sourceOfTruth?.kind === "fake")
    add("sourceOfTruth: ", "kind fake is for the demo; use IP_DISCOVERY=fake");
  if (f.instances.length === 0 && f.sourceOfTruth === undefined) {
    add("", "must list at least one instance or a sourceOfTruth");
  }
  return problems.length > start ? null : f;
};

/**
 * Parses and checks the expiry watch file (spec 065 D12). JSON. Problems name the file, the entry
 * and the rule, and point at docs/expiry.md; never a credential. A Tailscale API key is named by
 * an environment variable that must be set.
 */
const readExpiryFile = (
  file: string,
  read: ReadSecretFile,
  env: Readonly<Record<string, string | undefined>>,
  problems: string[],
  plugins: ReadonlySet<string>,
): ExpiryConfigFile | null => {
  const start = problems.length;
  const add = (where: string, msg: string) =>
    problems.push(`IP_EXPIRY_FILE: ${file}: ${where}${msg} (see docs/expiry.md)`);
  let raw: unknown;
  try {
    raw = JSON.parse(read(file));
  } catch (err) {
    add("", `the file ${err instanceof SyntaxError ? "is not valid JSON" : "cannot be read"}`);
    return null;
  }
  const parsed = expiryConfigFileSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      add(issue.path.length > 0 ? `${issue.path.join(".")}: ` : "", issue.message);
    }
    return null;
  }
  const f = parsed.data;
  if (f.sources.length === 0) add("", "must list at least one source");
  const names = new Set<string>();
  f.sources.forEach((src, n) => {
    const at = `sources[${n}] "${src.name}": `;
    if (names.has(src.name)) add(at, "duplicate source name");
    names.add(src.name);
    if (src.adapter === "plugin") {
      const bad = pluginRefProblem(src.plugin, plugins);
      if (bad) add(at, bad);
    } else if (src.adapter === "tls") {
      if (src.discover.length > 0) add(at, "discover is not available yet; list the targets");
      if (src.targets.length === 0) add(at, "must list at least one target");
    } else if (src.adapter === "rdap") {
      if (src.domains.length === 0) add(at, "must list at least one domain");
    } else {
      if (!ENV_NAME.test(src.apiKeyEnv)) add(at, "apiKeyEnv must be an environment variable name");
      else if ((env[src.apiKeyEnv] ?? "") === "") add(at, `apiKeyEnv ${src.apiKeyEnv} is not set`);
    }
  });
  for (const kind of ["certificate", "domain", "vpn-key"] as const) {
    const w = f.windows[kind];
    const notice = w?.noticeDays ?? 30;
    const soon = w?.soonDays ?? 7;
    if (soon > notice) add(`windows.${kind}: `, "soonDays must not be more than noticeDays");
  }
  return problems.length > start ? null : f;
};

/**
 * Parses and checks the alerts file (YAML or JSON); problems name the file, the entry and the
 * rule, never a credential. Each token is named by an environment variable that must be set; the
 * value is read later, once, by the wiring.
 */
const readAlertsFile = (
  file: string,
  read: ReadSecretFile,
  env: Readonly<Record<string, string | undefined>>,
  problems: string[],
): AlertsConfig | null => {
  const start = problems.length;
  const add = (where: string, msg: string) =>
    problems.push(`IP_ALERTS_FILE: ${file}: ${where}${msg}`);
  let raw: unknown;
  try {
    raw = parseYaml(read(file)) ?? {};
  } catch (err) {
    add(
      "",
      `the file ${err instanceof Error && err.name.startsWith("YAML") ? "is not valid YAML or JSON" : "cannot be read"}`,
    );
    return null;
  }
  const parsed = alertsConfigSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const where = issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
      add(where, issue.message);
    }
    return null;
  }
  const c = parsed.data;
  const needEnv = (at: string, name: string | undefined) => {
    if (name === undefined) return;
    if (!ENV_NAME.test(name)) add(at, "must name an environment variable");
    else if (env[name] === undefined) add(at, `${name} is not set`);
  };
  c.senders.forEach((s, i) => {
    needEnv(`senders[${i}] "${s.name}": tokenEnv: `, s.tokenEnv);
  });
  c.notifiers.forEach((n, i) => {
    const at = `notifiers[${i}] "${n.name}": `;
    if (n.kind === "fake") {
      add(at, "kind fake is only for the demo (IP_ALERTS=fake)");
      return;
    }
    if (n.url === undefined) add(at, "url is required");
    else if (!httpUrl.safeParse(n.url).success) add(at, "url must be an http(s) URL");
    if (n.tokenEnv === undefined) add(at, "tokenEnv is required");
    needEnv(`${at}tokenEnv: `, n.tokenEnv);
  });
  return problems.length > start ? null : c;
};

/** A Proxmox role name, spliced into an ACL call, so it is held strict. */
const BROKER_ROLE = /^[A-Za-z0-9._-]{1,64}$/;

/**
 * Reads the credential broker's variables (spec 115). Problems name the variable and the rule,
 * never a value. Static is the default for both kinds and needs nothing else.
 */
const readBroker = (
  e: {
    readonly NODE_ENV?: string | undefined;
    readonly IP_BROKER_PROXMOX: "static" | "mint" | "fake";
    readonly IP_BROKER_PVE_ROLE?: string | undefined;
    readonly IP_BROKER_GITHUB: "static" | "app" | "fake";
    readonly IP_BROKER_GITHUB_APP_ID?: string | undefined;
    readonly IP_BROKER_GITHUB_APP_KEY_FILE?: string | undefined;
    readonly IP_BROKER_GITHUB_INSTALLATION_ID?: string | undefined;
    readonly IP_VAULTWARDEN_SERVE_URL?: string | undefined;
    readonly IP_BROKER_ROOT_PROXMOX?: string | undefined;
    readonly IP_BROKER_ROOT_GITHUB?: string | undefined;
    readonly IP_CHANGE_REPOS?: string | undefined;
    readonly IP_AGENT_PR_REPOS?: string | undefined;
  },
  hypervisor: Config["hypervisor"],
  problems: string[],
): BrokerConfig => {
  const serve = e.IP_VAULTWARDEN_SERVE_URL;
  if (serve !== undefined && !httpUrl.safeParse(serve).success) {
    problems.push("IP_VAULTWARDEN_SERVE_URL: must be an http(s) URL");
  }
  const rootOf = (name: "IP_BROKER_ROOT_PROXMOX" | "IP_BROKER_ROOT_GITHUB"): BrokerRootConfig => {
    const item = e[name];
    if (item === undefined) return { source: "env" };
    if (serve === undefined) {
      problems.push(`${name}: needs IP_VAULTWARDEN_SERVE_URL (the vault the item is read from)`);
    }
    return { source: "vaultwarden", item };
  };
  const demoOnly = (name: string) => {
    if (e.NODE_ENV === "production") {
      problems.push(`${name}: fake is not allowed when NODE_ENV=production`);
    }
  };

  const pveMode = e.IP_BROKER_PROXMOX;
  if (pveMode === "mint") {
    if (hypervisor.kind !== "proxmox") {
      problems.push("IP_BROKER_PROXMOX: mint needs IP_HYPERVISOR=proxmox");
    }
    if (e.IP_BROKER_PVE_ROLE === undefined) {
      problems.push("IP_BROKER_PVE_ROLE: is required when IP_BROKER_PROXMOX=mint");
    } else if (!BROKER_ROLE.test(e.IP_BROKER_PVE_ROLE)) {
      problems.push("IP_BROKER_PVE_ROLE: must be a Proxmox role name (letters, digits, . - _)");
    }
  } else {
    if (e.IP_BROKER_PVE_ROLE !== undefined) {
      problems.push("IP_BROKER_PVE_ROLE: is only used with IP_BROKER_PROXMOX=mint");
    }
    if (e.IP_BROKER_ROOT_PROXMOX !== undefined) {
      problems.push("IP_BROKER_ROOT_PROXMOX: is only used with IP_BROKER_PROXMOX=mint");
    }
    if (pveMode === "fake") demoOnly("IP_BROKER_PROXMOX");
  }

  const ghMode = e.IP_BROKER_GITHUB;
  const appVars = [
    "IP_BROKER_GITHUB_APP_ID",
    "IP_BROKER_GITHUB_APP_KEY_FILE",
    "IP_BROKER_GITHUB_INSTALLATION_ID",
    "IP_BROKER_ROOT_GITHUB",
  ] as const;
  if (ghMode === "app") {
    if (e.IP_BROKER_GITHUB_APP_ID === undefined) {
      problems.push("IP_BROKER_GITHUB_APP_ID: is required when IP_BROKER_GITHUB=app");
    }
    if (e.IP_BROKER_GITHUB_APP_KEY_FILE === undefined && e.IP_BROKER_ROOT_GITHUB === undefined) {
      problems.push(
        "IP_BROKER_GITHUB_APP_KEY_FILE: is required when IP_BROKER_GITHUB=app (or name the key's vault item in IP_BROKER_ROOT_GITHUB)",
      );
    }
    if (e.IP_CHANGE_REPOS === undefined && e.IP_AGENT_PR_REPOS === undefined) {
      problems.push(
        "IP_BROKER_GITHUB: app needs IP_CHANGE_REPOS or IP_AGENT_PR_REPOS (the repositories it issues for)",
      );
    }
  } else {
    for (const v of appVars) {
      if (e[v] !== undefined) problems.push(`${v}: is only used with IP_BROKER_GITHUB=app`);
    }
    if (ghMode === "fake") demoOnly("IP_BROKER_GITHUB");
  }

  return {
    proxmox: {
      mode: pveMode,
      role: e.IP_BROKER_PVE_ROLE,
      root: pveMode === "mint" ? rootOf("IP_BROKER_ROOT_PROXMOX") : { source: "env" },
    },
    github: {
      mode: ghMode,
      appId: e.IP_BROKER_GITHUB_APP_ID,
      keyFile: e.IP_BROKER_GITHUB_APP_KEY_FILE,
      installationId: e.IP_BROKER_GITHUB_INSTALLATION_ID,
      root: ghMode === "app" ? rootOf("IP_BROKER_ROOT_GITHUB") : { source: "env" },
    },
    vaultwardenServeUrl: serve !== undefined ? serve.replace(/\/+$/, "") : null,
  };
};

const loadBaseConfig = (env: Env, read: ReadSecretFile): Omit<Config, "realm"> => {
  const { values, problems } = resolveFiles(env, read);
  // Empty strings count as unset, so `X=` in a compose file means "use the default".
  for (const [k, v] of Object.entries(values)) if (v === "") values[k] = undefined;
  // Role `gateway` serves no UI, no sign-in and no hypervisor work (spec 171 D6): the settings only
  // those halves read are filled with inert values, so a gateway container needs the database, the
  // agent keys and the MCP upstream settings, and nothing else.
  if (values.IP_ROLE === "gateway") {
    const inert: Record<string, string> = {
      IP_PUBLIC_URL: "http://localhost",
      IP_SESSION_SECRET: "gateway-role-does-not-use-sessions-0000",
      IP_OIDC_ISSUER: "http://localhost",
      IP_OIDC_CLIENT_ID: "gateway-role",
      IP_OIDC_CLIENT_SECRET: "gateway-role",
      IP_OIDC_OPERATOR_SUBJECTS: "gateway-role",
      IP_HYPERVISOR: "fake",
    };
    for (const [k, v] of Object.entries(inert)) if (values[k] === undefined) values[k] = v;
  }
  const parsed = schema.safeParse(values);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const name = String(issue.path[0] ?? "configuration");
      // issue.message is one of the fixed messages above or zod's generic text; neither holds input.
      problems.push(`${name}: ${issue.message}`);
    }
    throw new ConfigError(problems);
  }
  const e = parsed.data;

  if (e.IP_OIDC_OPERATOR_GROUP === undefined && e.IP_OIDC_OPERATOR_SUBJECTS.length === 0) {
    problems.push(
      "IP_OIDC_OPERATOR_GROUP / IP_OIDC_OPERATOR_SUBJECTS: set at least one; without them nobody is an operator",
    );
  }
  if (e.IP_OIDC_ALLOW_INSECURE_HTTP && e.NODE_ENV === "production") {
    problems.push("IP_OIDC_ALLOW_INSECURE_HTTP: not allowed when NODE_ENV=production");
  }
  if (!isValidTimeZone(e.IP_TIMEZONE)) {
    problems.push("IP_TIMEZONE: must be an IANA time zone name such as UTC or Europe/Berlin");
  }
  let hypervisor: Config["hypervisor"] = { kind: "fake" };
  if (e.IP_HYPERVISOR === "proxmox") {
    const missing = (["IP_PVE_URL", "IP_PVE_TOKEN_ID", "IP_PVE_TOKEN_SECRET"] as const).filter(
      (k) => e[k] === undefined,
    );
    for (const k of missing) problems.push(`${k}: is required when IP_HYPERVISOR=proxmox`);
    if (e.IP_PVE_TOKEN_SECRET !== undefined && /\s/.test(e.IP_PVE_TOKEN_SECRET)) {
      problems.push("IP_PVE_TOKEN_SECRET: must not contain whitespace");
    }
    if (e.IP_PVE_URL !== undefined && !httpUrl.safeParse(e.IP_PVE_URL).success) {
      problems.push("IP_PVE_URL: must be an http(s) URL");
    }
    if ((e.IP_PVE_CONSOLE_USER === undefined) !== (e.IP_PVE_CONSOLE_PASSWORD === undefined)) {
      problems.push(
        e.IP_PVE_CONSOLE_USER === undefined
          ? "IP_PVE_CONSOLE_USER: is required when IP_PVE_CONSOLE_PASSWORD is set"
          : "IP_PVE_CONSOLE_PASSWORD: is required when IP_PVE_CONSOLE_USER is set",
      );
    }
    if (e.IP_PVE_URL && e.IP_PVE_TOKEN_ID && e.IP_PVE_TOKEN_SECRET) {
      hypervisor = {
        kind: "proxmox",
        url: e.IP_PVE_URL,
        tokenId: e.IP_PVE_TOKEN_ID,
        tokenSecret: e.IP_PVE_TOKEN_SECRET,
        caFile: e.IP_PVE_CA_FILE,
        insecureTls: e.IP_PVE_INSECURE_TLS,
        ...(e.IP_PVE_CONSOLE_USER !== undefined && e.IP_PVE_CONSOLE_PASSWORD !== undefined
          ? { console: { user: e.IP_PVE_CONSOLE_USER, password: e.IP_PVE_CONSOLE_PASSWORD } }
          : {}),
      };
    }
  }
  let llm: Config["llm"] = null;
  if (e.IP_LLM_KIND === "fake") {
    if (e.NODE_ENV === "production") {
      problems.push("IP_LLM_KIND: fake is not allowed when NODE_ENV=production");
    }
    llm = { kind: "fake" };
  }
  if (e.IP_LLM_KIND === "openai") {
    if (e.IP_LLM_URL === undefined)
      problems.push("IP_LLM_URL: is required when IP_LLM_KIND=openai");
    else if (!httpUrl.safeParse(e.IP_LLM_URL).success) {
      problems.push("IP_LLM_URL: must be an http(s) URL");
    } else if (endsInChatCompletions(e.IP_LLM_URL)) {
      problems.push(
        "IP_LLM_URL: must be the API base (for example https://llm.example.internal/v1); the adapter appends /chat/completions",
      );
    }
    if (e.IP_LLM_MODEL === undefined) {
      problems.push("IP_LLM_MODEL: is required when IP_LLM_KIND=openai");
    }
    if (
      e.IP_LLM_URL &&
      e.IP_LLM_MODEL &&
      httpUrl.safeParse(e.IP_LLM_URL).success &&
      !endsInChatCompletions(e.IP_LLM_URL)
    ) {
      llm = {
        kind: "openai",
        url: e.IP_LLM_URL,
        apiKey: e.IP_LLM_API_KEY,
        model: e.IP_LLM_MODEL,
        judgeModel: e.IP_LLM_JUDGE_MODEL ?? e.IP_LLM_MODEL,
        ...(e.IP_LLM_TOOL_CALLING ? { toolCalling: true } : {}),
      };
    }
  }
  const models = readModels(e, values, read, problems);
  let akashic: Config["akashic"] = null;
  if (e.IP_AKASHIC_URL !== undefined) {
    if (!httpUrl.safeParse(e.IP_AKASHIC_URL).success) {
      problems.push("IP_AKASHIC_URL: must be an http(s) URL");
    } else {
      akashic = { url: e.IP_AKASHIC_URL, token: e.IP_AKASHIC_TOKEN };
    }
  }
  let fakeSource: Config["fakeSource"] = null;
  if (e.IP_FAKE_SOURCE) {
    if (e.NODE_ENV === "production") {
      problems.push("IP_FAKE_SOURCE: not allowed when NODE_ENV=production");
    }
    if (akashic) {
      problems.push("IP_FAKE_SOURCE: not allowed together with IP_AKASHIC_URL; choose one");
    }
    fakeSource = { controlPort: e.IP_FAKE_SOURCE_CONTROL_PORT ?? null };
  } else if (e.IP_FAKE_SOURCE_CONTROL_PORT !== undefined) {
    problems.push("IP_FAKE_SOURCE_CONTROL_PORT: is only allowed with IP_FAKE_SOURCE=true");
  }
  const { history, change, agentPr } = readGithub(e, problems);
  let knowledge: Config["knowledge"] = null;
  if (e.IP_KNOWLEDGE_STORE === "akashic") {
    if (akashic === null) {
      problems.push(
        "IP_KNOWLEDGE_STORE: akashic needs the Akashic connection; set IP_AKASHIC_URL (and IP_AKASHIC_TOKEN when the endpoint needs one)",
      );
    } else {
      knowledge = { store: "akashic" };
    }
  } else if (e.IP_KNOWLEDGE_STORE === "fake") {
    if (e.NODE_ENV === "production") {
      problems.push("IP_KNOWLEDGE_STORE: fake is not allowed when NODE_ENV=production");
    } else {
      knowledge = { store: "fake" };
    }
  }
  let incidentStore: Config["incident"]["store"] = null;
  if (e.IP_INCIDENT_KNOWLEDGE_STORE === "akashic") {
    if (akashic === null) {
      problems.push(
        "IP_INCIDENT_KNOWLEDGE_STORE: akashic needs the Akashic connection; set IP_AKASHIC_URL (and IP_AKASHIC_TOKEN when the endpoint needs one)",
      );
    } else incidentStore = "akashic";
  } else if (e.IP_INCIDENT_KNOWLEDGE_STORE === "fake") {
    if (e.NODE_ENV === "production") {
      problems.push("IP_INCIDENT_KNOWLEDGE_STORE: fake is not allowed when NODE_ENV=production");
    } else incidentStore = "fake";
  } else if (e.IP_INCIDENT_KNOWLEDGE_STORE === "none") incidentStore = "none";
  const mcpSources =
    e.IP_MCP_SOURCES_FILE === undefined
      ? []
      : (readMcpSources(e.IP_MCP_SOURCES_FILE, read, values, fakeSource !== null, problems) ?? []);
  const auditExportFile =
    e.IP_AUDIT_EXPORT_FILE === undefined
      ? null
      : readAuditExportFile(e.IP_AUDIT_EXPORT_FILE, read, problems);
  const wikis = e.IP_WIKIS_FILE === undefined ? [] : readWikisFile(e.IP_WIKIS_FILE, read, problems);
  const evalSetFiles: Record<string, string> = {};
  const evalSets =
    e.IP_EVAL_SETS === undefined
      ? []
      : readEvalSets(e.IP_EVAL_SETS, read, fakeSource !== null, problems, evalSetFiles);
  const retroParsed = parseRetroConfig(
    values,
    RETRO_MINERS.map((m) => m.id),
  );
  problems.push(...retroParsed.problems);
  const sandbox = parseSandboxConfig(values, read, problems, e.NODE_ENV === "production");
  const memoryParsed = parseMemoryConfig({ ...values, NODE_ENV: e.NODE_ENV });
  problems.push(...memoryParsed.problems);
  let subjectsConfig: SubjectsConfig = {
    defaults: { intervalHours: 24, graceRatio: 0.5 },
    services: [],
  };
  const subjectsFile = e.IP_BACKUP_SUBJECTS_FILE;
  if (subjectsFile !== undefined) {
    try {
      const raw: unknown = JSON.parse(read(subjectsFile));
      const parsedList = subjectsFileSchema.safeParse(raw);
      if (parsedList.success) {
        const { defaults, services } = parsedList.data;
        subjectsConfig = {
          defaults,
          services: services.map((x) => ({
            name: x.name,
            ...(x.intervalHours !== undefined ? { intervalHours: x.intervalHours } : {}),
            ...(x.notBackedUp !== undefined ? { notBackedUp: x.notBackedUp } : {}),
          })),
        };
      } else {
        for (const issue of parsedList.error.issues) {
          const where = issue.path.length ? `${issue.path.join(".")}: ` : "";
          problems.push(`IP_BACKUP_SUBJECTS_FILE: ${subjectsFile}: ${where}${issue.message}`);
        }
      }
    } catch (err) {
      const why = err instanceof SyntaxError ? "is not valid JSON" : "cannot be read";
      problems.push(`IP_BACKUP_SUBJECTS_FILE: ${subjectsFile}: the file ${why}`);
    }
  }
  // The skip list (spec 081, ADR-0043): a file is the baseline; a bad file stops start-up.
  let skipEntries: BackupSkipEntry[] = [];
  const skipFile = e.IP_BACKUP_SKIP_FILE;
  if (skipFile !== undefined) {
    try {
      const parsedSkip = backupSkipFileSchema.safeParse(JSON.parse(read(skipFile)));
      if (parsedSkip.success) skipEntries = parsedSkip.data;
      else {
        for (const issue of parsedSkip.error.issues) {
          const where = issue.path.length ? `${issue.path.join(".")}: ` : "";
          problems.push(`IP_BACKUP_SKIP_FILE: ${skipFile}: ${where}${issue.message}`);
        }
      }
    } catch (err) {
      const why = err instanceof SyntaxError ? "is not valid JSON" : "cannot be read";
      problems.push(`IP_BACKUP_SKIP_FILE: ${skipFile}: the file ${why}`);
    }
  }
  const authzPolicies: { name: string; text: string }[] = [];
  const authzBindings: AuthzBindingInput[] = [];
  if (e.IP_AUTHZ_POLICY_FILE !== undefined) {
    if (e.IP_AUTHZ === "legacy") {
      problems.push("IP_AUTHZ_POLICY_FILE: needs IP_AUTHZ=cedar");
    } else {
      try {
        authzPolicies.push({
          name: e.IP_AUTHZ_POLICY_FILE.split("/").pop() ?? "policies.cedar",
          text: read(e.IP_AUTHZ_POLICY_FILE),
        });
      } catch {
        problems.push(`IP_AUTHZ_POLICY_FILE: ${e.IP_AUTHZ_POLICY_FILE}: the file cannot be read`);
      }
    }
  }
  if (e.IP_AUTHZ_BINDINGS_FILE !== undefined) {
    if (e.IP_AUTHZ === "legacy") {
      problems.push("IP_AUTHZ_BINDINGS_FILE: needs IP_AUTHZ=cedar");
    } else {
      const file = e.IP_AUTHZ_BINDINGS_FILE;
      try {
        const parsedBindings = z.array(authzBindingInputSchema).safeParse(JSON.parse(read(file)));
        if (parsedBindings.success) authzBindings.push(...parsedBindings.data);
        else {
          for (const issue of parsedBindings.error.issues) {
            const where = issue.path.length ? `${issue.path.join(".")}: ` : "";
            problems.push(`IP_AUTHZ_BINDINGS_FILE: ${file}: ${where}${issue.message}`);
          }
        }
      } catch (err) {
        const why = err instanceof SyntaxError ? "is not valid JSON" : "cannot be read";
        problems.push(`IP_AUTHZ_BINDINGS_FILE: ${file}: the file ${why}`);
      }
    }
  }
  const guard = readGuardConfig(e, read, problems);
  let runtime: RuntimeConfig | null = null;
  const runtimeFile = e.IP_RUNTIME_HOSTS_FILE;
  if (e.IP_RUNTIME !== undefined && runtimeFile !== undefined) {
    problems.push("IP_RUNTIME: not allowed together with IP_RUNTIME_HOSTS_FILE; choose one");
  } else if (e.IP_RUNTIME === "fake") {
    if (e.NODE_ENV === "production") {
      problems.push("IP_RUNTIME: fake is not allowed when NODE_ENV=production");
    }
    runtime = { source: "fake", pollSeconds: e.IP_RUNTIME_POLL_SECONDS };
  } else if (runtimeFile !== undefined) {
    const hosts = readRuntimeHosts(runtimeFile, read, values, problems);
    if (hosts) {
      runtime = {
        source: "file",
        file: runtimeFile,
        hosts,
        pollSeconds: e.IP_RUNTIME_POLL_SECONDS,
      };
    }
  }
  let housekeeping: HousekeepingConfig | null = null;
  if (e.IP_HOUSEKEEPING === "proxmox") {
    if (e.IP_HYPERVISOR !== "proxmox") {
      problems.push(
        "IP_HOUSEKEEPING: proxmox needs IP_HYPERVISOR=proxmox (it reuses its connection); see docs/host-housekeeping.md",
      );
    }
    housekeeping = {
      source: "proxmox",
      wearoutPct: e.IP_HOUSEKEEPING_WEAROUT_PCT,
      securityGraceDays: e.IP_HOUSEKEEPING_SECURITY_GRACE_DAYS,
    };
  } else if (e.IP_HOUSEKEEPING === "fake") {
    if (e.NODE_ENV === "production") {
      problems.push("IP_HOUSEKEEPING: fake is not allowed when NODE_ENV=production");
    }
    housekeeping = {
      source: "fake",
      wearoutPct: e.IP_HOUSEKEEPING_WEAROUT_PCT,
      securityGraceDays: e.IP_HOUSEKEEPING_SECURITY_GRACE_DAYS,
    };
  }
  let media: MediaConfig | null = null;
  const mediaFile = e.IP_MEDIA_FILE;
  if (e.IP_MEDIA !== undefined && mediaFile !== undefined) {
    problems.push("IP_MEDIA: not allowed together with IP_MEDIA_FILE; choose one");
  } else if (e.IP_MEDIA === "fake") {
    if (e.NODE_ENV === "production") {
      problems.push("IP_MEDIA: fake is not allowed when NODE_ENV=production");
    }
    media = { source: "fake" };
  } else if (mediaFile !== undefined) {
    const servers = readMediaServers(mediaFile, read, values, problems);
    if (servers) media = { source: "file", file: mediaFile, servers };
  }
  const plugins = new Set<string>();
  const pluginEntries: PluginEntry[] = [];
  if (e.IP_PLUGINS_FILE !== undefined) {
    for (const p of readPluginsFile(e.IP_PLUGINS_FILE, read, values, problems) ?? []) {
      plugins.add(p.name);
      pluginEntries.push(p);
    }
  }
  let pluginExample: Config["pluginExample"] = null;
  if (e.IP_PLUGIN_EXAMPLE_PORT !== undefined) {
    const port = Number(e.IP_PLUGIN_EXAMPLE_PORT);
    if (e.NODE_ENV === "production") {
      problems.push("IP_PLUGIN_EXAMPLE_PORT: not allowed when NODE_ENV=production");
    } else if (!Number.isInteger(port) || port < 1 || port > 65535) {
      problems.push("IP_PLUGIN_EXAMPLE_PORT: must be a port number");
    } else if (plugins.has(DEMO_PLUGIN_NAME)) {
      problems.push(
        `IP_PLUGIN_EXAMPLE_PORT: the demo plugin is named "${DEMO_PLUGIN_NAME}"; IP_PLUGINS_FILE must not use that name`,
      );
    } else {
      pluginExample = { name: DEMO_PLUGIN_NAME, port };
      plugins.add(DEMO_PLUGIN_NAME);
      pluginEntries.push({ name: DEMO_PLUGIN_NAME, url: `http://127.0.0.1:${port}/mcp` });
    }
  }
  let health: HealthConfig | null = null;
  const healthFile = e.IP_HEALTH_SOURCES_FILE;
  if (e.IP_HEALTH !== undefined && healthFile !== undefined) {
    problems.push("IP_HEALTH: not allowed together with IP_HEALTH_SOURCES_FILE; choose one");
  } else if (e.IP_HEALTH === "fake") {
    if (e.NODE_ENV === "production") {
      problems.push("IP_HEALTH: fake is not allowed when NODE_ENV=production");
    }
    health = { source: "fake", pollSeconds: e.IP_HEALTH_POLL_SECONDS };
  } else if (healthFile !== undefined) {
    const sources = readHealthSources(healthFile, read, values, problems, plugins);
    if (sources) {
      health = {
        source: "file",
        file: healthFile,
        sources,
        pollSeconds: e.IP_HEALTH_POLL_SECONDS,
      };
    }
  }
  const metricsHistory: HistoryConfig = {
    instances: readHistory(e.IP_HISTORY, health, e.NODE_ENV === "production", problems),
    rollupDays: e.IP_HISTORY_ROLLUP_DAYS,
  };
  let logs: LogsStoreConfig | null = null;
  const logsFile = e.IP_LOGS_FILE;
  if (e.IP_LOGS !== undefined && logsFile !== undefined) {
    problems.push("IP_LOGS: not allowed together with IP_LOGS_FILE; choose one");
  } else if (e.IP_LOGS === "fake") {
    if (e.NODE_ENV === "production") {
      problems.push("IP_LOGS: fake is not allowed when NODE_ENV=production");
    }
    logs = { source: "fake" };
  } else if (logsFile !== undefined) {
    const cfg = readLogsFile(logsFile, read, values, problems, plugins);
    if (cfg) logs = { source: "file", file: logsFile, config: cfg };
  }
  // The roles (spec 171 D6): `app` reaches the gateway over HTTP, so it needs the address and the
  // service token; `gateway` needs the token to answer the internal routes.
  const gatewayToken = values[e.IP_GATEWAY_TOKEN_ENV];
  if (e.IP_ROLE === "app") {
    if (e.IP_GATEWAY_URL === undefined) {
      problems.push(`IP_GATEWAY_URL: is required when IP_ROLE=app (see ${ROLES_DOC})`);
    } else if (!isHttpUrl(e.IP_GATEWAY_URL)) {
      problems.push(`IP_GATEWAY_URL: must be an http(s) URL (see ${ROLES_DOC})`);
    }
  }
  if (e.IP_ROLE !== "all" && (gatewayToken === undefined || gatewayToken === "")) {
    problems.push(
      `${e.IP_GATEWAY_TOKEN_ENV}: is required when IP_ROLE=${e.IP_ROLE} (see ${ROLES_DOC})`,
    );
  }
  // Tool search (spec 178 D2): off unless asked; the adapter's own keys are checked here, and a
  // problem names the adapter's docs page.
  const searchAdapter = e.IP_GATEWAY_TOOL_SEARCH_ADAPTER ?? "lexical";
  const searchOn = e.IP_GATEWAY_TOOL_SEARCH === "on";
  const searchDoc = `docs/gateway/tool-search-${searchAdapter}.md`;
  let gatewayEmbed: GatewaySearchConfig["embed"] = null;
  if (!searchOn) {
    for (const k of [
      "IP_GATEWAY_TOOL_SEARCH_ADAPTER",
      "IP_GATEWAY_EMBED_URL",
      "IP_GATEWAY_EMBED_MODEL",
      "IP_GATEWAY_EMBED_KEY_ENV",
    ] as const) {
      if (e[k] !== undefined) {
        problems.push(`${k}: is set but IP_GATEWAY_TOOL_SEARCH is not "on" (see ${SEARCH_DOC})`);
      }
    }
  } else if (searchAdapter === "embeddings") {
    if (e.IP_GATEWAY_EMBED_URL === undefined) {
      problems.push(
        `IP_GATEWAY_EMBED_URL: is required for the embeddings adapter (see ${searchDoc})`,
      );
    } else if (!isHttpUrl(e.IP_GATEWAY_EMBED_URL)) {
      problems.push(`IP_GATEWAY_EMBED_URL: must be an http(s) URL (see ${searchDoc})`);
    }
    if (e.IP_GATEWAY_EMBED_MODEL === undefined) {
      problems.push(
        `IP_GATEWAY_EMBED_MODEL: is required for the embeddings adapter (see ${searchDoc})`,
      );
    }
    const keyEnv = e.IP_GATEWAY_EMBED_KEY_ENV;
    if (keyEnv !== undefined) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(keyEnv)) {
        problems.push(
          `IP_GATEWAY_EMBED_KEY_ENV: must be the name of an environment variable (see ${searchDoc})`,
        );
      } else if ((values[keyEnv] ?? "") === "") {
        problems.push(`IP_GATEWAY_EMBED_KEY_ENV: ${keyEnv} is not set (see ${searchDoc})`);
      }
    }
    if (
      e.IP_GATEWAY_EMBED_URL !== undefined &&
      e.IP_GATEWAY_EMBED_MODEL !== undefined &&
      isHttpUrl(e.IP_GATEWAY_EMBED_URL)
    ) {
      gatewayEmbed = {
        url: e.IP_GATEWAY_EMBED_URL,
        model: e.IP_GATEWAY_EMBED_MODEL,
        keyEnv: keyEnv ?? null,
      };
    }
  } else {
    for (const k of [
      "IP_GATEWAY_EMBED_URL",
      "IP_GATEWAY_EMBED_MODEL",
      "IP_GATEWAY_EMBED_KEY_ENV",
    ] as const) {
      if (e[k] !== undefined) {
        problems.push(`${k}: is only used by the embeddings adapter (see ${searchDoc})`);
      }
    }
    if (searchAdapter === "fake" && e.NODE_ENV === "production") {
      problems.push(
        `IP_GATEWAY_TOOL_SEARCH_ADAPTER: fake is not allowed when NODE_ENV=production (see ${searchDoc})`,
      );
    }
  }
  // OAuth callers (spec 180 D1): the issuer is required when on; the other keys mean nothing off.
  const oauthOn = e.IP_GATEWAY_OAUTH === "on";
  let gatewayOAuth: GatewayOAuthConfig = {
    enabled: false,
    issuer: null,
    audience: null,
    jwksUrl: null,
    upstreamsClaim: "mcp_upstreams",
    scopes: [],
  };
  if (!oauthOn) {
    for (const k of [
      "IP_GATEWAY_OAUTH_ISSUER",
      "IP_GATEWAY_OAUTH_AUDIENCE",
      "IP_GATEWAY_OAUTH_JWKS_URL",
      "IP_GATEWAY_OAUTH_UPSTREAMS_CLAIM",
      "IP_GATEWAY_OAUTH_SCOPES",
    ] as const) {
      if (e[k] !== undefined) {
        problems.push(`${k}: is set but IP_GATEWAY_OAUTH is not "on" (see ${OAUTH_DOC})`);
      }
    }
  } else {
    const start = problems.length;
    const url = (
      k: "IP_GATEWAY_OAUTH_ISSUER" | "IP_GATEWAY_OAUTH_AUDIENCE" | "IP_GATEWAY_OAUTH_JWKS_URL",
    ) => {
      const v = e[k];
      if (v === undefined) return undefined;
      if (!isHttpUrl(v)) problems.push(`${k}: must be an http(s) URL (see ${OAUTH_DOC})`);
      else if (e.NODE_ENV === "production" && !v.startsWith("https://")) {
        problems.push(`${k}: must be an https URL when NODE_ENV=production (see ${OAUTH_DOC})`);
      } else return v;
      return undefined;
    };
    if (e.IP_GATEWAY_OAUTH_ISSUER === undefined) {
      problems.push(
        `IP_GATEWAY_OAUTH_ISSUER: is required when IP_GATEWAY_OAUTH=on (see ${OAUTH_DOC})`,
      );
    }
    const issuer = url("IP_GATEWAY_OAUTH_ISSUER");
    const audience = url("IP_GATEWAY_OAUTH_AUDIENCE");
    const jwksUrl = url("IP_GATEWAY_OAUTH_JWKS_URL");
    const claim = e.IP_GATEWAY_OAUTH_UPSTREAMS_CLAIM ?? "mcp_upstreams";
    if (!/^[A-Za-z_][A-Za-z0-9_.:-]{0,63}$/.test(claim)) {
      problems.push(
        `IP_GATEWAY_OAUTH_UPSTREAMS_CLAIM: must be a claim name such as mcp_upstreams (see ${OAUTH_DOC})`,
      );
    }
    const scopes = (e.IP_GATEWAY_OAUTH_SCOPES ?? "").split(/[\s,]+/).filter((s) => s !== "");
    if (problems.length === start && issuer !== undefined) {
      gatewayOAuth = {
        enabled: true,
        issuer: issuer.replace(/\/+$/, ""),
        audience: (audience ?? e.IP_PUBLIC_URL).replace(/\/+$/, ""),
        jwksUrl: jwksUrl ?? null,
        upstreamsClaim: claim,
        scopes,
      };
    }
  }
  let mcpUpstreams: McpUpstreamsConfig | null = null;
  const mcpUpstreamsFile = e.IP_MCP_UPSTREAMS_FILE;
  if (e.IP_MCP_UPSTREAMS !== undefined && mcpUpstreamsFile !== undefined) {
    problems.push("IP_MCP_UPSTREAMS: not allowed together with IP_MCP_UPSTREAMS_FILE; choose one");
  } else if (e.IP_MCP_UPSTREAMS === "fake") {
    if (e.NODE_ENV === "production") {
      problems.push("IP_MCP_UPSTREAMS: fake is not allowed when NODE_ENV=production");
    }
    mcpUpstreams = { source: "fake" };
  } else if (mcpUpstreamsFile !== undefined) {
    const parsedFile = readMcpUpstreamsFile(mcpUpstreamsFile, read, problems);
    if (parsedFile) mcpUpstreams = { source: "file", file: mcpUpstreamsFile, ...parsedFile };
  }
  // Delegation (spec 180 D3, D4): the adapters named here are the ones an upstream may use; an
  // upstream that names another is a start-up problem, with the adapter's docs page.
  const delegationAdapters: DelegationAdapterName[] = [];
  for (const name of (e.IP_DELEGATION_ADAPTERS ?? "").split(/[\s,]+/).filter((n) => n !== "")) {
    const known = delegationAdapterSchema.safeParse(name);
    if (!known.success) {
      problems.push(
        `IP_DELEGATION_ADAPTERS: unknown adapter "${name}"; use a comma list of ${DELEGATION_ADAPTERS.join(", ")} (see ${DELEGATION_DOC})`,
      );
    } else if (known.data === "fake" && e.NODE_ENV === "production") {
      problems.push(
        `IP_DELEGATION_ADAPTERS: fake is not allowed when NODE_ENV=production (see ${delegationDoc("fake")})`,
      );
    } else if (!delegationAdapters.includes(known.data)) delegationAdapters.push(known.data);
  }
  // Self-issued (spec 180 D5): the key's variable NAME, or an ephemeral key for a demo.
  let selfIssued: DelegationConfig["selfIssued"] = null;
  const siDoc = delegationDoc("self-issued");
  if (!delegationAdapters.includes("self-issued")) {
    for (const k of ["IP_DELEGATION_SIGNING_KEY_ENV", "IP_DELEGATION_SIGNING_KEY"] as const) {
      if (e[k] !== undefined) {
        problems.push(
          `${k}: is set but self-issued is not in IP_DELEGATION_ADAPTERS (see ${siDoc})`,
        );
      }
    }
  } else {
    const start = problems.length;
    const keyEnv = e.IP_DELEGATION_SIGNING_KEY_ENV;
    const ephemeral = e.IP_DELEGATION_SIGNING_KEY === "ephemeral";
    if (keyEnv !== undefined && ephemeral) {
      problems.push(
        `IP_DELEGATION_SIGNING_KEY: not allowed together with IP_DELEGATION_SIGNING_KEY_ENV; choose one (see ${siDoc})`,
      );
    } else if (keyEnv === undefined && !ephemeral) {
      problems.push(
        `IP_DELEGATION_SIGNING_KEY_ENV: is required for the self-issued adapter; name the variable that holds the PEM key (see ${siDoc})`,
      );
    } else if (ephemeral && e.NODE_ENV === "production") {
      problems.push(
        `IP_DELEGATION_SIGNING_KEY: ephemeral is not allowed when NODE_ENV=production (see ${siDoc})`,
      );
    } else if (keyEnv !== undefined) {
      const pem = values[keyEnv] ?? "";
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(keyEnv)) {
        problems.push(
          `IP_DELEGATION_SIGNING_KEY_ENV: must be the name of an environment variable (see ${siDoc})`,
        );
      } else if (pem === "") {
        problems.push(`IP_DELEGATION_SIGNING_KEY_ENV: ${keyEnv} is not set (see ${siDoc})`);
      } else {
        try {
          const k = createPrivateKey(pem);
          if (k.asymmetricKeyType !== "ec" || k.asymmetricKeyDetails?.namedCurve !== "prime256v1") {
            problems.push(
              `IP_DELEGATION_SIGNING_KEY_ENV: ${keyEnv} must hold an EC P-256 key (ES256) (see ${siDoc})`,
            );
          }
        } catch {
          problems.push(
            `IP_DELEGATION_SIGNING_KEY_ENV: ${keyEnv} must hold a PEM private key in PKCS#8 form (see ${siDoc})`,
          );
        }
      }
    }
    if (problems.length === start) {
      selfIssued = {
        issuer: e.IP_PUBLIC_URL.replace(/\/+$/, ""),
        keyEnv: keyEnv ?? null,
        ephemeral,
      };
    }
  }
  // Keycloak (spec 180 D6): the realm, the exchange client and where its secret comes from.
  // Operators' refresh tokens (spec 180 D7): sealed under a key by variable name, only when asked.
  const keepDoc = `${delegationDoc("keycloak")}#operator-sign-in`;
  const keepRefresh = e.IP_OIDC_KEEP_REFRESH_TOKEN === "on";
  const tokenKeyEnv = e.IP_SESSION_TOKEN_KEY_ENV;
  if (!keepRefresh) {
    if (tokenKeyEnv !== undefined) {
      problems.push(
        `IP_SESSION_TOKEN_KEY_ENV: is set but IP_OIDC_KEEP_REFRESH_TOKEN is not "on" (see ${keepDoc})`,
      );
    }
  } else if (tokenKeyEnv === undefined) {
    problems.push(
      `IP_SESSION_TOKEN_KEY_ENV: is required when IP_OIDC_KEEP_REFRESH_TOKEN=on; name the variable that holds the 32-byte key (see ${keepDoc})`,
    );
  } else if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(tokenKeyEnv)) {
    problems.push(
      `IP_SESSION_TOKEN_KEY_ENV: must be the name of an environment variable (see ${keepDoc})`,
    );
  } else if ((values[tokenKeyEnv] ?? "") === "") {
    problems.push(`IP_SESSION_TOKEN_KEY_ENV: ${tokenKeyEnv} is not set (see ${keepDoc})`);
  } else if (parseTokenKey(values[tokenKeyEnv] ?? "") === null) {
    problems.push(
      `IP_SESSION_TOKEN_KEY_ENV: ${tokenKeyEnv} must hold 32 random bytes as 64 hex characters or base64 (see ${keepDoc})`,
    );
  }
  if (delegationAdapters.includes("keycloak") && !keepRefresh) {
    problems.push(
      `IP_OIDC_KEEP_REFRESH_TOKEN: must be "on" when the keycloak delegation adapter is on, so the app can get the operator's token (see ${keepDoc})`,
    );
  }
  let keycloak: DelegationConfig["keycloak"] = null;
  const kcDoc = delegationDoc("keycloak");
  const kcKeys = [
    "IP_DELEGATION_KEYCLOAK_URL",
    "IP_DELEGATION_KEYCLOAK_CLIENT_ID",
    "IP_DELEGATION_KEYCLOAK_CLIENT_SECRET_ENV",
    "IP_DELEGATION_KEYCLOAK_AGENT_CLIENTS",
  ] as const;
  if (!delegationAdapters.includes("keycloak")) {
    for (const k of kcKeys) {
      if (e[k] !== undefined) {
        problems.push(`${k}: is set but keycloak is not in IP_DELEGATION_ADAPTERS (see ${kcDoc})`);
      }
    }
  } else {
    const start = problems.length;
    for (const k of kcKeys.slice(0, 3)) {
      if (e[k] === undefined)
        problems.push(`${k}: is required for the keycloak adapter (see ${kcDoc})`);
    }
    const url = e.IP_DELEGATION_KEYCLOAK_URL;
    if (url !== undefined) {
      if (!isHttpUrl(url)) {
        problems.push(`IP_DELEGATION_KEYCLOAK_URL: must be an http(s) URL (see ${kcDoc})`);
      } else if (e.NODE_ENV === "production" && !url.startsWith("https://")) {
        problems.push(
          `IP_DELEGATION_KEYCLOAK_URL: must be an https URL when NODE_ENV=production (see ${kcDoc})`,
        );
      }
    }
    const checkSecretEnv = (key: string, name: string | undefined) => {
      if (name === undefined) return;
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
        problems.push(`${key}: must be the name of an environment variable (see ${kcDoc})`);
      } else if ((values[name] ?? "") === "") {
        problems.push(`${key}: ${name} is not set (see ${kcDoc})`);
      }
    };
    checkSecretEnv(
      "IP_DELEGATION_KEYCLOAK_CLIENT_SECRET_ENV",
      e.IP_DELEGATION_KEYCLOAK_CLIENT_SECRET_ENV,
    );
    // `<agentKeyId>=<clientId>:<SECRET_ENV_NAME>`, comma separated.
    const agentClients: Record<string, { clientId: string; secretEnv: string }> = {};
    for (const part of (e.IP_DELEGATION_KEYCLOAK_AGENT_CLIENTS ?? "").split(",")) {
      const item = part.trim();
      if (item === "") continue;
      const m = /^([^=:\s]+)=([^:\s]+):([A-Za-z_][A-Za-z0-9_]*)$/.exec(item);
      if (!m) {
        problems.push(
          `IP_DELEGATION_KEYCLOAK_AGENT_CLIENTS: "${item.split("=")[0]}" must look like <agent key id>=<client id>:<SECRET_ENV_NAME> (see ${kcDoc})`,
        );
        continue;
      }
      checkSecretEnv("IP_DELEGATION_KEYCLOAK_AGENT_CLIENTS", m[3]);
      agentClients[m[1] as string] = { clientId: m[2] as string, secretEnv: m[3] as string };
    }
    if (
      problems.length === start &&
      url !== undefined &&
      e.IP_DELEGATION_KEYCLOAK_CLIENT_ID !== undefined &&
      e.IP_DELEGATION_KEYCLOAK_CLIENT_SECRET_ENV !== undefined
    ) {
      keycloak = {
        url: url.replace(/\/+$/, ""),
        clientId: e.IP_DELEGATION_KEYCLOAK_CLIENT_ID,
        clientSecretEnv: e.IP_DELEGATION_KEYCLOAK_CLIENT_SECRET_ENV,
        mode: e.IP_DELEGATION_KEYCLOAK_MODE,
        timeoutMs: e.IP_DELEGATION_KEYCLOAK_TIMEOUT_MS,
        agentClients,
      };
    }
  }
  if (mcpUpstreams?.source === "file") {
    for (const entry of mcpUpstreams.entries) {
      const d = entry.delegation;
      if (d && !delegationAdapters.includes(d.adapter)) {
        problems.push(
          `IP_MCP_UPSTREAMS_FILE: ${mcpUpstreams.file}: "${entry.name}": delegation.adapter ${d.adapter} is not turned on; add it to IP_DELEGATION_ADAPTERS (see ${delegationDoc(d.adapter)})`,
        );
      }
    }
  }
  let storage: StorageConfig | null = null;
  const storageFile = e.IP_STORAGE_FILE;
  if (e.IP_STORAGE !== undefined && storageFile !== undefined) {
    problems.push("IP_STORAGE: not allowed together with IP_STORAGE_FILE; choose one");
  } else if (e.IP_STORAGE === "fake") {
    if (e.NODE_ENV === "production") {
      problems.push("IP_STORAGE: fake is not allowed when NODE_ENV=production");
    }
    storage = { source: "fake" };
  } else if (storageFile !== undefined) {
    const settings = readStorageFile(
      storageFile,
      read,
      values,
      problems,
      hypervisor.kind === "proxmox",
    );
    if (settings) storage = { source: "file", file: storageFile, settings };
  }
  let expiry: ExpiryConfig | null = null;
  const expiryFile = e.IP_EXPIRY_FILE;
  if (e.IP_EXPIRY !== undefined && expiryFile !== undefined) {
    problems.push("IP_EXPIRY: not allowed together with IP_EXPIRY_FILE; choose one");
  } else if (e.IP_EXPIRY === "fake") {
    if (e.NODE_ENV === "production") {
      problems.push("IP_EXPIRY: fake is not allowed when NODE_ENV=production");
    }
    expiry = { source: "fake" };
  } else if (expiryFile !== undefined) {
    const settings = readExpiryFile(expiryFile, read, values, problems, plugins);
    if (settings) expiry = { source: "file", file: expiryFile, settings };
  }
  let alerts: AlertsSettings | null = null;
  const alertsFile = e.IP_ALERTS_FILE;
  if (e.IP_ALERTS !== undefined && alertsFile !== undefined) {
    problems.push("IP_ALERTS: not allowed together with IP_ALERTS_FILE; choose one");
  } else if (e.IP_ALERTS === "fake") {
    if (e.NODE_ENV === "production") {
      problems.push("IP_ALERTS: fake is not allowed when NODE_ENV=production");
    }
    alerts = { source: "fake" };
  } else if (alertsFile !== undefined) {
    const parsedAlerts = readAlertsFile(alertsFile, read, values, problems);
    if (parsedAlerts) alerts = { source: "file", file: alertsFile, config: parsedAlerts };
  }
  let hygiene: HygieneConfig | null = null;
  const hygieneFile = e.IP_HYGIENE_HOSTS_FILE;
  if (e.IP_HYGIENE === "fake" && hygieneFile !== undefined) {
    problems.push("IP_HYGIENE: not allowed together with IP_HYGIENE_HOSTS_FILE; choose one");
  } else if (e.IP_HYGIENE === "fake") {
    if (e.NODE_ENV === "production") {
      problems.push("IP_HYGIENE: fake is not allowed when NODE_ENV=production");
    }
    hygiene = { source: "fake" };
  } else if (hygieneFile !== undefined) {
    const targets = readHygieneTargets(hygieneFile, read, values, problems);
    if (targets) hygiene = { source: "file", file: hygieneFile, targets };
  } else if (e.IP_HYGIENE === "ssh") {
    hygiene = { source: "ssh" };
  }
  let runbookCommands: "ssh" | "fake" | null = null;
  if (e.IP_RUNBOOK_COMMANDS === "fake") {
    if (e.NODE_ENV === "production") {
      problems.push("IP_RUNBOOK_COMMANDS: fake is not allowed when NODE_ENV=production");
    }
    runbookCommands = "fake";
  } else if (e.IP_RUNBOOK_COMMANDS === "ssh") {
    if (hygiene === null || hygiene.source === "fake") {
      problems.push(
        "IP_RUNBOOK_COMMANDS: ssh needs IP_HYGIENE=ssh or IP_HYGIENE_HOSTS_FILE (a command runs as the host's runbook account); docs/runbooks.md",
      );
    }
    runbookCommands = "ssh";
  }
  let knowledgeGraph: "fake" | null = null;
  if (e.IP_KNOWLEDGE_GRAPH === "fake") {
    if (e.NODE_ENV === "production") {
      problems.push("IP_KNOWLEDGE_GRAPH: fake is not allowed when NODE_ENV=production");
    }
    knowledgeGraph = "fake";
  }
  let certRenewal: CertRenewalConfig | null = null;
  const certMode = e.IP_CERT_RENEWAL ?? (e.IP_CERT_RENEWAL_FILE !== undefined ? "file" : undefined);
  if (certMode === "fake") {
    if (e.IP_CERT_RENEWAL_FILE !== undefined) {
      problems.push("IP_CERT_RENEWAL: fake is not allowed together with IP_CERT_RENEWAL_FILE");
    }
    if (e.NODE_ENV === "production") {
      problems.push("IP_CERT_RENEWAL: fake is not allowed when NODE_ENV=production");
    }
    if (expiry?.source !== "fake") {
      problems.push(
        "IP_CERT_RENEWAL: fake needs IP_EXPIRY=fake (it renews the demo's certificate)",
      );
    }
    certRenewal = { source: "fake" };
  } else if (certMode === "file") {
    const certFile = e.IP_CERT_RENEWAL_FILE;
    if (certFile === undefined) {
      problems.push("IP_CERT_RENEWAL: file needs IP_CERT_RENEWAL_FILE; docs/cert-renewal.md");
    } else {
      if (expiry === null) {
        problems.push(
          "IP_CERT_RENEWAL: file needs the expiry watch (IP_EXPIRY_FILE); docs/cert-renewal.md",
        );
      }
      if (runbookCommands === null) {
        problems.push(
          "IP_CERT_RENEWAL: file needs IP_RUNBOOK_COMMANDS=ssh (a renewal runs as the host's runbook account); docs/cert-renewal.md",
        );
      }
      const entries = readCertRenewalFile(certFile, read, problems);
      if (entries) certRenewal = { source: "file", file: certFile, entries };
    }
  }
  let discovery: DiscoveryConfig | null = null;
  const discoveryFile = e.IP_DISCOVERY_FILE;
  if (e.IP_DISCOVERY !== undefined && discoveryFile !== undefined) {
    problems.push("IP_DISCOVERY: not allowed together with IP_DISCOVERY_FILE; choose one");
  } else if (e.IP_DISCOVERY === "fake") {
    if (e.NODE_ENV === "production") {
      problems.push("IP_DISCOVERY: fake is not allowed when NODE_ENV=production");
    }
    discovery = { source: "fake" };
  } else if (discoveryFile !== undefined) {
    const settings = readDiscoveryFile(discoveryFile, read, values, problems);
    if (settings) discovery = { source: "file", file: discoveryFile, settings };
  }
  let drill: DrillConfig | null = null;
  let drillArchive: DrillArchiveConfig | null = null;
  const archiveKind = e.IP_DRILL_ARCHIVE;
  if (e.IP_DRILL === undefined) {
    for (const k of [
      "IP_DRILL_VMID_RANGE",
      "IP_DRILL_NODE",
      "IP_DRILL_STORAGE",
      "IP_DRILL_POOL",
      "IP_DRILL_MEMORY_MIB",
      "IP_DRILL_RESTORE_TIMEOUT_MIN",
    ] as const) {
      if (e[k] !== undefined) problems.push(`${k}: is only used with IP_DRILL`);
    }
  }
  if (archiveKind === undefined) {
    for (const k of [
      "IP_DRILL_ARCHIVE_HOST",
      "IP_DRILL_ARCHIVE_BASE",
      "IP_DRILL_ARCHIVE_MAX_GB",
    ] as const) {
      if (e[k] !== undefined) problems.push(`${k}: is only used with IP_DRILL_ARCHIVE`);
    }
  }
  if (e.IP_DRILLS_FILE !== undefined && e.IP_DRILL === undefined && archiveKind === undefined) {
    problems.push("IP_DRILLS_FILE: is only used with IP_DRILL or IP_DRILL_ARCHIVE");
  }
  // The declarations file is read once; each adapter takes the subjects that are its own.
  let allDeclarations: DrillSubjectEntry[] = [];
  if (e.IP_DRILLS_FILE !== undefined && (e.IP_DRILL !== undefined || archiveKind !== undefined)) {
    allDeclarations = readDrillDeclarations(e.IP_DRILLS_FILE, read, problems) ?? [];
    allDeclarations.forEach((d, i) => {
      const service = d.subject.startsWith("service:");
      if (service && archiveKind === undefined) {
        problems.push(
          `IP_DRILLS_FILE: ${e.IP_DRILLS_FILE}: [${i}] "${d.subject}": needs IP_DRILL_ARCHIVE (restore drills of services); ${ARCHIVE_DOCS}`,
        );
      }
      if (!service && e.IP_DRILL === undefined) {
        problems.push(
          `IP_DRILLS_FILE: ${e.IP_DRILLS_FILE}: [${i}] "${d.subject}": needs IP_DRILL (restore drills of VMs)`,
        );
      }
    });
  }
  if (e.IP_DRILL !== undefined) {
    if (e.IP_DRILL === "fake" && e.NODE_ENV === "production") {
      problems.push("IP_DRILL: fake is not allowed when NODE_ENV=production");
    }
    const declared = {
      declarationsFile: e.IP_DRILLS_FILE ?? null,
      declarations: allDeclarations.filter((d) => d.subject.startsWith("vm:")),
    };
    if (e.IP_DRILL === "fake") {
      for (const k of [
        "IP_DRILL_VMID_RANGE",
        "IP_DRILL_NODE",
        "IP_DRILL_STORAGE",
        "IP_DRILL_POOL",
        "IP_DRILL_MEMORY_MIB",
        "IP_DRILL_RESTORE_TIMEOUT_MIN",
      ] as const) {
        if (e[k] !== undefined) problems.push(`${k}: is only used with IP_DRILL=proxmox`);
      }
      drill = { source: "fake", ...declared };
    } else {
      if (e.IP_HYPERVISOR !== "proxmox") {
        problems.push("IP_DRILL: proxmox needs IP_HYPERVISOR=proxmox (it reuses its connection)");
      }
      for (const k of ["IP_DRILL_VMID_RANGE", "IP_DRILL_NODE", "IP_DRILL_STORAGE"] as const) {
        if (e[k] === undefined) problems.push(`${k}: is required when IP_DRILL=proxmox`);
      }
      const range =
        e.IP_DRILL_VMID_RANGE === undefined ? null : parseVmidRange(e.IP_DRILL_VMID_RANGE);
      if (typeof range === "string") problems.push(`IP_DRILL_VMID_RANGE: ${range}`);
      const pool = e.IP_DRILL_POOL ?? null;
      if (pool !== null && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(pool)) {
        problems.push(
          "IP_DRILL_POOL: must start with a letter or digit and hold only letters, digits, dot, underscore and hyphen",
        );
      }
      const memoryMib = parseWholeNumber(e.IP_DRILL_MEMORY_MIB, 512, 1_048_576);
      if (typeof memoryMib === "string") {
        problems.push(`IP_DRILL_MEMORY_MIB: ${memoryMib}`);
      }
      const restoreMin = parseWholeNumber(e.IP_DRILL_RESTORE_TIMEOUT_MIN, 5, 1440);
      if (typeof restoreMin === "string") {
        problems.push(`IP_DRILL_RESTORE_TIMEOUT_MIN: ${restoreMin}`);
      }
      if (
        range &&
        typeof range !== "string" &&
        e.IP_DRILL_NODE &&
        e.IP_DRILL_STORAGE &&
        typeof memoryMib !== "string" &&
        typeof restoreMin !== "string"
      ) {
        drill = {
          source: "proxmox",
          vmidRange: range,
          node: e.IP_DRILL_NODE,
          storage: e.IP_DRILL_STORAGE,
          pool: pool !== null && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(pool) ? pool : null,
          memoryMib,
          restoreTimeoutMin: restoreMin ?? 120,
          ...declared,
        };
      }
    }
  }
  if (archiveKind !== undefined) {
    const before = problems.length;
    if (archiveKind === "fake" && e.NODE_ENV === "production") {
      problems.push("IP_DRILL_ARCHIVE: fake is not allowed when NODE_ENV=production");
    }
    if (e.IP_BACKUP_ARCHIVE_DIR === undefined) {
      problems.push(
        `IP_DRILL_ARCHIVE: needs IP_BACKUP_ARCHIVE_DIR (the archives a drill restores); ${ARCHIVE_DOCS}`,
      );
    }
    let maxGb = 50;
    if (e.IP_DRILL_ARCHIVE_MAX_GB !== undefined) {
      const n = /^[1-9][0-9]{0,4}$/.test(e.IP_DRILL_ARCHIVE_MAX_GB)
        ? Number(e.IP_DRILL_ARCHIVE_MAX_GB)
        : 0;
      if (n < 1 || n > 10000) {
        problems.push(
          "IP_DRILL_ARCHIVE_MAX_GB: must be a whole number of GB from 1 to 10000 (default 50)",
        );
      } else maxGb = n;
    }
    const declared = {
      declarationsFile: e.IP_DRILLS_FILE ?? null,
      declarations: allDeclarations.filter((d) => d.subject.startsWith("service:")),
      maxGb,
    };
    if (archiveKind === "fake") {
      for (const k of ["IP_DRILL_ARCHIVE_HOST", "IP_DRILL_ARCHIVE_BASE"] as const) {
        if (e[k] !== undefined) problems.push(`${k}: is only used with IP_DRILL_ARCHIVE=ssh`);
      }
      if (problems.length === before) drillArchive = { source: "fake", ...declared };
    } else {
      if (hygiene === null || hygiene.source === "fake") {
        problems.push(
          `IP_DRILL_ARCHIVE: ssh needs IP_HYGIENE=ssh or IP_HYGIENE_HOSTS_FILE (the drill host is reached through host access); ${ARCHIVE_DOCS}`,
        );
      }
      for (const k of ["IP_DRILL_ARCHIVE_HOST", "IP_DRILL_ARCHIVE_BASE"] as const) {
        if (e[k] === undefined) {
          problems.push(`${k}: is required when IP_DRILL_ARCHIVE=ssh; ${ARCHIVE_DOCS}`);
        }
      }
      if (
        e.IP_DRILL_ARCHIVE_HOST !== undefined &&
        !HOST_ENTITY_PATTERN.test(e.IP_DRILL_ARCHIVE_HOST)
      ) {
        problems.push(`IP_DRILL_ARCHIVE_HOST: must be vm:<vmid> or node:<name>; ${ARCHIVE_DOCS}`);
      }
      const bad =
        e.IP_DRILL_ARCHIVE_BASE === undefined ? null : archiveBaseProblem(e.IP_DRILL_ARCHIVE_BASE);
      if (bad !== null) problems.push(`IP_DRILL_ARCHIVE_BASE: ${bad}; ${ARCHIVE_DOCS}`);
      if (problems.length === before && e.IP_DRILL_ARCHIVE_HOST && e.IP_DRILL_ARCHIVE_BASE) {
        drillArchive = {
          source: "ssh",
          host: e.IP_DRILL_ARCHIVE_HOST,
          base: e.IP_DRILL_ARCHIVE_BASE,
          ...declared,
        };
      }
    }
  }
  let catalog: CatalogConfig | null = null;
  const catalogFile = e.IP_CATALOG_FILE;
  const catalogKind = e.IP_CATALOG ?? (catalogFile !== undefined ? "file" : undefined);
  if (catalogKind === "fake") {
    if (e.NODE_ENV === "production") {
      problems.push("IP_CATALOG: fake is not allowed when NODE_ENV=production");
    }
    if (catalogFile !== undefined) {
      problems.push("IP_CATALOG_FILE: not allowed with IP_CATALOG=fake; choose one");
    }
    catalog = { source: "fake" };
  } else if (catalogKind === "file") {
    // `catalogFile` is set whenever the kind came from the file variable; IP_CATALOG=file needs it.
    if (catalogFile === undefined) {
      problems.push("IP_CATALOG_FILE: is required when IP_CATALOG=file");
    } else {
      catalog = { source: "file", file: catalogFile };
    }
  } else if (catalogKind === "akashic") {
    if (catalogFile !== undefined) {
      problems.push("IP_CATALOG_FILE: not allowed with IP_CATALOG=akashic; choose one");
    }
    if (akashic === null) {
      problems.push(
        "IP_CATALOG: akashic needs the Akashic connection; set IP_AKASHIC_URL (and IP_AKASHIC_TOKEN when the endpoint needs one)",
      );
    } else {
      catalog = { source: "akashic" };
    }
  }
  let desiredState: DesiredStateConfig | null = null;
  const desiredFile = e.IP_DESIRED_STATE_FILE;
  if (e.IP_DESIRED_STATE !== undefined && desiredFile !== undefined) {
    problems.push(
      `IP_DESIRED_STATE: not allowed together with IP_DESIRED_STATE_FILE; choose one (see ${DESIRED_STATE_DOC})`,
    );
  } else if (e.IP_DESIRED_STATE === "fake") {
    if (e.NODE_ENV === "production") {
      problems.push("IP_DESIRED_STATE: fake is not allowed when NODE_ENV=production");
    }
    desiredState = { source: "fake" };
  } else if (desiredFile !== undefined) {
    const sources = readDesiredStateSources(desiredFile, read, values, catalog !== null, problems);
    if (sources) desiredState = { source: "file", file: desiredFile, sources };
  }
  let secrets: SecretsConfig | null = null;
  const secretsFile = e.IP_SECRETS_FILE;
  if (e.IP_SECRETS !== undefined && secretsFile !== undefined) {
    problems.push(
      `IP_SECRETS: not allowed together with IP_SECRETS_FILE; choose one (see ${SECRETS_DOC})`,
    );
  } else if (e.IP_SECRETS === "fake") {
    if (e.NODE_ENV === "production") {
      problems.push("IP_SECRETS: fake is not allowed when NODE_ENV=production");
    }
    secrets = { source: "fake" };
  } else if (secretsFile !== undefined) {
    secrets = readSecretsFile(secretsFile, read, values, desiredState !== null, problems);
  }
  let deploy: DeployConfig | null = null;
  const deployFile = e.IP_DEPLOY_FILE;
  if (e.IP_DEPLOY !== undefined && deployFile !== undefined) {
    problems.push(
      `IP_DEPLOY: not allowed together with IP_DEPLOY_FILE; choose one (see ${DEPLOY_DOC})`,
    );
  } else if (e.IP_DEPLOY === "fake") {
    if (e.NODE_ENV === "production") {
      problems.push("IP_DEPLOY: fake is not allowed when NODE_ENV=production");
    }
    deploy = { source: "fake" };
  } else if (deployFile !== undefined) {
    deploy = readDeployFile(deployFile, read, values, desiredState !== null, problems);
  }
  let iac: IacConfig | null = null;
  const iacFile = e.IP_IAC_FILE;
  if (e.IP_IAC !== undefined && iacFile !== undefined) {
    problems.push(`IP_IAC: not allowed together with IP_IAC_FILE; choose one (see ${IAC_DOC})`);
  } else if (e.IP_IAC === "fake") {
    if (e.NODE_ENV === "production") {
      problems.push("IP_IAC: fake is not allowed when NODE_ENV=production");
    }
    iac = { source: "fake" };
  } else if (iacFile !== undefined) {
    iac = readIacFile(iacFile, read, values, deploy !== null, change?.repos ?? null, problems);
  }
  let network: NetworkConfig | null = null;
  const networkFile = e.IP_NETWORK_FILE;
  if (e.IP_NETWORK !== undefined && networkFile !== undefined) {
    problems.push(
      `IP_NETWORK: not allowed together with IP_NETWORK_FILE; choose one (see ${PROXY_DOC})`,
    );
  } else if (e.IP_NETWORK === "fake") {
    if (e.NODE_ENV === "production") {
      problems.push("IP_NETWORK: fake is not allowed when NODE_ENV=production");
    }
    network = { source: "fake" };
  } else if (networkFile !== undefined) {
    network = readNetworkFile(networkFile, read, values, hygiene, problems);
  }
  let imageUpdates: ImageUpdatesConfig | null = null;
  const imageUpdatesFile = e.IP_IMAGE_UPDATES_FILE;
  if (e.IP_IMAGE_UPDATES !== undefined && imageUpdatesFile !== undefined) {
    problems.push(
      `IP_IMAGE_UPDATES: not allowed together with IP_IMAGE_UPDATES_FILE; choose one (see ${IMAGE_UPDATES_DOC})`,
    );
  } else if (e.IP_IMAGE_UPDATES === "fake") {
    if (e.NODE_ENV === "production") {
      problems.push("IP_IMAGE_UPDATES: fake is not allowed when NODE_ENV=production");
    }
    imageUpdates = { source: "fake" };
  } else if (imageUpdatesFile !== undefined) {
    imageUpdates = readImageUpdatesFile(
      imageUpdatesFile,
      read,
      values,
      {
        desiredIds:
          desiredState === null
            ? null
            : desiredState.source === "fake"
              ? new Set([DEMO_DESIRED_STATE_ID])
              : new Set(desiredState.sources.map((x) => x.id)),
        history,
        change,
        demo: fakeSource !== null,
      },
      problems,
    );
  }
  let dependencySources: Config["dependencySources"] = null;
  const depList = e.IP_DEPENDENCY_SOURCES;
  if (depList !== undefined) {
    const names = [
      ...new Set(
        depList
          .split(",")
          .map((n) => n.trim())
          .filter((n) => n !== ""),
      ),
    ];
    const bad = names.filter((n) => !(DEPENDENCY_SOURCES as readonly string[]).includes(n));
    if (bad.length > 0) {
      problems.push(
        `IP_DEPENDENCY_SOURCES: unknown source ${bad.map((n) => `"${n}"`).join(", ")}; use a comma list of ${DEPENDENCY_SOURCES.join(", ")} (see docs/dependencies.md)`,
      );
    } else if (names.length > 0) {
      dependencySources = names as unknown as NonNullable<Config["dependencySources"]>;
    }
  }
  if (e.IP_AGENT_RUNTIME === "fake" && e.NODE_ENV === "production") {
    problems.push("IP_AGENT_RUNTIME: fake is not allowed when NODE_ENV=production");
  }
  let agentRuntime: AgentRuntimeConfig | null =
    e.IP_AGENT_RUNTIME === "fake" ? { kind: "fake" } : null;
  if (e.IP_AGENT_RUNTIME === "paperclip") {
    const missing = (
      [
        "IP_PAPERCLIP_URL",
        "IP_PAPERCLIP_API_KEY",
        "IP_PAPERCLIP_COMPANY",
        "IP_PAPERCLIP_AGENT",
      ] as const
    ).filter((k) => e[k] === undefined);
    for (const k of missing) problems.push(`${k}: is required when IP_AGENT_RUNTIME=paperclip`);
    if (e.IP_PAPERCLIP_URL !== undefined && !isHttpUrl(e.IP_PAPERCLIP_URL)) {
      problems.push("IP_PAPERCLIP_URL: must be an http(s) URL");
    }
    if (e.IP_PAPERCLIP_FIXTURE_PORT !== undefined && e.NODE_ENV === "production") {
      problems.push("IP_PAPERCLIP_FIXTURE_PORT: not allowed when NODE_ENV=production");
    }
    if (missing.length === 0 && e.IP_PAPERCLIP_URL !== undefined && isHttpUrl(e.IP_PAPERCLIP_URL)) {
      agentRuntime = {
        kind: "paperclip",
        url: e.IP_PAPERCLIP_URL.replace(/\/+$/, ""),
        apiKey: e.IP_PAPERCLIP_API_KEY as string,
        company: e.IP_PAPERCLIP_COMPANY as string,
        project: e.IP_PAPERCLIP_PROJECT,
        agent: e.IP_PAPERCLIP_AGENT as string,
        fixturePort: e.IP_PAPERCLIP_FIXTURE_PORT ?? null,
      };
    }
  } else if (e.IP_PAPERCLIP_FIXTURE_PORT !== undefined) {
    problems.push("IP_PAPERCLIP_FIXTURE_PORT: only allowed with IP_AGENT_RUNTIME=paperclip");
  }
  if (e.IP_AGENT_RUNTIME === "openclaw") {
    const missing = (["IP_OPENCLAW_URL", "IP_OPENCLAW_TOKEN"] as const).filter(
      (k) => e[k] === undefined,
    );
    for (const k of missing) problems.push(`${k}: is required when IP_AGENT_RUNTIME=openclaw`);
    if (e.IP_OPENCLAW_URL !== undefined && !isGatewayUrl(e.IP_OPENCLAW_URL)) {
      problems.push("IP_OPENCLAW_URL: must be a ws, wss, http or https URL");
    }
    if (
      missing.length === 0 &&
      e.IP_OPENCLAW_URL !== undefined &&
      isGatewayUrl(e.IP_OPENCLAW_URL)
    ) {
      agentRuntime = {
        kind: "openclaw",
        url: e.IP_OPENCLAW_URL.replace(/\/+$/, ""),
        token: e.IP_OPENCLAW_TOKEN as string,
        agent: e.IP_OPENCLAW_AGENT,
      };
    }
  }
  const broker = readBroker(e, hypervisor, problems);
  if (problems.length > 0) throw new ConfigError(problems);

  return {
    role: e.IP_ROLE,
    gateway: {
      url: e.IP_GATEWAY_URL === undefined ? null : e.IP_GATEWAY_URL.replace(/\/+$/, ""),
      tokenEnv: e.IP_GATEWAY_TOKEN_ENV,
      token: gatewayToken === "" ? undefined : gatewayToken,
      timeoutMs: e.IP_GATEWAY_TIMEOUT_MS,
    },
    gatewaySearch: { enabled: searchOn, adapter: searchAdapter, embed: gatewayEmbed },
    gatewayLimits: {
      perCaller: e.IP_GATEWAY_RATE_PER_CALLER ?? null,
      perUpstream: e.IP_GATEWAY_RATE_PER_UPSTREAM ?? null,
    },
    gatewayOAuth,
    delegation: { adapters: delegationAdapters, selfIssued, keycloak },
    port: e.IP_PORT,
    publicUrl: e.IP_PUBLIC_URL.replace(/\/+$/, ""),
    databaseUrl: e.IP_DATABASE_URL,
    sessionSecret: e.IP_SESSION_SECRET,
    oidc: {
      issuer: e.IP_OIDC_ISSUER,
      clientId: e.IP_OIDC_CLIENT_ID,
      clientSecret: e.IP_OIDC_CLIENT_SECRET,
      groupsClaim: e.IP_OIDC_GROUPS_CLAIM,
      operatorGroup: e.IP_OIDC_OPERATOR_GROUP,
      operatorSubjects: e.IP_OIDC_OPERATOR_SUBJECTS,
      allowInsecureHttp: e.IP_OIDC_ALLOW_INSECURE_HTTP,
      keepRefreshToken: keepRefresh,
      tokenKeyEnv: keepRefresh ? (tokenKeyEnv ?? null) : null,
    },
    authz: { engine: e.IP_AUTHZ, policies: authzPolicies, bindings: authzBindings },
    guard,
    planTtlMinutes: e.IP_PLAN_TTL_MINUTES,
    auditReadWindowSec: e.IP_AUDIT_READ_WINDOW_SEC,
    auditExport: { file: auditExportFile, content: e.IP_AUDIT_EXPORT_CONTENT },
    timeZone: e.IP_TIMEZONE,
    hypervisor,
    metricsHistory,
    diskCeilingGiB: e.IP_DISK_CEILING_GIB ?? null,
    housekeeping,
    media,
    llm,
    models,
    akashic,
    fakeSource,
    history,
    knowledge,
    change,
    agentPr,
    agentPrDailyMax: e.IP_AGENT_PR_DAILY_MAX,
    broker,
    mcpSources,
    evalSets,
    evalSetFiles,
    retro: retroParsed.config,
    sandbox,
    memory: memoryParsed.config,
    runtime,
    agentRuntime,
    agentPollSeconds: e.IP_AGENT_POLL_SECONDS,
    runbookMatch: e.IP_RUNBOOK_MATCH,
    plugins: pluginEntries,
    pluginExample,
    health,
    logs,
    mcpUpstreams,
    storage,
    expiry,
    alerts,
    hygiene,
    runbookCommands,
    knowledgeGraph,
    certRenewal,
    discovery,
    drill,
    drillArchive,
    safetySnapshots: {
      keep: e.IP_SAFETY_SNAPSHOT_KEEP,
      maxAgeDays: e.IP_SAFETY_SNAPSHOT_MAX_AGE_DAYS,
    },
    catalog,
    desiredState,
    secrets,
    deploy,
    iac,
    network,
    imageUpdates,
    dependencySources,
    incident: { suggestAfterMinutes: e.IP_INCIDENT_SUGGEST_AFTER_MINUTES, store: incidentStore },
    sourceDeadlineMs: e.IP_SOURCE_DEADLINE_MS,
    engineLimits: {
      unreachableAfter: e.IP_ENGINE_UNREACHABLE_AFTER,
      slowFraction: e.IP_ENGINE_SLOW_FRACTION,
    },
    appDocs:
      e.IP_APP_DOCS === "off"
        ? null
        : { dir: e.IP_APP_DOCS_DIR ?? null, version: e.IP_APP_VERSION ?? null },
    wikis,
    qaMaxTurns: e.IP_QA_MAX_TURNS,
    qaJudgeMaxTokens: e.IP_QA_JUDGE_MAX_TOKENS,
    backup: {
      subjectsFile: subjectsFile ?? null,
      subjectsConfig,
      archiveDir: e.IP_BACKUP_ARCHIVE_DIR ?? null,
      refreshSec: e.IP_BACKUP_REFRESH_SEC,
      verifyBytes: e.IP_BACKUP_VERIFY_BYTES,
      proofMaxAgeDays: e.IP_BACKUP_PROOF_MAX_AGE_DAYS,
      vmStorage: e.IP_BACKUP_VM_STORAGE,
      skipFile: skipFile ?? null,
      skipEntries,
      warnSizeBytes: e.IP_BACKUP_WARN_SIZE_GB === 0 ? null : e.IP_BACKUP_WARN_SIZE_GB * 1e9,
      fleecingStorage: e.IP_BACKUP_FLEECING_STORAGE,
      compress: e.IP_BACKUP_COMPRESS,
      stepDeadlineMs: e.IP_BACKUP_STEP_DEADLINE_MIN * 60_000,
    },
  };
};

/** Every variable the loader reads; the realm layer refuses a manifest setting not in this list. */
export const CONFIG_VARIABLES: readonly string[] = [
  ...Object.keys(schema.shape).filter((k) => k.startsWith("IP_")),
  "IP_REALM_FILE",
];

/**
 * Loads the configuration. An adopter manifest (`IP_REALM_FILE`, spec 125) sits below the
 * environment as a baseline: its settings fill unset variables and its sections stand in for the
 * files; with no manifest this is exactly the environment and files, as before.
 */
export const loadConfig = (env: Env = process.env, read: ReadSecretFile = defaultRead): Config => {
  const layer = applyRealm(env, read, CONFIG_VARIABLES);
  let base: Omit<Config, "realm">;
  try {
    base = loadBaseConfig(layer.env, layer.read);
  } catch (err) {
    if (err instanceof ConfigError) {
      throw new ConfigError([...layer.problems, ...err.problems.map(layer.rename)]);
    }
    throw err;
  }
  if (layer.problems.length > 0) throw new ConfigError([...layer.problems]);
  return { ...base, realm: layer.view() };
};
