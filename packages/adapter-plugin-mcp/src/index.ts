// Adapters that fill four read ports from an out-of-process plugin over MCP (spec 126 D4): check
// source, log query, metrics source and expiry source. Each port method is one tool call
// (`<port>.<method>`, see packages/contracts/src/plugin-protocol.ts); every reply is validated
// against the contract and its wire dates become `Date`s. The connection opens lazily and is shared
// by the adapters made from one `PluginClient`.
//
// `capabilities()` is synchronous, so it reports what the plugin declared at the last describe, and
// conservative defaults (nothing optional) before the first one. Call `ready()` first when the
// capabilities matter; every other call describes on its own when needed. A plugin that is down at
// start-up therefore costs nothing until the port is used.

import { PLUGIN_LIMITS } from "@infra-plane/contracts";
import {
  type CheckResult,
  type CheckSourceCapabilities,
  type CheckSourcePort,
  type ContainerSample,
  type ExpiryCapabilities,
  type ExpiryRead,
  type ExpirySourcePort,
  type HostSample,
  type LogCountBucket,
  type LogLinesResult,
  type LogQuery,
  type LogQueryPort,
  type LogStoreCapabilities,
  MAX_CHECK_RESULTS,
  type MetricsSourceCapabilities,
  type MetricsSourcePort,
  PortError,
  type SourceCheck,
  type StoreLogLine,
} from "@infra-plane/core";
import type { PluginClient } from "./client.js";

export {
  createPluginClient,
  DEFAULT_PLUGIN_DEADLINE_MS,
  type PluginClient,
  type PluginClientOptions,
} from "./client.js";

export const PLUGIN_ADAPTER_KIND = "plugin";

export interface PluginAdapterOptions {
  /** The source name from configuration. */
  readonly name: string;
  readonly client: PluginClient;
}

/** What the plugin-backed adapters add to their port. */
export interface PluginBacked {
  /** The plugin's name from the realm manifest. */
  readonly plugin: string;
  /** Describes the plugin (checking protocol, port and tools) so `capabilities()` is the real one. */
  ready(deadline?: Date): Promise<void>;
}

const READY_MS = 10_000;
const later = (deadline?: Date): Date => deadline ?? new Date(Date.now() + READY_MS);

const offSchema = (client: PluginClient, tool: string, path: string): PortError =>
  new PortError("Invalid", `plugin ${client.plugin} ${tool} reply is off schema at ${path}`);

// --- check source ----------------------------------------------------------------------------

export type PluginCheckSource = CheckSourcePort & PluginBacked;

export const createPluginCheckSource = ({
  name,
  client,
}: PluginAdapterOptions): PluginCheckSource => {
  let caps: CheckSourceCapabilities = { conditions: false, interval: false, history: false };
  const ensure = async (deadline: Date): Promise<void> => {
    caps = (await client.port("checks", deadline)).capabilities;
  };
  return {
    name,
    kind: PLUGIN_ADAPTER_KIND,
    plugin: client.plugin,
    capabilities: () => caps,
    ready: (deadline) => ensure(later(deadline)),
    async listChecks(deadline) {
      await ensure(deadline);
      const reply = await client.call("checks.list", {}, deadline);
      return reply.checks.map((c, i): SourceCheck => {
        if (c.results.length > MAX_CHECK_RESULTS)
          throw offSchema(client, "checks.list", `checks.${i}.results`);
        const results = c.results.map(
          (r): CheckResult => ({
            at: new Date(r.at),
            success: r.success,
            durationMs: r.durationMs,
            failedConditions: r.failedConditions.map(client.scrub),
            error: r.error === null ? null : client.scrub(r.error),
          }),
        );
        return {
          id: c.id,
          group: c.group,
          name: c.name,
          kind: c.kind,
          intervalSec: c.intervalSec,
          results,
          ...(c.entity !== undefined ? { entity: c.entity } : {}),
          ...(c.alsoEntities !== undefined ? { alsoEntities: c.alsoEntities } : {}),
        };
      });
    },
  };
};

// --- log query -------------------------------------------------------------------------------

export type PluginLogQuery = LogQueryPort & PluginBacked;

const neutralInput = (q: LogQuery) => ({
  selectors: q.selectors.map((g) => g.map((s) => ({ label: s.label, value: s.value }))),
  terms: [...q.terms],
  excludeTerms: [...q.excludeTerms],
  level: q.level,
  from: q.from.toISOString(),
  to: q.to.toISOString(),
});

const clampLimit = (limit: number): number =>
  Math.min(Math.max(1, Math.trunc(limit)), PLUGIN_LIMITS.logLines);

