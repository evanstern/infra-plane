// `realm plugin-check <name>` (spec 126 D7): the read-only conformance calls against one configured
// plugin. It describes the plugin, then calls each read tool the plugin offers once with a small
// fixed input and reports pass or fail per tool. The client validates every reply against the
// contract, so a pass means the reply is one infra-plane accepts. It reads only: every tool here
// is a read tool, and what the plugin returns is counted, never printed.
import type { PluginClient } from "@infra-plane/adapter-plugin-mcp";
import {
  PLUGIN_REQUIRED_TOOLS,
  type PluginDescribe,
  type PluginToolName,
} from "@infra-plane/contracts";
import { PortError } from "@infra-plane/core";

export interface PluginToolResult {
  readonly tool: string;
  readonly ok: boolean;
  /** What was seen on a pass (counts), or the reason on a fail. Never a payload. */
  readonly detail: string;
}

export interface PluginCheckReport {
  readonly describe: PluginDescribe | null;
  readonly results: readonly PluginToolResult[];
  readonly ok: boolean;
}

const CALL_MS = 15_000;

const reason = (err: unknown): string =>
  err instanceof PortError ? `${err.code}: ${err.message}` : "failed";

/** `plugin.describe` alone: what Settings' Check runs. Never throws. */
export const describePlugin = async (
  client: PluginClient,
  now: () => Date = () => new Date(),
): Promise<{ describe: PluginDescribe | null; result: PluginToolResult }> => {
  try {
    const describe = await client.describe(new Date(now().getTime() + CALL_MS));
    return {
      describe,
      result: {
        tool: "plugin.describe",
        ok: true,
        detail: `${describe.name} ${describe.version}, protocol ${describe.protocol}, ports: ${describe.ports.map((p) => p.port).join(", ") || "(none)"}`,
      },
    };
  } catch (err) {
    return { describe: null, result: { tool: "plugin.describe", ok: false, detail: reason(err) } };
  }
};

/** Calls every read tool the plugin offers once and reports each. */
export const checkPlugin = async (
  client: PluginClient,
  now: () => Date = () => new Date(),
): Promise<PluginCheckReport> => {
  const first = await describePlugin(client, now);
  const results: PluginToolResult[] = [first.result];
  const { describe } = first;
  if (describe === null) return { describe, results, ok: false };
  const deadline = () => new Date(now().getTime() + CALL_MS);
  const to = now();
  const from = new Date(to.getTime() - 3_600_000);
  const window = { from: from.toISOString(), to: to.toISOString() };
  const query = { selectors: [], terms: [], excludeTerms: [], level: null, ...window };

  const run = async (tool: PluginToolName, fn: () => Promise<string>, native = false) => {
    try {
      // The port's required tools are checked first: a missing tool is Unsupported by name.
      results.push({ tool, ok: true, detail: await fn() });
    } catch (err) {
      // A native query's language is the store's own: a plugin may reject a probe it cannot parse.
      if (native && err instanceof PortError && err.code === "Invalid") {
        results.push({ tool, ok: true, detail: "the probe query was rejected as Invalid" });
        return;
      }
      results.push({ tool, ok: false, detail: reason(err) });
    }
  };

  for (const entry of describe.ports) {
    try {
      // Checks the port's required tools exist, and any the capabilities add.
      await client.port(entry.port, deadline());
    } catch (err) {
      for (const tool of PLUGIN_REQUIRED_TOOLS[entry.port]) {
        results.push({ tool, ok: false, detail: reason(err) });
      }
      continue;
    }
    if (entry.port === "checks") {
      await run("checks.list", async () => {
        const r = await client.call("checks.list", {}, deadline());
        return `${r.checks.length} checks`;
      });
    } else if (entry.port === "logs") {
      await run("logs.query", async () => {
        const r = await client.call("logs.query", { ...query, limit: 5 }, deadline());
        return `${r.lines.length} lines`;
      });
      await run("logs.count", async () => {
        const r = await client.call("logs.count", { ...query, stepSec: 600 }, deadline());
        return `${r.buckets.length} buckets`;
      });
      if (entry.capabilities.nativeQuery) {
        await run(
          "logs.native",
          async () => {
            const r = await client.call(
              "logs.native",
              { text: "*", ...window, limit: 5 },
              deadline(),
            );
            return `${r.lines.length} lines`;
          },
          true,
        );
      }
    } else if (entry.port === "metrics") {
      await run("metrics.hosts", async () => {
        const r = await client.call("metrics.hosts", {}, deadline());
        return `${r.hosts.length} hosts`;
      });
      if (entry.capabilities.containers) {
        await run("metrics.containers", async () => {
          const r = await client.call("metrics.containers", {}, deadline());
          return `${r.containers.length} containers`;
        });
      }
    } else {
      await run("expiry.read", async () => {
        const r = await client.call("expiry.read", {}, deadline());
        return `${r.items.length} items, ${r.tunnels.length} tunnels`;
      });
    }
  }
  return { describe, results, ok: results.every((r) => r.ok) };
};
