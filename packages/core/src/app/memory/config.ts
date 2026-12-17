// Memory configuration (spec 179 D2, SC5): IP_MEMORY and the adapter's own keys, zod-checked.
// Every problem names the variable and ends with the doc page, so a bad value fails at start-up
// with where to look. Nothing is on by assumption: with IP_MEMORY unset no memory is built and the
// tool and the Inbox kinds are not offered.
import { MEMORY_DEFAULT_TTL_DAYS } from "@infra-plane/contracts";
import { z } from "zod";

export const MEMORY_DOCS = {
  overview: "docs/memory/README.md",
  git: "docs/memory/git.md",
  fake: "docs/memory/fake.md",
} as const;

export const MEMORY_ADAPTER_IDS = ["git", "fake"] as const;
export type MemoryAdapterId = (typeof MEMORY_ADAPTER_IDS)[number];

export interface MemoryGitConfig {
  readonly dir: string;
  readonly gitBin: string | null;
  /** The remote URL, never with credentials. */
  readonly remote: string | null;
  readonly push: boolean;
  /** The name of the environment variable holding the push token. */
  readonly tokenEnv: string | null;
}

export interface MemoryConfig {
  /** Null: no memory; nothing is built or offered. */
  readonly adapter: MemoryAdapterId | null;
  readonly git: MemoryGitConfig | null;
  readonly ttlDays: number;
}

export const NO_MEMORY: MemoryConfig = {
  adapter: null,
  git: null,
  ttlDays: MEMORY_DEFAULT_TTL_DAYS,
};

const see = (page: string): string => ` See ${page}.`;

const blank = (v: string | undefined): string | undefined =>
  v === undefined || v.trim() === "" ? undefined : v.trim();

const KEYS = [
  "IP_MEMORY",
  "IP_MEMORY_TTL_DAYS",
  "IP_MEMORY_GIT_DIR",
  "IP_MEMORY_GIT_BIN",
  "IP_MEMORY_GIT_REMOTE",
  "IP_MEMORY_GIT_PUSH",
  "IP_MEMORY_GIT_TOKEN_ENV",
] as const;

const envSchema = z.object({
  IP_MEMORY: z
    .enum(MEMORY_ADAPTER_IDS, {
      error: `IP_MEMORY must be git or fake.${see(MEMORY_DOCS.overview)}`,
    })
    .optional(),
  IP_MEMORY_TTL_DAYS: z.coerce
    .number({
      error: `IP_MEMORY_TTL_DAYS must be a whole number from 1 to 3650.${see(MEMORY_DOCS.overview)}`,
    })
    .int({
      error: `IP_MEMORY_TTL_DAYS must be a whole number from 1 to 3650.${see(MEMORY_DOCS.overview)}`,
    })
    .min(1, {
      error: `IP_MEMORY_TTL_DAYS must be a whole number from 1 to 3650.${see(MEMORY_DOCS.overview)}`,
    })
    .max(3650, {
      error: `IP_MEMORY_TTL_DAYS must be a whole number from 1 to 3650.${see(MEMORY_DOCS.overview)}`,
    })
    .default(MEMORY_DEFAULT_TTL_DAYS),
  IP_MEMORY_GIT_DIR: z.string().optional(),
  IP_MEMORY_GIT_BIN: z.string().optional(),
  IP_MEMORY_GIT_REMOTE: z.string().optional(),
  IP_MEMORY_GIT_PUSH: z
    .enum(["on", "off"], { error: `IP_MEMORY_GIT_PUSH must be on or off.${see(MEMORY_DOCS.git)}` })
    .default("off"),
  IP_MEMORY_GIT_TOKEN_ENV: z
    .string()
    .regex(/^[A-Z_][A-Z0-9_]{0,99}$/, {
      error: `IP_MEMORY_GIT_TOKEN_ENV must be the NAME of an environment variable, such as MEMORY_GIT_TOKEN, not the token itself.${see(MEMORY_DOCS.git)}`,
    })
    .optional(),
});

