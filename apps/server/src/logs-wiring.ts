// Log store wiring (spec 061, T011): builds the store adapter named by the configuration and the
// log service over it, joined with the inventory, runtime and catalog for entity placement. The
// core sees only the log-query port. Credentials are read from the environment variable the file
// names, once, here; they are never logged or put in an error, and a variable that is unset
// refuses by its name only. Read-only (ADR-0033): nothing here writes to the store.

import { createPluginLogQuery } from "@infra-plane/adapter-plugin-mcp";
import type { LogsConfig } from "@infra-plane/contracts";
import {
  type CatalogService,
  createLogService,
  type LlmProviderPort,
  type LogQueryPort,
  type LogService,
  type LogWorld,
  type LogWorldSources,
  type RuntimeInventoryService,
  readLogWorld,
} from "@infra-plane/core";
import { createDemoLlm } from "@infra-plane/llm-fake";
import { createDemoLogs, type FakeLogStore } from "@infra-plane/logs-fake";
import { createLokiSource } from "@infra-plane/logs-loki";
import { createVictoriaLogsSource } from "@infra-plane/logs-victoria";
import { createLogsSource } from "@infra-plane/source-logs";
import type { Config, Env } from "./config.js";
import { describedOnFirstUse, pluginsFor } from "./plugins-wiring.js";
import type { QaPorts } from "./qa-wiring.js";

export interface BuiltLogs {
  readonly service: LogService;
  /** The world the service places entities on; the live source reads the same one. */
  readonly world: () => Promise<LogWorld>;
  /** The fake stores among the configured ones, for the demo control port. */
  readonly fakes: readonly FakeLogStore[];
}

export interface LogsWiringOptions {
  readonly clock: () => Date;
  readonly inventory?: LogWorldSources["inventory"];
  readonly runtime?: RuntimeInventoryService;
  readonly catalog?: CatalogService;
  /** The model that drafts queries. With `IP_LOGS=fake` and none, the scripted demo model. */
  readonly llm?: LlmProviderPort | null;
  /** A demo store built by start-up (so its control port and the app share one); else built here. */
  readonly fakeStore?: FakeLogStore;
  readonly timezone?: string;
  /** Where the store's credential variables are read from. Default: process.env. */
  readonly env?: Env;
}

const secretOf = (env: Env, name: string | undefined): string | undefined => {
  if (name === undefined) return undefined;
  const v = env[name];
  if (v === undefined || v === "")
    throw new Error(`log store credential variable ${name} is not set`);
  return v;
};

const definedOnly = <T extends object>(o: T): { [K in keyof T]?: NonNullable<T[K]> } =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]?: NonNullable<T[K]>;
  };

const storeOf = (config: Config, cfg: LogsConfig, env: Env): LogQueryPort => {
  const s = cfg.store;
  if (s.kind === "plugin") {
    // Spec 126: an out-of-process plugin; the client is shared with the other ports.
    return describedOnFirstUse(
      createPluginLogQuery({
        name: s.name,
        client: pluginsFor(config, env).client(s.plugin as string),
      }),
    );
  }
  const url = s.url as string;
  const token = secretOf(env, s.tokenEnv);
  const username = secretOf(env, s.usernameEnv);
  const password = secretOf(env, s.passwordEnv);
  const common = {
    name: s.name,
    baseUrl: url,
    ...(token ? { token } : {}),
    ...(username !== undefined && password !== undefined ? { username, password } : {}),
    ...(s.retentionDays !== undefined ? { retentionDays: s.retentionDays } : {}),
  };
  if (s.kind === "loki") {
    return createLokiSource({
      ...common,
      ...(s.tenant ? { tenant: s.tenant } : {}),
      ...(cfg.labels?.level ? { levelLabel: cfg.labels.level } : {}),
      ...(cfg.labels?.host ? { hostLabel: cfg.labels.host } : {}),
    });
  }
  return createVictoriaLogsSource({
    ...common,
    ...(cfg.labels?.level ? { levelField: cfg.labels.level } : {}),
  });
};

/** The log service for the configuration, or null when no store is configured. */
export const buildLogs = (config: Config, options: LogsWiringOptions): BuiltLogs | null => {
  const lc = config.logs;
  if (lc === null) return null;
  const env = options.env ?? process.env;
  const fakes: FakeLogStore[] = [];
  let store: LogQueryPort;
  let file: LogsConfig | undefined;
  let llm = options.llm ?? undefined;
  if (lc.source === "fake") {
    const demo = options.fakeStore ?? createDemoLogs({ clock: options.clock });
    fakes.push(demo);
    store = demo;
    // Demo only: drafting works without a real model.
    llm ??= createDemoLlm();
  } else {
    file = lc.config;
    store = storeOf(config, lc.config, env);
  }
  const world = () =>
    readLogWorld({
      ...(options.inventory ? { inventory: options.inventory } : {}),
      ...(options.runtime ? { runtime: options.runtime } : {}),
      ...(options.catalog ? { catalog: options.catalog } : {}),
    });
  const service = createLogService({
    store,
    world,
    clock: options.clock,
    timezone: options.timezone ?? config.timeZone,
    ...(file?.labels ? { labels: definedOnly(file.labels) } : {}),
    ...(file?.limits ? { limits: definedOnly(file.limits) } : {}),
    ...(llm ? { llm } : {}),
  });
  return { service, world, fakes };
};

/** The Q&A ports with the live log source added; unchanged when there is no log service. */
export const withLogsSource = (
  qa: QaPorts,
  logs: BuiltLogs | null,
  options: { readonly clock: () => Date; readonly uiBaseUrl?: string },
): QaPorts =>
  logs
    ? {
        ...qa,
        sources: [
          ...qa.sources,
          createLogsSource({
            logs: logs.service,
            world: logs.world,
            clock: options.clock,
            ...(options.uiBaseUrl ? { uiBaseUrl: options.uiBaseUrl } : {}),
          }),
        ],
      }
    : qa;
