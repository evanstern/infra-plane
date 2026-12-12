// Host ports wiring (spec 048, spec 063): the HostFactsPort and the HostActionsPort the
// configuration names, built once so the hygiene service, the collect job and the write gate share
// one pair. For the demo (IP_HYGIENE=fake) the two are the fake adapters over the same fake hosts, so
// a patch changes what the next collection reports. For a hosts file, the facts port reads as the
// read-only account and the actions port logs in as each target's patch account, only for targets
// whose entry has `patch`. Private keys are read from the variable each account names (the key
// itself, or the path of a file holding it), once, here; they are never logged or put in an error,
// and an unset variable refuses start-up by its name only (config.ts).
import type { HostActionsPort, HostFactsPort } from "@infra-plane/core";
import { createDemoHostActions, createDemoHostFacts } from "@infra-plane/host-fake";
import {
  createSshHostActions,
  createSshHostFacts,
  resolveIdentity,
  type SshPatchTargetConfig,
  type SshTargetConfig,
} from "@infra-plane/host-ssh";
import type { Config, Env } from "./config.js";

export interface BuiltHostPorts {
  readonly facts: HostFactsPort;
  readonly actions: HostActionsPort;
}

export interface HostPortsOptions {
  readonly clock: () => Date;
  /** Where each account's key variable is read from. Default: process.env. */
  readonly env?: Env;
}

const identityOf = (env: Env, name: string, what: string): string => {
  const value = env[name];
  if (value === undefined || value === "") {
    throw new Error(`${what} credential variable ${name} is not set`);
  }
  return resolveIdentity(value);
};

/** The host ports for the configuration, or null when hygiene is not configured. */
export const buildHostPorts = (
  config: Config,
  options: HostPortsOptions,
): BuiltHostPorts | null => {
  const hc = config.hygiene;
  if (hc === null) return null;
  if (hc.source === "fake") {
    const facts = createDemoHostFacts({ clock: options.clock });
    return { facts, actions: createDemoHostActions({ facts, clock: options.clock }) };
  }
  const env = options.env ?? process.env;
  const readers: SshTargetConfig[] = hc.targets.map((t) => ({
    entity: t.entity,
    address: t.address,
    port: t.port,
    user: t.user,
    privateKey: identityOf(env, t.identityEnv, "hygiene"),
    knownHostsPath: t.knownHostsPath,
    sudo: t.sudo,
  }));
  const patchers: SshPatchTargetConfig[] = hc.targets.flatMap((t) =>
    t.patch
      ? [
          {
            entity: t.entity,
            address: t.address,
            port: t.port,
            user: t.patch.user,
            privateKey: identityOf(env, t.patch.identityEnv, "patch"),
            knownHostsPath: t.knownHostsPath,
          },
        ]
      : [],
  );
  return {
    facts: createSshHostFacts({ targets: readers, clock: options.clock }),
    actions: createSshHostActions({ targets: patchers, clock: options.clock }),
  };
};