/** A remote is an https, http, ssh or git URL, or `user@host:path`; credentials never go in it. */
export const checkMemoryRemote = (remote: string): string | null => {
  if (/^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+:[^\s]+$/.test(remote)) return null;
  let url: URL;
  try {
    url = new URL(remote);
  } catch {
    return `IP_MEMORY_GIT_REMOTE must be an https, ssh or git URL such as https://example.internal/memory.git.${see(MEMORY_DOCS.git)}`;
  }
  if (!["https:", "http:", "ssh:", "git:"].includes(url.protocol)) {
    return `IP_MEMORY_GIT_REMOTE must be an https, ssh or git URL.${see(MEMORY_DOCS.git)}`;
  }
  if (url.password !== "" || (url.protocol !== "ssh:" && url.username !== "")) {
    return `IP_MEMORY_GIT_REMOTE must not carry credentials; put the token in an environment variable and name it in IP_MEMORY_GIT_TOKEN_ENV.${see(MEMORY_DOCS.git)}`;
  }
  return null;
};

/** The remote as shown to the operator: any user info removed. */
export const publicMemoryRemote = (remote: string): string =>
  remote.replace(/^([A-Za-z][A-Za-z0-9+.-]*:\/\/)[^/@]*@/, "$1");

/**
 * Parses the environment. Problems are returned all at once, never thrown. `nodeEnv` refuses the
 * fake adapter in production. `env` also answers whether a named token variable is set.
 */
export const parseMemoryConfig = (
  env: Readonly<Record<string, string | undefined>>,
): { readonly config: MemoryConfig; readonly problems: readonly string[] } => {
  const problems: string[] = [];
  const raw: Record<string, string | undefined> = {};
  for (const k of KEYS) raw[k] = blank(env[k]);
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    for (const i of parsed.error.issues) problems.push(i.message);
    return { config: NO_MEMORY, problems };
  }
  const e = parsed.data;
  const adapter = e.IP_MEMORY ?? null;

  if (adapter === null) {
    for (const k of KEYS) {
      if (k !== "IP_MEMORY" && raw[k] !== undefined) {
        problems.push(
          `${k} is set but IP_MEMORY is not; set IP_MEMORY=git or remove it.${see(MEMORY_DOCS.overview)}`,
        );
      }
    }
    return { config: NO_MEMORY, problems };
  }

  if (adapter === "fake") {
    if (env.NODE_ENV === "production") {
      problems.push(
        `IP_MEMORY: fake is demo only and is not allowed when NODE_ENV=production.${see(MEMORY_DOCS.fake)}`,
      );
    }
    for (const k of KEYS.filter((x) => x.startsWith("IP_MEMORY_GIT_"))) {
      if (raw[k] !== undefined)
        problems.push(`${k} is for IP_MEMORY=git, not fake.${see(MEMORY_DOCS.fake)}`);
    }
    return { config: { adapter, git: null, ttlDays: e.IP_MEMORY_TTL_DAYS }, problems };
  }

  const dir = e.IP_MEMORY_GIT_DIR;
  if (dir === undefined) {
    problems.push(`IP_MEMORY_GIT_DIR is required with IP_MEMORY=git.${see(MEMORY_DOCS.git)}`);
  }
  const remote = e.IP_MEMORY_GIT_REMOTE ?? null;
  if (remote !== null) {
    const bad = checkMemoryRemote(remote);
    if (bad) problems.push(bad);
  }
  const push = e.IP_MEMORY_GIT_PUSH === "on";
  if (push && remote === null) {
    problems.push(`IP_MEMORY_GIT_PUSH=on needs IP_MEMORY_GIT_REMOTE.${see(MEMORY_DOCS.git)}`);
  }
  const tokenEnv = e.IP_MEMORY_GIT_TOKEN_ENV ?? null;
  if (tokenEnv !== null && push && blank(env[tokenEnv]) === undefined) {
    problems.push(
      `IP_MEMORY_GIT_TOKEN_ENV names ${tokenEnv}, which is not set.${see(MEMORY_DOCS.git)}`,
    );
  }
  return {
    config: {
      adapter,
      git:
        dir === undefined
          ? null
          : { dir, gitBin: e.IP_MEMORY_GIT_BIN ?? null, remote, push, tokenEnv },
      ttlDays: e.IP_MEMORY_TTL_DAYS,
    },
    problems,
  };
};