export const createPluginLogQuery = ({ name, client }: PluginAdapterOptions): PluginLogQuery => {
  let caps: LogStoreCapabilities = {
    nativeQuery: false,
    language: null,
    retentionDays: null,
    labels: false,
  };
  const ensure = async (deadline: Date): Promise<void> => {
    caps = (await client.port("logs", deadline)).capabilities;
  };
  const lines = (
    tool: string,
    limit: number,
    reply: { lines: readonly WireLine[]; more: boolean },
  ): LogLinesResult => {
    if (reply.lines.length > limit) throw offSchema(client, tool, "lines");
    return {
      lines: reply.lines.map(
        (l): StoreLogLine => ({
          at: new Date(l.at),
          labels: l.labels,
          level: l.level,
          text: l.text,
        }),
      ),
      more: reply.more,
    };
  };
  return {
    name,
    kind: PLUGIN_ADAPTER_KIND,
    plugin: client.plugin,
    capabilities: () => caps,
    ready: (deadline) => ensure(later(deadline)),
    compile(q) {
      const groups = q.selectors
        .filter((g) => g.length > 0)
        .map((g) => `{${g.map((s) => `${s.label}=${JSON.stringify(s.value)}`).join(",")}}`)
        .join(" | ");
      const parts = [
        `plugin ${client.plugin}`,
        groups === "" ? "{}" : groups,
        ...q.terms.map((t) => JSON.stringify(t)),
        ...q.excludeTerms.map((t) => `-${JSON.stringify(t)}`),
        ...(q.level ? [`level=${q.level}`] : []),
      ];
      return parts.join(" ");
    },
    async query(q, deadline) {
      await ensure(deadline);
      const limit = clampLimit(q.limit);
      const reply = await client.call("logs.query", { ...neutralInput(q), limit }, deadline);
      return lines("logs.query", limit, reply);
    },
    async countOverTime(q, stepSec, deadline): Promise<LogCountBucket[]> {
      await ensure(deadline);
      const reply = await client.call(
        "logs.count",
        { ...neutralInput(q), stepSec: Math.max(1, Math.trunc(stepSec)) },
        deadline,
      );
      return reply.buckets.map((b) => ({ at: new Date(b.at), count: b.count }));
    },
    async queryNative(text, from, to, limit, deadline) {
      await ensure(deadline);
      if (!caps.nativeQuery)
        throw new PortError("Unsupported", `plugin ${client.plugin} has no native log queries`);
      const max = clampLimit(limit);
      const reply = await client.call(
        "logs.native",
        { text, from: from.toISOString(), to: to.toISOString(), limit: max },
        deadline,
      );
      return lines("logs.native", max, reply);
    },
  };
};

interface WireLine {
  readonly at: string;
  readonly labels: Record<string, string>;
  readonly level: StoreLogLine["level"];
  readonly text: string;
}

// --- metrics source --------------------------------------------------------------------------

export type PluginMetricsSource = MetricsSourcePort & PluginBacked;

export const createPluginMetricsSource = ({
  name,
  client,
}: PluginAdapterOptions): PluginMetricsSource => {
  let caps: MetricsSourceCapabilities = { containers: false };
  const ensure = async (deadline: Date): Promise<void> => {
    caps = (await client.port("metrics", deadline)).capabilities;
  };
  return {
    name,
    kind: PLUGIN_ADAPTER_KIND,
    plugin: client.plugin,
    capabilities: () => caps,
    ready: (deadline) => ensure(later(deadline)),
    async listHosts(deadline) {
      await ensure(deadline);
      const reply = await client.call("metrics.hosts", {}, deadline);
      return reply.hosts.map(
        (h): HostSample => ({
          id: h.id,
          name: h.name,
          ...(h.entity !== undefined ? { entity: h.entity } : {}),
          status: h.status,
          cpuPct: h.cpuPct,
          memPct: h.memPct,
          diskPct: h.diskPct,
          at: new Date(h.at),
        }),
      );
    },
    async listContainers(deadline) {
      await ensure(deadline);
      if (!caps.containers)
        throw new PortError("Unsupported", `plugin ${client.plugin} reports no containers`);
      const reply = await client.call("metrics.containers", {}, deadline);
      return reply.containers.map(
        (c): ContainerSample => ({
          host: c.host,
          name: c.name,
          cpuPct: c.cpuPct,
          memBytes: c.memBytes,
          at: new Date(c.at),
        }),
      );
    },
  };
};

// --- expiry source ---------------------------------------------------------------------------

export type PluginExpirySource = ExpirySourcePort & PluginBacked;

export const createPluginExpirySource = ({
  name,
  client,
}: PluginAdapterOptions): PluginExpirySource => {
  let caps: ExpiryCapabilities = { items: false, tunnels: false };
  const ensure = async (deadline: Date): Promise<void> => {
    caps = (await client.port("expiry", deadline)).capabilities;
  };
  return {
    name,
    kind: PLUGIN_ADAPTER_KIND,
    plugin: client.plugin,
    capabilities: () => caps,
    ready: (deadline) => ensure(later(deadline)),
    async read(deadline): Promise<ExpiryRead> {
      await ensure(deadline);
      const reply = await client.call("expiry.read", {}, deadline);
      const ids = new Set<string>();
      for (const [i, item] of reply.items.entries()) {
        if (ids.has(item.id)) throw offSchema(client, "expiry.read", `items.${i}.id`);
        ids.add(item.id);
      }
      return {
        items: caps.items
          ? reply.items.map((i) => ({
              id: i.id,
              kind: i.kind,
              subject: i.subject,
              ...(i.entity !== undefined ? { entity: i.entity } : {}),
              notAfter: new Date(i.notAfter),
              detail: client.scrub(i.detail),
            }))
          : [],
        tunnels: caps.tunnels
          ? reply.tunnels.map((t) => ({
              id: t.id,
              subject: t.subject,
              ...(t.entity !== undefined ? { entity: t.entity } : {}),
              online: t.online,
              lastSeen: t.lastSeen === null ? null : new Date(t.lastSeen),
            }))
          : [],
        errors: reply.errors.map((e) => ({ id: e.id, word: e.word })),
      };
    },
  };
};
