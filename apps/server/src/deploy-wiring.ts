// Deploy wiring (spec 058): builds the runners named by the configuration, the deploy service over
// the record store and the options of the gate's `stack` family. The core sees only
// DeployRunnerPort. Unset configuration builds nothing and the feature is absent everywhere (the
// route answers an empty list, list_deploys is left out of every tool set, stack plans are refused
// as unsupported). A runner's settings are checked when it is built, so a bad one stops start-up
// naming the key and docs/deploy-runners.md. No secret is read here: a token or key is named by an
// environment variable or a file the runner reads itself, and its value is redacted from output.
import {
  type CatalogService,
  createDeployRunners,
  createDeployService,
  type DeployRunnerPort,
  type DeployRunners,
  type DeployService,
  type DesiredStatePort,
  type RecordStorePort,
  type StackGateOptions,
} from "@infra-plane/core";
import {
  createAnsibleRunner,
  createComposeRunner,
  createScriptRunner,
  type ExecCommon,
} from "@infra-plane/deploy-exec";
import { createDemoDeployRunner, createFakeDeployRunner } from "@infra-plane/deploy-fake";
import { DEMO_PROXY_REVISIONS, DEMO_SHOP_REVISIONS } from "@infra-plane/desired-fake";
import type { Config, DeployRunnerSettings, Env } from "./config.js";
import { buildDesiredPorts } from "./drift-wiring.js";

export interface DeployWiringOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  /**
   * The catalog, as a function because it is built after the gate. A catalog source holds no files,
   * so a stack plan never reads one; the default reaches nothing.
   */
  readonly catalog?: () => CatalogService | undefined;
  /** The desired-state ports; default built from the configuration. */
  readonly desired?: readonly DesiredStatePort[];
  /** Where the allowlisted variables are read from. Default: process.env. */
  readonly env?: Env;
}

export interface DeployWiring {
  readonly service: DeployService;
  readonly runners: DeployRunners;
  /** The options of the gate's `stack` family. */
  readonly stack: StackGateOptions;
}

/** The demo stacks and the runner that serves each (quickstart): the proxy's runner always fails. */
export const DEMO_DEPLOY_STACKS = {
  working: "*/shop",
  failing: "*/proxy",
} as const;

const exec = (e: DeployRunnerSettings, options: DeployWiringOptions): ExecCommon => ({
  id: e.id,
  ...(e.env !== undefined ? { env: e.env } : {}),
  ...(e.tokenEnv !== undefined ? { tokenEnv: e.tokenEnv } : {}),
  ...(e.redact !== undefined ? { redact: e.redact } : {}),
  ...(e.deadlineSec !== undefined ? { deadlineSec: e.deadlineSec } : {}),
  ...(e.cwd !== undefined ? { cwd: e.cwd } : {}),
  ...(options.env !== undefined ? { envSource: options.env } : {}),
});

/** Builds one runner from its settings; throws PortError Invalid naming the key and the doc. */
export const buildRunner = (
  e: DeployRunnerSettings,
  options: DeployWiringOptions,
): DeployRunnerPort => {
  const common = exec(e, options);
  const key = e.keyFile !== undefined ? { keyFile: e.keyFile } : {};
  const command = e.command !== undefined ? { command: e.command } : {};
  const args = e.args !== undefined ? { args: e.args } : {};
  if (e.kind === "ansible") {
    return createAnsibleRunner({
      ...common,
      ...command,
      ...args,
      ...key,
      playbook: e.playbook ?? "",
      ...(e.inventory !== undefined ? { inventory: e.inventory } : {}),
      ...(e.extraVars !== undefined ? { extraVars: e.extraVars } : {}),
      ...(e.stdoutCallback !== undefined ? { stdoutCallback: e.stdoutCallback } : {}),
      ...(e.previews !== undefined ? { previews: e.previews } : {}),
    });
  }
  if (e.kind === "compose") {
    return createComposeRunner({
      ...common,
      ...command,
      ...key,
      directory: e.directory ?? "",
      ...(e.transport !== undefined ? { transport: e.transport } : {}),
      ...(e.deployArgs !== undefined ? { deployArgs: e.deployArgs } : {}),
    });
  }
  if (e.kind === "script") {
    return createScriptRunner({
      ...common,
      ...key,
      command: e.command ?? [],
      ...args,
      ...(e.dryRunArgs !== undefined ? { dryRunArgs: e.dryRunArgs } : {}),
    });
  }
  return createFakeDeployRunner({ id: e.id });
};

/** The deploy wiring for the configuration, or null when no deploy runner is configured. */
export const buildDeployWiring = (
  config: Config,
  options: DeployWiringOptions,
): DeployWiring | null => {
  const dc = config.deploy;
  if (dc === null) return null;
  const desired =
    options.desired ?? buildDesiredPorts(config, { catalog: options.catalog ?? (() => undefined) });
  const runners = createDeployRunners(
    dc.source === "fake"
      ? [
          { runner: createDemoDeployRunner(), stacks: [DEMO_DEPLOY_STACKS.working] },
          {
            runner: createDemoDeployRunner({ id: "demo-failing-runner", failing: true }),
            stacks: [DEMO_DEPLOY_STACKS.failing],
          },
        ]
      : dc.runners.map((e) => ({ runner: buildRunner(e, options), stacks: e.stacks })),
  );
  const service = createDeployService({
    store: options.store,
    clock: options.clock,
    runners,
    desired,
  });
  return { service, runners, stack: { runners, desired, journal: service } };
};

/** The earlier deploys the demo starts with, so the first deploy has a revision to come from. */
const DEMO_SEEDS = [
  { stack: "shop", revision: DEMO_SHOP_REVISIONS.first, runnerId: "demo-runner" },
  { stack: "proxy", revision: DEMO_PROXY_REVISIONS.first, runnerId: "demo-failing-runner" },
] as const;

/**
 * Demo only (`IP_DEPLOY=fake`): records one finished deploy of the first revision of each demo
 * stack, when the stack has no deploy yet, so the demo's first deploy shows a revision pair and
 * the deploy history has an earlier entry to roll back to. Writes records only; no runner runs.
 */
export const seedDemoDeploys = async (
  config: Config,
  service: DeployService,
  clock: () => Date,
): Promise<void> => {
  if (config.deploy?.source !== "fake") return;
  const host = "docker-example-01";
  for (const seed of DEMO_SEEDS) {
    if ((await service.history(host, seed.stack)).length > 0) continue;
    const startedAt = new Date(clock().getTime() - 2 * 86_400_000);
    const finishedAt = new Date(startedAt.getTime() + 30_000);
    const rec = await service.begin({
      host,
      stack: seed.stack,
      revision: seed.revision,
      previousRevision: null,
      runnerId: seed.runnerId,
      kind: "deploy",
      planId: `urn:infra-plane:plan:demo-seed-${seed.stack}`,
      actor: "Demo seed",
      startedAt: startedAt.toISOString(),
    });
    await service.finish(rec.id, {
      outcome: "succeeded",
      finishedAt: finishedAt.toISOString(),
      eventCount: 0,
      lastEvents: [],
      message: `deployed ${seed.stack} at ${seed.revision}`,
    });
  }
};
