// In-test check and metrics sources: mutable data, scriptable failures. Core tests cannot import
// an adapter package, so the health service and its operations run against these.

import type { CheckResult, CheckSourcePort, SourceCheck } from "../../src/ports/check-source.js";
import { PortError, type PortErrorCode } from "../../src/ports/errors.js";
import type {
  ContainerSample,
  HostSample,
  MetricsSourcePort,
} from "../../src/ports/metrics-source.js";

export interface StubCheckSource extends CheckSourcePort {
  checks: SourceCheck[];
  failWith: PortErrorCode | null;
  reads: number;
}

export const createStubCheckSource = (
  name: string,
  checks: SourceCheck[] = [],
): StubCheckSource => {
  const s: StubCheckSource = {
    name,
    kind: "stub",
    checks,
    failWith: null,
    reads: 0,
    capabilities: () => ({ conditions: true, interval: true, history: true }),
    listChecks: async () => {
      s.reads += 1;
      if (s.failWith) throw new PortError(s.failWith, "stub failure token=abc123");
      return s.checks.map((c) => ({ ...c }));
    },
  };
  return s;
};

export interface StubMetricsSource extends MetricsSourcePort {
  hosts: HostSample[];
  failWith: PortErrorCode | null;
}

export const createStubMetricsSource = (
  name: string,
  hosts: HostSample[] = [],
): StubMetricsSource => {
  const s: StubMetricsSource = {
    name,
    kind: "stub",
    hosts,
    failWith: null,
    capabilities: () => ({ containers: false }),
    listHosts: async () => {
      if (s.failWith) throw new PortError(s.failWith, "stub failure password=hunter2");
      return s.hosts.map((h) => ({ ...h }));
    },
    listContainers: async (): Promise<ContainerSample[]> => {
      throw new PortError("Unsupported", "stub has no containers");
    },
  };
  return s;
};

/** Results newest first, one char each (`+` success, `-` failure), `intervalSec` apart. */
export const resultsOf = (
  now: Date,
  pattern: string,
  opts: { intervalSec?: number; ageMs?: number } = {},
): CheckResult[] =>
  [...pattern].map((ch, i) => ({
    at: new Date(now.getTime() - (opts.ageMs ?? 10_000) - i * (opts.intervalSec ?? 60) * 1000),
    success: ch === "+",
    durationMs: 5,
    failedConditions: ch === "+" ? [] : ["[STATUS] == 200"],
    error: null,
  }));

export const sourceCheck = (
  now: Date,
  id: string,
  group: string | null,
  name: string,
  pattern: string,
  over: Partial<SourceCheck> = {},
): SourceCheck => ({
  id,
  group,
  name,
  kind: "http",
  intervalSec: 60,
  results: resultsOf(now, pattern),
  ...over,
});
