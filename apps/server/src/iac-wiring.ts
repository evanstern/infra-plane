// IaC and drift-check wiring (spec 073): builds the IaC runners named by the configuration, the
// drift-check service over the desired-state, deploy and IaC ports, the opt-in reconciler and the
// `drift.check` job kind. The core sees only IacRunnerPort. Unset configuration builds no runner;
// the service still exists when a desired-state source is configured (stack and config drift).
// Neither runner is started here and no tool is run until a check runs. No secret is read: a
// workspace's credentials are named by environment variables its tool reads, and their values are
// redacted from output.
import {
  createDriftCheckJob,
  createDriftCheckService,
  createReconciler,
  createReconcileSettingStore,
  type DeployRunners,
  type DeployService,
  type DriftCheckService,
  type DriftService,
  type Gate,
  type IacRunnerPort,
  type JobKind,
  type Reconciler,
  type RecordStorePort,
} from "@infra-plane/core";
import { createDemoIacRunner, createFakeIacRunner } from "@infra-plane/iac-fake";
import { createTerraformRunner } from "@infra-plane/iac-terraform";
import type { Config, Env } from "./config.js";

export interface IacWiringOptions {
  /** Where the allowlisted variables are read from. Default: process.env. */
  readonly env?: Env;
}

/** The IaC runners for the configuration; empty when none is configured. */
export const buildIacRunners = (
  config: Config,
  options: IacWiringOptions = {},
): IacRunnerPort[] => {
  const ic = config.iac;
  if (ic === null) return [];
  if (ic.source === "fake") return [createDemoIacRunner()];
  const runners: IacRunnerPort[] = [];
  const terraform = ic.workspaces.filter((w) => w.adapter === "terraform");
  if (terraform.length > 0) {
    runners.push(
      createTerraformRunner({
        id: "terraform",
        workspaces: terraform.map((w) => ({
          id: w.id,
          root: w.root ?? "",
          ...(w.binary !== undefined ? { binary: w.binary } : {}),
          ...(w.varFiles !== undefined ? { varFiles: w.varFiles } : {}),
          ...(w.env !== undefined ? { env: w.env } : {}),
          ...(w.timeoutSec !== undefined ? { timeoutSec: w.timeoutSec } : {}),
          ...(w.applyTimeoutSec !== undefined ? { applyTimeoutSec: w.applyTimeoutSec } : {}),
          ...(w.copyExclude !== undefined ? { copyExclude: w.copyExclude } : {}),
        })),
        ...(ic.terraform.apply ? { apply: true } : {}),
        ...(ic.terraform.planTtlSec !== undefined ? { planTtlSec: ic.terraform.planTtlSec } : {}),
        ...(ic.terraform.planDir !== undefined ? { planDir: ic.terraform.planDir } : {}),
        ...(options.env !== undefined ? { envSource: options.env } : {}),
      }),
    );
  }
  const fake = ic.workspaces.filter((w) => w.adapter === "fake");
  if (fake.length > 0) {
    runners.push(createFakeIacRunner({ id: "fake", workspaces: fake.map((w) => ({ id: w.id })) }));
  }
  return runners;
};

export interface DriftChecksWiringOptions extends IacWiringOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  /** The spec 056 drift service; absent when no desired-state source is configured. */
  readonly drift?: DriftService;
  /** The deploy records (spec 058), for the last deployed revision and a deploy in progress. */
  readonly deploys?: DeployService;
  /** The deploy runners, for each stack's check mode. */
  readonly deployRunners?: DeployRunners;
  /** The gate reconcile proposes its plans through. */
  readonly gate: Pick<Gate, "planChange" | "listPlans">;
  /** Runners built elsewhere (spec 076: provisioning shares them); omitted: built here. */
  readonly runners?: readonly IacRunnerPort[];
}

export interface DriftChecksWiring {
  readonly service: DriftCheckService;
  readonly reconciler: Reconciler;
  /** The `drift.check` job kind the scheduler offers. */
  readonly job: JobKind;
}

/** The drift-check wiring, or null when neither a desired-state source nor an IaC workspace is configured. */
export const buildDriftChecks = (
  config: Config,
  options: DriftChecksWiringOptions,
): DriftChecksWiring | null => {
  const iac = options.runners ?? buildIacRunners(config, options);
  if (!options.drift && iac.length === 0) return null;
  const reconciler = createReconciler({
    gate: options.gate,
    settings: createReconcileSettingStore(options.store),
    config: config.iac?.source === "file" ? config.iac.reconcile : [],
    clock: options.clock,
  });
  const service = createDriftCheckService({
    store: options.store,
    clock: options.clock,
    ...(options.drift ? { drift: options.drift } : {}),
    ...(options.deployRunners ? { runners: options.deployRunners } : {}),
    ...(options.deploys ? { journal: options.deploys } : {}),
    iac,
    reconcile: reconciler.hook,
  });
  return { service, reconciler, job: createDriftCheckJob(service) };
};
