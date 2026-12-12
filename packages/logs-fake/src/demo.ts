// Demo data for the fake log store: two days of lines on the demo runtime's hosts, stacks and
// containers (runtime-fake) and on the fake hypervisor's VMs (hypervisor-fake), so every view of
// spec 061 has an example. Names are placeholders (ADR-0002). Lines are generated, not random:
// the same call gives the same lines.
import type { LogLevel } from "@infra-plane/core";
import { createFakeLogStore, type FakeLogSeed, type FakeLogStore } from "./store.js";

const DAY = 86_400;

interface Source {
  readonly labels: Readonly<Record<string, string>>;
}

const container = (host: string, project: string, name: string): Source => ({
  labels: { host, container_name: name, compose_project: project },
});
const vm = (name: string): Source => ({ labels: { host: name } });

const SHOP_WEB = container("docker-example-01", "shop", "shop-web-1");
const SHOP_WORKER = container("docker-example-01", "shop", "shop-worker-1");
const SHOP_CACHE = container("docker-example-01", "shop", "shop-cache-1");
const PROXY_EDGE = container("docker-example-01", "proxy", "proxy-edge-1");
const METRICS_PROM = container("docker-example-02", "metrics", "metrics-prom-1");
const DEMO_WEB = vm("demo-web");
const DEMO_DB = vm("demo-db");

const hex = (n: number, len: number): string => {
  let x = (n * 2_654_435_761 + 12_345) >>> 0;
  let out = "";
  while (out.length < len) {
    x = (Math.imul(x, 1_103_515_245) + 12_345) >>> 0;
    out += x.toString(16).padStart(8, "0");
  }
  return out.slice(0, len);
};
const uuid = (n: number): string =>
  `${hex(n, 8)}-${hex(n + 1, 4)}-${hex(n + 2, 4)}-${hex(n + 3, 4)}-${hex(n + 4, 12)}`;

interface Pattern {
  readonly source: Source;
  readonly level: LogLevel | null;
  /** Lines per day: the day before yesterday's end to the start of today is "yesterday". */
  readonly yesterday: number;
  readonly today: number;
  /** Lines of today fall within this many hours of now (a pattern that started recently). */
  readonly todayHours?: number;
  readonly text: (i: number) => string;
}

const PATTERNS: readonly Pattern[] = [
  {
    source: SHOP_WEB,
    level: "info",
    yesterday: 120,
    today: 130,
    text: (i) => `GET /items/${1000 + ((i * 37) % 900)} 200 in ${8 + ((i * 7) % 40)}ms`,
  },
  {
    source: SHOP_WEB,
    level: "error",
    yesterday: 18,
    today: 22,
    text: (i) => `error: payment gateway timeout after ${3000 + ((i * 13) % 200)}ms`,
  },
  // New today: absent from the 24 hours before.
  {
    source: SHOP_WEB,
    level: "error",
    yesterday: 0,
    today: 40,
    todayHours: 6,
    text: (i) => `connection refused to 10.0.0.${1 + (i % 9)}:5432`,
  },
  {
    source: SHOP_WORKER,
    level: "info",
    yesterday: 60,
    today: 64,
    text: (i) => `job ${uuid(i)} finished in ${1 + (i % 9)}s`,
  },
  // Rising: 5 yesterday, 80 today (x16).
  {
    source: SHOP_WORKER,
    level: "warn",
    yesterday: 5,
    today: 80,
    text: (i) => `slow query took ${700 + ((i * 31) % 900)} ms`,
  },
  {
    source: SHOP_CACHE,
    level: "warn",
    yesterday: 12,
    today: 11,
    text: (i) => `cache miss ratio high: ${40 + (i % 20)} percent`,
  },
  {
    source: SHOP_CACHE,
    level: "info",
    yesterday: 24,
    today: 24,
    text: (i) => `saved ${100 + i} keys to disk`,
  },
  {
    source: PROXY_EDGE,
    level: "info",
    yesterday: 140,
    today: 150,
    text: (i) => `10.1.${i % 8}.${1 + (i % 200)} "GET /health HTTP/1.1" 200`,
  },
  {
    source: PROXY_EDGE,
    level: "error",
    yesterday: 4,
    today: 3,
    text: (i) => `error: upstream timed out (110) while reading response header, request ${i + 1}`,
  },
  {
    source: METRICS_PROM,
    level: "info",
    yesterday: 48,
    today: 48,
    text: (i) => `compaction of ${2 + (i % 3)} blocks completed`,
  },
  {
    source: DEMO_WEB,
    level: "info",
    yesterday: 30,
    today: 32,
    text: (i) => `sshd session ${i + 1} opened for user demo`,
  },
  {
    source: DEMO_WEB,
    level: "warn",
    yesterday: 6,
    today: 5,
    text: (i) => `disk usage at ${88 + (i % 4)} percent on /var`,
  },
  {
    source: DEMO_DB,
    level: "info",
    yesterday: 36,
    today: 38,
    text: (i) => `checkpoint ${i + 1} complete, ${4 + (i % 5)} buffers written`,
  },
  {
    source: DEMO_DB,
    level: "error",
    yesterday: 2,
    today: 2,
    text: (i) => `error: deadlock detected on relation ${16_000 + i}`,
  },
];

const seedsOf = (p: Pattern): FakeLogSeed[] => {
  const out: FakeLogSeed[] = [];
  const spread = (count: number, from: number, to: number, offset: number): void => {
    for (let i = 0; i < count; i++) {
      const age = from + ((i + 0.5) / count) * (to - from);
      out.push({
        ageSec: Math.round(age),
        labels: p.source.labels,
        level: p.level,
        text: p.text(offset + i),
      });
    }
  };
  spread(p.yesterday, DAY + 60, 2 * DAY - 60, 0);
  spread(p.today, 60, Math.min(DAY - 60, (p.todayHours ?? 24) * 3600), p.yesterday);
  return out;
};

export const createDemoLogs = (opts: { clock?: () => Date } = {}): FakeLogStore =>
  createFakeLogStore({
    name: "demo-logs",
    kind: "fake",
    retentionDays: 30,
    lines: PATTERNS.flatMap(seedsOf),
    ...(opts.clock ? { clock: opts.clock } : {}),
  });
