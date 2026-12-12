// Host hygiene wiring (spec 048): builds the HostFactsPort named by the configuration, the hygiene
// service over it and the stored facts, and the `hygiene.collect` job kind. The core sees only
// HostFactsPort. Unset configuration builds nothing: the feature is absent (the routes answer empty
// and `configured: false`, the operations are left out, no job kind is offered). Private keys are
// read from the variable each target names (the key itself, or the path of a file holding it),
// once, here; they are never logged or put in an error, and an unset variable refuses start-up by
// its name only (config.ts).
import {
  createHygieneCollectJob,
  createHygieneService,
  type HostFactsPort,
  type HygieneService,
  type InventoryService,
  type JobKind,
  type RecordStorePort,
} from "@infra-plane/core";
import { createDemoHostFacts } from "@infra-plane/host-fake";
import { createSshHostFacts, resolveIdentity, type SshTargetConfig } from "@infra-plane/host-ssh";
import type { Config, Env } from "./config.js";

export interface BuiltHygiene {
  readonly port: HostFactsPort;
  readonly service: HygieneService;
  /** Registered into the scheduler's job registry; absent everywhere else. */
  readonly job: JobKind;
}

export interface HygieneWiringOptions {
  readonly clock: () => Date;
  readonly store: RecordStorePort;
  readonly inventory: Pick<InventoryService, "snapshot">;
  /** Where each target's key variable is read from. Default: process.env. */
  readonly env?: Env;
  /** A port to use in place of the configured one (tests). */
  readonly port?: HostFactsPort;
}

/** The hygiene service and job for the configuration, or null when hygiene is not configured. */
export const buildHygiene = (
  config: Config,
  options: HygieneWiringOptions,
): BuiltHygiene | null => {
  const hc = config.hygiene;
  if (hc === null && !options.port) return null;
  const env = options.env ?? process.env;
  let port: HostFactsPort;
  if (options.port) {
    port = options.port;
  } else if (hc?.source === "fake") {
    port = createDemoHostFacts({ clock: options.clock });
  } else if (hc?.source === "file") {
    const targets: SshTargetConfig[] = hc.targets.map((t) => {
      const value = env[t.identityEnv];
      if (value === undefined || value === "") {
        throw new Error(`hygiene credential variable ${t.identityEnv} is not set`);
      }
      return {
        entity: t.entity,
        address: t.address,
        port: t.port,
        user: t.user,
        privateKey: resolveIdentity(value),
        knownHostsPath: t.knownHostsPath,
        sudo: t.sudo,
      };
    });
    port = createSshHostFacts({ targets, clock: options.clock });
  } else {
    return null;
  }
  const service = createHygieneService({
    store: options.store,
    port,
    inventory: options.inventory,
    clock: options.clock,
  });
  const job = createHygieneCollectJob({
    port,
    store: options.store,
    inventory: options.inventory,
    clock: options.clock,
  });
  return { port, service, job };
};
