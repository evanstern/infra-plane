// Host ports wiring (spec 048, spec 063): the HostFactsPort and the HostActionsPort the
// configuration names, built once so the hygiene service, the collect job and the write gate share
// one pair. For the demo (IP_HYGIENE=fake) the two are the fake adapters over the same fake hosts, so
// a patch changes what the next collection reports. For a hosts file, the facts port reads as the
// read-only account and the actions port logs in as each target's patch account, only for targets
// whose entry has `patch`. Spec 064: both SSH ports read their targets through the host access
// service, which layers the app's records over the hosts file, so a change applies on the next
// collection or patch with no restart. Private keys are read from the variable each account names
// (the key itself, or the path of a file holding it) at the moment of use; they are never logged
// or put in an error. A hosts-file host with an unset variable still refuses start-up by its name
// (config.ts); an app host with one is "key not available" and stops nothing else.
import {
  createHostAccessService,
  createReadOnlyHostAccess,
  type EffectiveHostAccess,
  type HostAccessService,
  type HostActionsPort,
  type HostFactsPort,
  type RecordStorePort,
} from "@infra-plane/core";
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
  /** The host access settings (spec 064): the effective targets both ports read, per call. */
  readonly hostAccess: HostAccessService;
}

export interface HostPortsOptions {
  readonly clock: () => Date;
  /** Where each account's key variable is read from. Default: process.env. */
  readonly env?: Env;
  /** The record store the app's host access records live in; required for SSH. */
  readonly store?: RecordStorePort;
}

/** The known-hosts source of a host: the app's lines, else the hosts file's path. */
export const knownOf = (t: EffectiveHostAccess) => ({
  ...(t.knownHosts.length > 0 ? { knownHosts: t.knownHosts } : {}),
  ...(t.knownHostsPath !== null && t.knownHosts.length === 0
    ? { knownHostsPath: t.knownHostsPath }
    : {}),
});

/** The host ports for the configuration, or null when hygiene is not configured. */
export const buildHostPorts = (
  config: Config,
  options: HostPortsOptions,
): BuiltHostPorts | null => {
  const hc = config.hygiene;
  if (hc === null) return null;
  if (hc.source === "fake") {
    const facts = createDemoHostFacts({ clock: options.clock });
    return {
      facts,
      actions: createDemoHostActions({ facts, clock: options.clock }),
      hostAccess: createReadOnlyHostAccess(),
    };
  }
  if (!options.store) throw new Error("host access needs the record store");
  const env = options.env ?? process.env;
  const hostAccess = createHostAccessService({
    store: options.store,
    clock: options.clock,
    fileTargets: hc.source === "file" ? hc.targets : [],
    readEnv: (name) => env[name],
  });
  const readers = async (): Promise<SshTargetConfig[]> =>
    (await hostAccess.targets()).map((t) => ({
      entity: t.entity,
      address: t.address,
      port: t.port,
      user: t.hygiene.user,
      privateKey: () => resolveIdentity(hostAccess.readKey(t.hygiene.keyRef)),
      sudo: t.hygiene.sudo,
      ...knownOf(t),
    }));
  const patchers = async (): Promise<SshPatchTargetConfig[]> =>
    (await hostAccess.targets()).flatMap((t) =>
      t.patch
        ? [
            {
              entity: t.entity,
              address: t.address,
              port: t.port,
              user: t.patch.user,
              privateKey: () =>
                resolveIdentity(
                  hostAccess.readKey((t.patch as NonNullable<typeof t.patch>).keyRef),
                ),
              ...knownOf(t),
            },
          ]
        : [],
    );
  const facts = createSshHostFacts({ targets: readers, clock: options.clock });
  hostAccess.bindFacts(facts);
  return {
    facts,
    actions: createSshHostActions({ targets: patchers, clock: options.clock }),
    hostAccess,
  };
};
