// Example plugin (spec 126 D6): serves all four read ports with fixed, plausible data, built with
// the plugin kit. It is the test and demo plugin and the template an author starts from. Every name
// and host is a placeholder (`example.internal`); nothing here is a real site.
import {
  type ChecksListOutput,
  createPluginServer,
  type ExpiryReadOutput,
  type LogsLinesOutput,
  type LogsQueryInput,
  type MetricsContainersOutput,
  type MetricsHostsOutput,
  PluginFailure,
  type PluginServer,
  type RunningPlugin,
} from "@infra-plane/plugin-kit";

export { PluginFailure, type RunningPlugin };

export const EXAMPLE_PLUGIN_NAME = "example";
export const EXAMPLE_PLUGIN_VERSION = "1.0.0";

// --- checks ----------------------------------------------------------------------------------

const FIXED_NEWEST = Date.UTC(2026, 0, 1, 12, 0, 0);

const results = (
  n: number,
  failing: boolean,
  newest: number,
): ChecksListOutput["checks"][number]["results"] => {
  return Array.from({ length: n }, (_, i) => {
    const bad = failing && i === 0;
    return {
      at: new Date(newest - i * 60_000).toISOString(),
      success: !bad,
      durationMs: bad ? null : 40 + i,
      failedConditions: bad ? ["[CONNECTED] == true"] : [],
      error: bad ? "connection refused" : null,
    };
  });
};

const checksAt = (newest: number): ChecksListOutput => ({
  checks: [
    {
      id: "docker-example-01_shop",
      group: "docker-example-01",
      name: "shop",
      kind: "http",
      intervalSec: 60,
      results: results(5, false, newest),
    },
    {
      id: "docker-example-01_cache",
      group: "docker-example-01",
      name: "cache",
      kind: "tcp",
      intervalSec: 60,
      results: results(5, true, newest),
    },
    {
      id: "docker-example-02_daily",
      group: "docker-example-02",
      name: "daily",
      kind: "http",
      intervalSec: 86_400,
      results: results(50, false, newest),
    },
  ],
});

// --- logs ------------------------------------------------------------------------------------

type Line = LogsLinesOutput["lines"][number];

const T0 = Date.UTC(2026, 0, 1, 10, 0, 0);
const line = (minute: number, service: string, level: Line["level"], text: string): Line => ({
  at: new Date(T0 + minute * 60_000).toISOString(),
  labels: { service, env: "example" },
  level,
  text,
});

const LINES: readonly Line[] = [
  line(0, "shop", "info", "listening on port 8080"),
  line(20, "shop", "warn", "slow query on orders"),
  line(45, "shop", "error", "payment gateway timeout"),
  line(70, "shop", null, "heartbeat"),
  line(95, "shop", "info", "cache warmed"),
  line(130, "shop", "info", "shutting down"),
  line(10, "cache", "info", "evicted 12 keys"),
  line(80, "cache", "error", "replica lost"),
].sort((a, b) => b.at.localeCompare(a.at));

/** The example's native language: `label=value`, for example `service=shop`. */
const parseNative = (text: string): { label: string; value: string } => {
  const m = /^([A-Za-z_][A-Za-z0-9_]*)=([^\s()]+)$/.exec(text.trim());
  if (!m?.[1] || !m[2])
    throw new PluginFailure("Invalid", "native query must look like label=value");
  return { label: m[1], value: m[2] };
};

interface Filter {
  selectors: LogsQueryInput["selectors"];
  terms: readonly string[];
  excludeTerms: readonly string[];
  level: Line["level"];
  from: string;
  to: string;
}

const matching = (f: Filter): Line[] => {
  const groups = f.selectors.filter((g) => g.length > 0);
  return LINES.filter((l) => {
    if (l.at < f.from || l.at > f.to) return false;
    if (groups.length > 0 && !groups.some((g) => g.every((s) => l.labels[s.label] === s.value)))
      return false;
    const text = l.text.toLowerCase();
    if (!f.terms.every((t) => text.includes(t.toLowerCase()))) return false;
    if (f.excludeTerms.some((t) => text.includes(t.toLowerCase()))) return false;
    return f.level === null || l.level === f.level;
  });
};

const page = (all: Line[], limit: number): LogsLinesOutput => ({
  lines: all.slice(0, limit),
  more: all.length > limit,
});

