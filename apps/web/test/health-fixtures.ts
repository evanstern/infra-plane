// Fixtures for the Health report and tab tests (spec 045): built to the contract types.
import type {
  EntityHealthView,
  FindingView,
  HealthCheckView,
  HealthReportView,
  MetricsSampleView,
} from "@infra-plane/contracts";

export const NOW_MS = Date.parse("2026-12-11T12:00:00Z");

export const check = (over: Partial<HealthCheckView> = {}): HealthCheckView => ({
  id: "demo-checks:shop",
  source: "demo-checks",
  name: "shop",
  group: "docker-example-01",
  entity: "stack:docker-example-01/shop",
  kind: "http",
  intervalSec: 60,
  state: "up",
  since: "2026-12-11T10:00:00Z",
  last: { at: "2026-12-11T11:59:00Z", success: true, durationMs: 42, message: null },
  history: [{ at: "2026-12-11T11:59:00Z", success: true }],
  ...over,
});

export const DOWN = check({
  id: "demo-checks:cache",
  name: "cache",
  entity: "stack:docker-example-01/cache",
  kind: "tcp",
  state: "down",
  since: "2026-12-11T11:30:00Z",
  last: {
    at: "2026-12-11T11:59:00Z",
    success: false,
    durationMs: null,
    message: "connection refused",
  },
});
export const FLAPPING = check({
  id: "demo-checks:metrics",
  name: "metrics",
  entity: "host:docker-example-02",
  state: "flapping",
  since: "2026-12-11T11:00:00Z",
});
export const SILENT = check({
  id: "demo-checks:scratch",
  name: "scratch",
  entity: "stack:docker-example-01/scratch",
  state: "silent",
  since: "2026-12-11T11:15:00Z",
});
export const UP_VM = check({
  id: "demo-checks:web_ssh",
  name: "ssh",
  group: "demo-web",
  entity: "vm:9001",
  kind: "tcp",
});
export const ORPHAN = check({
  id: "demo-checks:orphan",
  name: "orphan",
  group: "nowhere-example",
  entity: null,
});

export const finding = (over: Partial<FindingView> = {}): FindingView => ({
  id: "silent:demo-checks:scratch",
  kind: "silent",
  severity: "warning",
  entity: "stack:docker-example-01/scratch",
  checkId: "demo-checks:scratch",
  reason: "No result since 11:15.",
  ...over,
});
export const DISK = finding({
  id: "disk-pressure:demo-metrics:demo-web",
  kind: "disk-pressure",
  severity: "critical",
  entity: "vm:9001",
  checkId: null,
  reason: "Disk use is 91% on demo-web.",
});
export const UNCAPPED = finding({
  id: "logs-uncapped:docker-example-01/web",
  kind: "logs-uncapped",
  entity: "stack:docker-example-01/shop",
  checkId: null,
  reason: "Workload web has no log size cap.",
});

export const sample = (over: Partial<MetricsSampleView> = {}): MetricsSampleView => ({
  entity: "vm:9001",
  name: "demo-web",
  status: "up",
  cpuPct: 5.1,
  memPct: 33,
  diskPct: 91.2,
  at: "2026-12-11T11:59:00Z",
  source: "demo-metrics",
  ...over,
});

export const report = (over: Partial<HealthReportView> = {}): HealthReportView => ({
  checks: [DOWN, FLAPPING, SILENT, UP_VM, ORPHAN],
  findings: [DISK, finding()],
  metrics: [sample()],
  sources: [
    {
      name: "demo-checks",
      kind: "fake",
      reachable: true,
      readAt: "2026-12-11T11:59:30Z",
      error: null,
    },
    {
      name: "demo-metrics",
      kind: "fake",
      reachable: true,
      readAt: "2026-12-11T11:59:30Z",
      error: null,
    },
  ],
  ...over,
});

export const entityView = (over: Partial<EntityHealthView> = {}): EntityHealthView => ({
  checks: [UP_VM],
  findings: [DISK],
  metrics: [sample()],
  sources: report().sources,
  worst: "up",
  ...over,
});

export const EMPTY_REPORT: HealthReportView = {
  checks: [],
  findings: [],
  metrics: [],
  sources: [],
};
