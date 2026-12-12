// Server configuration from the environment (T028).
// Every secret may come from `X_FILE` instead of `X`; setting both is an error.
// Error messages name the variable and the rule, never the value.
import { readFileSync } from "node:fs";
import { type HealthSourceConfig, healthSourceConfigSchema } from "@infra-plane/contracts";
import type { DesiredStateRole, SubjectsConfig } from "@infra-plane/core";
import { compilePattern } from "@infra-plane/desired-iac-dir";
import { z } from "zod";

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

/** Health sources (spec 045): none, the demo's fake sources, or a sources file. */
export type HealthConfig =
  | { readonly source: "fake"; readonly pollSeconds: number }
  | {
      readonly source: "file";
      readonly file: string;
      readonly sources: readonly HealthSourceConfig[];
      readonly pollSeconds: number;
    };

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

export interface Config {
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
  };
  readonly planTtlMinutes: number;
  readonly hypervisor:
    | { readonly kind: "fake" }
    | {
        readonly kind: "proxmox";
        readonly url: string;
        readonly tokenId: string;
        readonly tokenSecret: string;
        readonly caFile: string | undefined;
        readonly insecureTls: boolean;
      };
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
  /** The Akashic context source. Null when IP_AKASHIC_URL is unset (the source is disabled). */
  readonly akashic: { readonly url: string; readonly token: string | undefined } | null;
  /**
   * Demo only: a scripted fake document source in place of Akashic (IP_FAKE_SOURCE). Null unless
   * set. `controlPort` is the port of its out-of-band control server, or null for none.
   */
  readonly fakeSource: { readonly controlPort: number | null } | null;
  /** Per-source deadline for search and fetch. */
  readonly sourceDeadlineMs: number;
  /** Turn limit per conversation. */
  readonly qaMaxTurns: number;
  readonly qaJudgeMaxTokens: number;
  /** Workload-runtime hosts (spec 044). Null when neither IP_RUNTIME nor IP_RUNTIME_HOSTS_FILE is set. */
  readonly runtime: RuntimeConfig | null;
  /** Health sources (spec 045). Null when neither IP_HEALTH nor IP_HEALTH_SOURCES_FILE is set. */
  readonly health: HealthConfig | null;
  /** The service catalog (spec 046). Null when neither IP_CATALOG nor IP_CATALOG_FILE is set. */
  readonly catalog: CatalogConfig | null;
  /** Desired-state sources (spec 056). Null when neither IP_DESIRED_STATE nor IP_DESIRED_STATE_FILE is set. */
  readonly desiredState: DesiredStateConfig | null;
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
    readonly stepDeadlineMs: number;
  };
}

export type Env = Readonly<Record<string, string | undefined>>;
export type ReadSecretFile = (path: string) => string;

const SECRET_VARS = [
  "IP_DATABASE_URL",
  "IP_SESSION_SECRET",
  "IP_OIDC_CLIENT_SECRET",
  "IP_PVE_TOKEN_SECRET",
  "IP_LLM_API_KEY",
  "IP_AKASHIC_TOKEN",
] as const;

export class ConfigError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`invalid configuration:\n  ${problems.join("\n  ")}`);
    this.name = "ConfigError";
  }
}

