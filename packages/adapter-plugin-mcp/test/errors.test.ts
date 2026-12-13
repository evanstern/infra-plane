// Error mapping (spec 126 D4, AC 3): every failure leaves as the port's PortError code, with a
// message that names the plugin and the tool and never the payload or the token.

import { PLUGIN_LIMITS } from "@infra-plane/contracts";
import { MAX_CHECK_RESULTS, PortError } from "@infra-plane/core";
import { startExamplePlugin } from "@infra-plane/plugin-example";
import { afterEach, describe, expect, it } from "vitest";
import {
  createPluginCheckSource,
  createPluginClient,
  createPluginLogQuery,
  createPluginMetricsSource,
} from "../src/index.js";
import { describeReply, ok, type Scripted, startScripted, type ToolReply } from "./scripted.js";

const TOKEN = "scripted-secret-token-value";
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((f) => f()));
});

const scripted = async (tools: Record<string, ToolReply>): Promise<Scripted> => {
  const s = await startScripted(tools);
  cleanups.push(() => s.close());
  return s;
};
const soon = (ms = 3000) => new Date(Date.now() + ms);
const checks = (s: Scripted, extra: { deadlineMs?: number; maxReplyBytes?: number } = {}) =>
  createPluginCheckSource({
    name: "checks",
    client: createPluginClient({ plugin: "scripted", url: s.url, token: TOKEN, ...extra }),
  });

const failure = async (p: Promise<unknown>): Promise<PortError> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PortError);
  return err as PortError;
};

const check = (over: Record<string, unknown> = {}) => ({
  id: "a",
  group: null,
  name: "a",
  kind: "http",
  intervalSec: null,
  results: [],
  ...over,
});

