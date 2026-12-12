// Health wiring (spec 045, T013): builds the adapters named by the configuration and the health
// service over them, joined with the runtime inventory and the hypervisor's VMs. The core sees only
// the check and metrics ports. The service exists when a health source or a runtime host is
// configured (D16); otherwise the feature is absent. Credentials are read from the environment
// variable each source names, once, here; they are never logged or put in an error, and a variable
// that is unset refuses by its name only.
import type { HealthSourceConfig } from "@infra-plane/contracts";
import {
  type CheckSourceConfig,
  createHealthService,
  type HealthService,
  type HealthThresholds,
  type HousekeepingService,
  type MetricsSourceConfig,
  type MetricsSourcePort,
  type PlacementRules,
  type RuntimeInventoryService,
  type StorageService,
  type Vm,
} from "@infra-plane/core";
import {
  createDemoHealth,
  type FakeCheckSource,
  type FakeMetricsSource,
} from "@infra-plane/health-fake";
import { createGatusCheckSource } from "@infra-plane/health-gatus";
import { createBeszelMetricsSource } from "@infra-plane/metrics-beszel";
import type { Config, Env } from "./config.js";

export interface BuiltHealth {
  readonly service: HealthService;
  /** The fake sources among the configured ones, for the demo control port. */
  readonly fakes: {
    readonly checks: readonly FakeCheckSource[];
    readonly metrics: readonly FakeMetricsSource[];
  };
}

export interface HealthWiringOptions {
  readonly clock: () => Date;
  /** The runtime inventory, for container health and placement. Absent when none is configured. */
  readonly runtime?: RuntimeInventoryService;
  /** The hypervisor's VMs, for placing checks and hosts by VM name. */
  readonly vms?: { snapshot(): { readonly vms: readonly Vm[] } };
  /** The storage service (spec 060); its `storage` check source joins the report. */
  readonly storage?: StorageService;
  /** The host housekeeping service (spec 110); its `housekeeping` check source joins the report. */
  readonly housekeeping?: HousekeepingService;
  /** Where each source's credential variables are read from. Default: process.env. */
  readonly env?: Env;
  /**
   * One more check source, built after the metrics sources so it can read them (the detector
   * service, spec 059). Its presence builds the service even with no source and no runtime.
   */
  readonly extraCheckSource?: (metrics: readonly MetricsSourcePort[]) => CheckSourceConfig | null;
}

const secretOf = (env: Env, name: string | undefined): string | undefined => {
  if (name === undefined) return undefined;
  const v = env[name];
  if (v === undefined || v === "")
    throw new Error(`health source credential variable ${name} is not set`);
  return v;
};

const definedOnly = (t: NonNullable<HealthSourceConfig["thresholds"]>): Partial<HealthThresholds> =>
  Object.fromEntries(Object.entries(t).filter(([, v]) => v !== undefined));

const optionsOf = (s: HealthSourceConfig) => ({
  ...(s.placement
    ? {
        placement: {
          group: s.placement.group,
          name: s.placement.name,
          ...(s.overrides ? { overrides: s.overrides } : {}),
        } satisfies PlacementRules,
      }
    : s.overrides
      ? {
          placement: {
            group: "host",
            name: "stack",
            overrides: s.overrides,
          } satisfies PlacementRules,
        }
      : {}),
  ...(s.thresholds ? { thresholds: definedOnly(s.thresholds) } : {}),
});

/** The health service for the configuration, or null when no source and no runtime is configured. */
export const buildHealth = (config: Config, options: HealthWiringOptions): BuiltHealth | null => {
  const hc = config.health;
  if (
    hc === null &&
    !options.runtime &&
    !options.storage &&
    !options.housekeeping &&
    !options.extraCheckSource
  ) {
    return null;
  }
  const env = options.env ?? process.env;
  const checkSources: CheckSourceConfig[] = [];
  const metricsSources: MetricsSourceConfig[] = [];
  const fakeChecks: FakeCheckSource[] = [];
  const fakeMetrics: FakeMetricsSource[] = [];
  if (hc?.source === "fake") {
    // Demo only: fake sources placed on the fake VMs and the fake runtime hosts' stacks.
    const demo = createDemoHealth({ clock: options.clock });
    checkSources.push({ port: demo.checks });
    metricsSources.push({ port: demo.metrics });
    fakeChecks.push(demo.checks);
    fakeMetrics.push(demo.metrics);
  } else if (hc?.source === "file") {
    for (const s of hc.sources) {
      const url = s.url as string;
      if (s.kind === "gatus") {
        const token = secretOf(env, s.tokenEnv);
        const username = secretOf(env, s.usernameEnv);
        const password = secretOf(env, s.passwordEnv);
        checkSources.push({
          port: createGatusCheckSource({
            name: s.name,
            baseUrl: url,
            ...(token ? { token } : {}),
            ...(username !== undefined && password !== undefined ? { username, password } : {}),
          }),
          ...optionsOf(s),
        });
      } else if (s.kind === "beszel") {
        const identity = secretOf(env, s.identityEnv) as string;
        const password = secretOf(env, s.passwordEnv) as string;
        metricsSources.push({
          port: createBeszelMetricsSource({ name: s.name, baseUrl: url, identity, password }),
          ...optionsOf(s),
        });
      }
    }
  }
  if (options.storage) checkSources.push({ port: options.storage.checkSource() });
  // A degraded or down housekeeping state is a failing result; one is enough to show it (spec 110).
  if (options.housekeeping) {
    checkSources.push({
      port: options.housekeeping.checkSource(),
      thresholds: { downAfter: 1 },
    });
  }
  const extra = options.extraCheckSource?.(metricsSources.map((m) => m.port)) ?? null;
  if (extra) checkSources.push(extra);
  const service = createHealthService(
    { checkSources, metricsSources },
    {
      clock: options.clock,
      ...(options.runtime ? { runtime: options.runtime } : {}),
      ...(options.vms ? { vms: options.vms } : {}),
      intervalMs: (hc?.pollSeconds ?? 60) * 1000,
    },
  );
  return { service, fakes: { checks: fakeChecks, metrics: fakeMetrics } };
};