// --- metrics ---------------------------------------------------------------------------------

const SAMPLE_AT = "2026-01-01T12:00:00.000Z";
const hosts: MetricsHostsOutput = {
  hosts: [
    {
      id: "host-a",
      name: "node-a",
      entity: "node:node-a",
      status: "up",
      cpuPct: 12.5,
      memPct: 48,
      diskPct: 61,
      at: SAMPLE_AT,
    },
    {
      id: "host-b",
      name: "node-b",
      status: "down",
      cpuPct: null,
      memPct: null,
      diskPct: null,
      at: SAMPLE_AT,
    },
  ],
};
const containers: MetricsContainersOutput = {
  containers: [
    { host: "node-a", name: "shop", cpuPct: 3.2, memBytes: 268_435_456, at: SAMPLE_AT },
    { host: "node-a", name: "cache", cpuPct: 0.4, memBytes: null, at: SAMPLE_AT },
  ],
};

// --- expiry ----------------------------------------------------------------------------------

const expiry: ExpiryReadOutput = {
  items: [
    {
      id: "tls:shop.example.internal:443",
      kind: "certificate",
      subject: "shop.example.internal:443",
      entity: "service:shop",
      notAfter: "2030-06-01T00:00:00.000Z",
      detail: "issued by Example Internal CA",
    },
    {
      id: "domain:example.internal",
      kind: "domain",
      subject: "example.internal",
      notAfter: "2031-02-15T00:00:00.000Z",
      detail: "registered through the example registrar",
    },
  ],
  tunnels: [
    {
      id: "tunnel:node-a",
      subject: "node-a",
      online: true,
      lastSeen: "2026-01-01T11:59:00.000Z",
    },
    { id: "tunnel:node-b", subject: "node-b", online: false, lastSeen: null },
  ],
  errors: [{ id: "tls:old.example.internal:443", word: "timeout" }],
};

// --- the plugin ------------------------------------------------------------------------------

export interface ExamplePluginOptions {
  /** Static bearer token the plugin demands; none means open. */
  readonly token?: string | undefined;
  /**
   * The demo's clock. With it, the checks' results end at the current minute, so a demo's health
   * view shows them fresh; without it they end at a fixed instant, which the tests rely on.
   */
  readonly now?: (() => Date) | undefined;
}

export const createExamplePlugin = (options: ExamplePluginOptions = {}): PluginServer =>
  createPluginServer({
    name: EXAMPLE_PLUGIN_NAME,
    version: EXAMPLE_PLUGIN_VERSION,
    token: options.token,
    checks: {
      capabilities: { conditions: true, interval: true, history: true },
      list: async () =>
        checksAt(
          options.now ? Math.floor(options.now().getTime() / 60_000) * 60_000 : FIXED_NEWEST,
        ),
    },
    logs: {
      capabilities: { nativeQuery: true, language: "label=value", retentionDays: 30, labels: true },
      query: async (q) => page(matching(q), q.limit),
      count: async (q) => {
        const step = q.stepSec * 1000;
        const from = Date.parse(q.from);
        const to = Date.parse(q.to);
        const start = Math.floor(from / step) * step;
        const counts = new Map<number, number>();
        for (const l of matching(q)) {
          const b = Math.floor(Date.parse(l.at) / step) * step;
          counts.set(b, (counts.get(b) ?? 0) + 1);
        }
        const buckets: { at: string; count: number }[] = [];
        for (let t = start; t <= to; t += step)
          buckets.push({ at: new Date(t).toISOString(), count: counts.get(t) ?? 0 });
        return { buckets };
      },
      native: async (n) => {
        const { label, value } = parseNative(n.text);
        return page(
          matching({
            selectors: [[{ label, value }]],
            terms: [],
            excludeTerms: [],
            level: null,
            from: n.from,
            to: n.to,
          }),
          n.limit,
        );
      },
    },
    metrics: {
      capabilities: { containers: true },
      hosts: async () => hosts,
      containers: async () => containers,
    },
    expiry: {
      capabilities: { items: true, tunnels: true },
      read: async () => expiry,
    },
  });

/** Starts the example plugin on `port` (0 picks a free one) at `host` (default loopback). */
export const startExamplePlugin = (
  port = 0,
  options: ExamplePluginOptions & { readonly host?: string } = {},
): Promise<RunningPlugin> => createExamplePlugin(options).listen(port, options.host);