describe("error mapping", () => {
  it("maps a call that outlives its deadline to Unreachable", async () => {
    const s = await scripted({
      "plugin.describe": describeReply(),
      "checks.list": async () => {
        await new Promise((r) => setTimeout(r, 2000).unref());
        return ok({ checks: [] });
      },
    });
    // Warm the connection, describe and tools/list on a generous deadline, so only the tool call is
    // timed: the per-call deadline below is the one that bounds checks.list.
    const source = checks(s);
    await source.ready(soon(10_000));
    const e = await failure(source.listChecks(soon(150)));
    expect(e.code).toBe("Unreachable");
    expect(e.message).toContain("plugin scripted");
    expect(e.message).toContain("checks.list");
    expect(e.message).not.toContain(TOKEN);
  });

  it.each([401, 403])(
    "maps status %i to Forbidden without the token in the message",
    async (status) => {
      const s = await scripted({ "plugin.describe": describeReply() });
      s.status = status;
      const e = await failure(checks(s).listChecks(soon()));
      expect(e.code).toBe("Forbidden");
      expect(e.message).toContain("plugin scripted");
      expect(e.message).not.toContain(TOKEN);
    },
  );

  it("sends the bearer token and keeps it out of every message", async () => {
    const s = await scripted({
      "plugin.describe": describeReply(),
      "checks.list": ok({ checks: [] }),
    });
    await checks(s).listChecks(soon());
    expect(s.seen.every((r) => r.authorization === `Bearer ${TOKEN}`)).toBe(true);
  });

  it("maps an off-schema reply to Invalid naming the tool and field, not the payload", async () => {
    const s = await scripted({
      "plugin.describe": describeReply(),
      "checks.list": ok({ checks: [check({ kind: "payload-marker-xyz" })] }),
    });
    const e = await failure(checks(s).listChecks(soon()));
    expect(e.code).toBe("Invalid");
    expect(e.message).toContain("plugin scripted");
    expect(e.message).toContain("checks.list");
    expect(e.message).toContain("checks.0.kind");
    expect(e.message).not.toContain("payload-marker-xyz");
  });

  it("maps a reply with too many results to Invalid", async () => {
    expect(PLUGIN_LIMITS.resultsPerCheck).toBe(MAX_CHECK_RESULTS);
    const result = {
      at: "2026-01-01T00:00:00Z",
      success: true,
      durationMs: 1,
      failedConditions: [],
      error: null,
    };
    const s = await scripted({
      "plugin.describe": describeReply(),
      "checks.list": ok({
        checks: [check({ results: Array.from({ length: MAX_CHECK_RESULTS + 1 }, () => result) })],
      }),
    });
    const e = await failure(checks(s).listChecks(soon()));
    expect(e.code).toBe("Invalid");
    expect(e.message).toContain("checks.0.results");
  });

  it("maps a missing tool to Unsupported naming the plugin and the port", async () => {
    const s = await scripted({ "plugin.describe": describeReply() });
    const e = await failure(checks(s).listChecks(soon()));
    expect(e.code).toBe("Unsupported");
    expect(e.message).toContain("plugin scripted");
    expect(e.message).toContain("checks.list");
    expect(e.message).toContain("checks");
  });

  it("maps a describe without the port to Unsupported", async () => {
    const s = await scripted({
      "plugin.describe": describeReply({ ports: [] }),
      "logs.query": ok({ lines: [], more: false }),
    });
    const logs = createPluginLogQuery({
      name: "logs",
      client: createPluginClient({ plugin: "scripted", url: s.url }),
    });
    const e = await failure(
      logs.query(
        {
          selectors: [],
          terms: [],
          excludeTerms: [],
          level: null,
          from: new Date(0),
          to: new Date(),
          limit: 5,
        },
        soon(),
      ),
    );
    expect(e.code).toBe("Unsupported");
    expect(e.message).toContain("plugin scripted");
    expect(e.message).toContain("logs");
  });

  it("maps a protocol version other than 1 to Unsupported", async () => {
    const s = await scripted({
      "plugin.describe": describeReply({ protocol: 2 }),
      "checks.list": ok({ checks: [] }),
    });
    const e = await failure(checks(s).listChecks(soon()));
    expect(e.code).toBe("Unsupported");
    expect(e.message).toContain("plugin scripted");
    expect(e.message).toContain("protocol");
  });

  it("maps a plugin without plugin.describe to Unsupported", async () => {
    const s = await scripted({ "checks.list": ok({ checks: [] }) });
    const e = await failure(checks(s).listChecks(soon()));
    expect(e.code).toBe("Unsupported");
    expect(e.message).toContain("plugin.describe");
  });

  it("maps a reply over the size cap to Invalid", async () => {
    const s = await scripted({
      "plugin.describe": describeReply(),
      "checks.list": ok({ checks: [check({ name: "x".repeat(900) })] }),
    });
    const e = await failure(checks(s, { maxReplyBytes: 600 }).listChecks(soon()));
    expect(e.code).toBe("Invalid");
    expect(e.message).toContain("cap");
    expect(e.message).toContain("checks.list");
  });

  it("carries a plugin's own error result through with its code, redacted", async () => {
    const s = await scripted({
      "plugin.describe": describeReply(),
      "checks.list": {
        isError: true,
        content: [{ type: "text", text: "x" }],
        structuredContent: {
          code: "Forbidden",
          message: `the monitor refused key ${TOKEN} password=hunter2`,
        },
      },
    });
    const e = await failure(checks(s).listChecks(soon()));
    expect(e.code).toBe("Forbidden");
    expect(e.message).toContain("checks.list");
    expect(e.message).not.toContain(TOKEN);
    expect(e.message).not.toContain("hunter2");
  });

  it("refuses an error code the port does not use and an error result off the contract", async () => {
    const s = await scripted({
      "plugin.describe": describeReply(),
      "checks.list": {
        isError: true,
        content: [{ type: "text", text: "x" }],
        structuredContent: { code: "NotFound", message: "no" },
      },
      "metrics.hosts": { isError: true, content: [{ type: "text", text: "boom" }] },
    });
    expect((await failure(checks(s).listChecks(soon()))).code).toBe("Invalid");
    const metrics = createPluginMetricsSource({
      name: "m",
      client: createPluginClient({ plugin: "scripted", url: s.url }),
    });
    const e = await failure(metrics.listHosts(soon()));
    expect(e.code).toBe("Invalid");
    expect(e.message).not.toContain("boom");
  });

  it("throws Unreachable for a deadline already past without calling the plugin", async () => {
    const s = await scripted({ "plugin.describe": describeReply() });
    const e = await failure(checks(s).listChecks(new Date(Date.now() - 1)));
    expect(e.code).toBe("Unreachable");
    expect(s.seen).toHaveLength(0);
  });

  it("connects lazily: building an adapter makes no request", async () => {
    const s = await scripted({ "plugin.describe": describeReply() });
    checks(s);
    expect(s.seen).toHaveLength(0);
  });

  it("reports the declared capabilities after ready, conservative ones before", async () => {
    const plugin = await startExamplePlugin(0);
    cleanups.push(() => plugin.close());
    const logs = createPluginLogQuery({
      name: "logs",
      client: createPluginClient({ plugin: "example", url: plugin.url }),
    });
    expect(logs.capabilities().nativeQuery).toBe(false);
    await logs.ready();
    expect(logs.capabilities()).toEqual({
      nativeQuery: true,
      language: "label=value",
      retentionDays: 30,
      labels: true,
    });
  });
});
