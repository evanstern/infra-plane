// Plugin wiring (spec 126 D3, D4, D5): one plugin client per configured plugin, shared by every
// port that names it. A bearer token is read, once, from the variable the entry names; a variable
// that is unset refuses by its name only. Nothing contacts a plugin here: the client connects on
// first use, so a plugin that is down costs nothing until a port reads through it.
import { createPluginClient, type PluginClient } from "@infra-plane/adapter-plugin-mcp";
import type { PluginsService } from "@infra-plane/api";
import type { PluginCheck, PluginEntry, PluginUse } from "@infra-plane/contracts";
import type { Config, Env } from "./config.js";
import { describePlugin } from "./plugin-check.js";

export interface PluginRegistry {
  readonly entries: readonly PluginEntry[];
  /** The shared client for a configured plugin; throws a start-up problem for an unknown name. */
  client(name: string): PluginClient;
  has(name: string): boolean;
}

const secretOf = (env: Env, plugin: string, name: string | undefined): string | undefined => {
  if (name === undefined) return undefined;
  const v = env[name];
  if (v === undefined || v === "") {
    throw new Error(`plugin ${plugin}: token variable ${name} is not set`);
  }
  return v;
};

export const buildPluginRegistry = (
  entries: readonly PluginEntry[],
  env: Env = process.env,
): PluginRegistry => {
  const clients = new Map<string, PluginClient>();
  for (const e of entries) {
    const token = secretOf(env, e.name, e.tokenEnv);
    clients.set(
      e.name,
      createPluginClient({
        plugin: e.name,
        url: e.url,
        ...(token ? { token } : {}),
        ...(e.deadlineMs !== undefined ? { deadlineMs: e.deadlineMs } : {}),
      }),
    );
  }
  return {
    entries,
    has: (name) => clients.has(name),
    client(name) {
      const c = clients.get(name);
      if (!c) throw new Error(`plugin "${name}" is not listed in IP_PLUGINS_FILE; docs/plugins.md`);
      return c;
    },
  };
};

/**
 * A plugin-backed adapter whose first `capabilities()` read starts a background describe, so the
 * declared capabilities are in place for the next read without a start-up contact (D5). A failure
 * is left for the call that needs the plugin to report.
 */
export const describedOnFirstUse = <T extends { capabilities(): unknown; ready(): Promise<void> }>(
  source: T,
): T => {
  let asked = false;
  return {
    ...source,
    capabilities: () => {
      if (!asked) {
        asked = true;
        void source.ready().catch(() => undefined);
      }
      return source.capabilities();
    },
  };
};

const byConfig = new WeakMap<Config, PluginRegistry>();

/**
 * The registry for a configuration, built on first use and then shared: the health, log and
 * expiry wirings each ask for it and so share one client per plugin.
 */
export const pluginsFor = (config: Config, env: Env = process.env): PluginRegistry => {
  let r = byConfig.get(config);
  if (!r) {
    r = buildPluginRegistry(config.plugins, env);
    byConfig.set(config, r);
  }
  return r;
};

/** The ports each configured plugin fills, as the configuration names them. */
export const pluginUses = (config: Config): ReadonlyMap<string, PluginUse[]> => {
  const uses = new Map<string, PluginUse[]>();
  const add = (plugin: string | undefined, use: PluginUse) => {
    if (plugin === undefined) return;
    uses.set(plugin, [...(uses.get(plugin) ?? []), use]);
  };
  if (config.health?.source === "fake" && config.pluginExample) {
    add(config.pluginExample.name, {
      port: "checks",
      source: `${config.pluginExample.name}-plugin`,
    });
  }
  if (config.health?.source === "file") {
    for (const s of config.health.sources) {
      if (s.kind === "plugin") add(s.plugin, { port: s.port ?? "checks", source: s.name });
    }
  }
  if (config.logs?.source === "file" && config.logs.config.store.kind === "plugin") {
    add(config.logs.config.store.plugin, { port: "logs", source: config.logs.config.store.name });
  }
  if (config.expiry?.source === "file") {
    for (const s of config.expiry.settings.sources) {
      if (s.adapter === "plugin") add(s.plugin, { port: "expiry", source: s.name });
    }
  }
  return uses;
};

export interface PluginsServiceOptions {
  readonly clock: () => Date;
  readonly env?: Env;
}

/** What Settings lists and Check runs (spec 126 D8). Reads and describes only. */
export const createPluginsService = (
  config: Config,
  options: PluginsServiceOptions,
): PluginsService => {
  const registry = pluginsFor(config, options.env ?? process.env);
  const uses = pluginUses(config);
  const last = new Map<string, PluginCheck>();
  const hostOf = (url: string): string => {
    try {
      return new URL(url).host;
    } catch {
      return "";
    }
  };
  return {
    view: () => ({
      plugins: config.plugins.map((p) => ({
        name: p.name,
        host: hostOf(p.url),
        usedBy: uses.get(p.name) ?? [],
        lastCheck: last.get(p.name) ?? null,
      })),
    }),
    async check(name) {
      if (!registry.has(name)) return null;
      const { describe, result } = await describePlugin(registry.client(name), options.clock);
      const checked: PluginCheck = {
        ok: result.ok,
        at: options.clock().toISOString(),
        pluginName: describe?.name ?? null,
        version: describe?.version ?? null,
        protocol: describe?.protocol ?? null,
        ports: describe?.ports.map((p) => p.port) ?? [],
        error: result.ok ? null : result.detail,
      };
      last.set(name, checked);
      return checked;
    },
  };
};