const optional = z.string().trim().min(1).optional();
const bool = z
  .enum(["true", "false", "1", "0", "yes", "no"], { error: "must be true or false" })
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
  IP_PLAN_TTL_MINUTES: z.coerce
    .number({ error: "must be a whole number from 1 to 120" })
    .int({ error: "must be a whole number from 1 to 120" })
    .min(1, { error: "must be a whole number from 1 to 120" })
    .max(120, { error: "must be a whole number from 1 to 120" })
    .default(15),
  IP_HYPERVISOR: z.enum(["proxmox", "fake"], { error: 'must be "proxmox" or "fake"' }),
  IP_PVE_URL: optional,
  IP_PVE_TOKEN_ID: optional,
  // Not trimmed: whitespace is refused below (for proxmox) instead of silently dropped.
  IP_PVE_TOKEN_SECRET: z.string().min(1).optional(),
  IP_PVE_CA_FILE: optional,
  IP_PVE_INSECURE_TLS: bool,
  IP_LLM_KIND: z.enum(["openai", "fake"], { error: 'must be "openai" or "fake"' }).optional(),
  IP_LLM_URL: optional,
  IP_LLM_API_KEY: optional,
  IP_LLM_MODEL: optional,
  IP_LLM_JUDGE_MODEL: optional,
  IP_LLM_TOOL_CALLING: bool,
  IP_AKASHIC_URL: optional,
  IP_AKASHIC_TOKEN: optional,
  IP_FAKE_SOURCE: bool,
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
  IP_RUNTIME_POLL_SECONDS: z.coerce
    .number({ error: "must be a whole number from 5 to 3600" })
    .int({ error: "must be a whole number from 5 to 3600" })
    .min(5, { error: "must be a whole number from 5 to 3600" })
    .max(3600, { error: "must be a whole number from 5 to 3600" })
    .default(30),
  IP_HEALTH: z.enum(["fake"], { error: 'must be "fake"' }).optional(),
  IP_HEALTH_SOURCES_FILE: optional,
  IP_HEALTH_POLL_SECONDS: z.coerce
    .number({ error: "must be a whole number from 5 to 3600" })
    .int({ error: "must be a whole number from 5 to 3600" })
    .min(5, { error: "must be a whole number from 5 to 3600" })
    .max(3600, { error: "must be a whole number from 5 to 3600" })
    .default(60),
  IP_CATALOG: z
    .enum(["akashic", "file", "fake"], { error: 'must be "akashic", "file" or "fake"' })
    .optional(),
  IP_CATALOG_FILE: optional,
  IP_DESIRED_STATE: z.enum(["fake"], { error: 'must be "fake"' }).optional(),
  IP_DESIRED_STATE_FILE: optional,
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
  IP_BACKUP_VM_STORAGE: optional,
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
        kind: z.enum(["docker", "fake"], { error: 'must be "docker" or "fake"' }),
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

/** True when the URL path ends in `/chat/completions` (a trailing slash is tolerated). */
const endsInChatCompletions = (url: string): boolean => {
  try {
    return /\/chat\/completions\/*$/.test(new URL(url).pathname);
  } catch {
    return false;
  }
};

const defaultRead: ReadSecretFile = (path) => readFileSync(path, "utf8");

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

/**
 * Parses and checks the health sources file; problems name the file, the source and the rule,
 * never a credential. Each credential is named by an environment variable that must be set.
 */
const readHealthSources = (
  file: string,
  read: ReadSecretFile,
  env: Readonly<Record<string, string | undefined>>,
  problems: string[],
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

export const loadConfig = (env: Env = process.env, read: ReadSecretFile = defaultRead): Config => {
  const { values, problems } = resolveFiles(env, read);
  // Empty strings count as unset, so `X=` in a compose file means "use the default".
  for (const [k, v] of Object.entries(values)) if (v === "") values[k] = undefined;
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
    if (e.IP_PVE_URL && e.IP_PVE_TOKEN_ID && e.IP_PVE_TOKEN_SECRET) {
      hypervisor = {
        kind: "proxmox",
        url: e.IP_PVE_URL,
        tokenId: e.IP_PVE_TOKEN_ID,
        tokenSecret: e.IP_PVE_TOKEN_SECRET,
        caFile: e.IP_PVE_CA_FILE,
        insecureTls: e.IP_PVE_INSECURE_TLS,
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
    const sources = readHealthSources(healthFile, read, values, problems);
    if (sources) {
      health = {
        source: "file",
        file: healthFile,
        sources,
        pollSeconds: e.IP_HEALTH_POLL_SECONDS,
      };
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
  if (problems.length > 0) throw new ConfigError(problems);

  return {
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
    },
    planTtlMinutes: e.IP_PLAN_TTL_MINUTES,
    hypervisor,
    llm,
    akashic,
    fakeSource,
    runtime,
    health,
    catalog,
    desiredState,
    sourceDeadlineMs: e.IP_SOURCE_DEADLINE_MS,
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
      stepDeadlineMs: e.IP_BACKUP_STEP_DEADLINE_MIN * 60_000,
    },
  };
};
