// Plugin wiring (spec 126 D3, D4, D5): one plugin client per configured plugin, shared by every
// port that names it. A bearer token is read, once, from the variable the entry names; a variable
// that is unset refuses by its name only. Nothing contacts a plugin here: the client connects on
// first use, so a plugin that is down costs nothing until a port reads through it.
import { createPluginClient, type PluginClient } from "@infra-plane/adapter-plugin-mcp";
import type { PluginEntry } from "@infra-plane/contracts";
import type { Config, Env } from "./config.js";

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
