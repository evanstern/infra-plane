// Fixtures for the Drift report, the stack's declared-vs-running section and the service's
// disagreements (spec 056): built to the contract types, placeholders only.
import type {
  DriftFinding,
  DriftReport,
  DriftSourceStatus,
  FactDisagreement,
  StackDrift,
} from "@infra-plane/contracts";

export const READ_AT = "2026-12-12T10:00:00Z";

export const finding = (over: Partial<DriftFinding> = {}): DriftFinding => ({
  kind: "image-differs",
  unit: "web",
  declared: "registry.example.internal/web:1.4",
  actual: "registry.example.internal/web:1.5",
  sourceId: "repo",
  ...over,
});

export const IMAGE_DRIFT: StackDrift = {
  host: "docker-example-01",
  stack: "demo-shop",
  declared: "in-sync",
  onHost: null,
  running: "drifted",
  findings: [finding()],
  units: [
    {
      unit: "web",
      declared: "registry.example.internal/web:1.4",
      onHost: null,
      running: "registry.example.internal/web:1.5",
    },
    { unit: "db", declared: "db:16", onHost: null, running: "db:16" },
  ],
};

export const UNDECLARED: StackDrift = {
  host: "docker-example-01",
  stack: "scratch",
  declared: "missing",
  onHost: null,
  running: "drifted",
  findings: [finding({ kind: "undeclared", unit: null, declared: null, actual: null })],
  units: [{ unit: "tool", declared: null, onHost: null, running: "tool:2" }],
};

export const IN_SYNC: StackDrift = {
  host: "docker-example-01",
  stack: "demo-blog",
  declared: "in-sync",
  onHost: null,
  running: "in-sync",
  findings: [],
  units: [{ unit: "app", declared: "app:3", onHost: null, running: "app:3" }],
};

export const UNKNOWN: StackDrift = {
  host: "docker-example-01",
  stack: "demo-wiki",
  declared: "unknown",
  onHost: null,
  running: "unknown",
  findings: [],
  units: [],
};

export const SOURCE: DriftSourceStatus = {
  id: "repo",
  adapter: "iac-dir",
  role: "declared",
  ok: true,
  error: null,
  readAt: READ_AT,
};

export const BAD_SOURCE: DriftSourceStatus = {
  id: "broken",
  adapter: "iac-dir",
  role: "declared",
  ok: false,
  error: "services/docker-example-01/demo-wiki/compose.yaml line 4: bad indentation",
  readAt: READ_AT,
};

export const driftReport = (over: Partial<DriftReport> = {}): DriftReport => ({
  stacks: [IMAGE_DRIFT, UNDECLARED, UNKNOWN, IN_SYNC],
  sources: [SOURCE],
  readAt: READ_AT,
  ...over,
});

export const EMPTY_DRIFT: DriftReport = { stacks: [], sources: [], readAt: READ_AT };

export const DISAGREEMENTS: FactDisagreement[] = [
  {
    service: "shop",
    fact: "placement",
    stated: "stack docker-example-01/demo-shop",
    live: "not running",
  },
  {
    service: "shop",
    fact: "image",
    stated: "web: registry.example.internal/web:1.4",
    live: "registry.example.internal/web:1.5",
  },
];
